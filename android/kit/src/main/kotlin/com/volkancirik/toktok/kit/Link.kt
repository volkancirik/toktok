package com.volkancirik.toktok.kit

import java.io.Closeable
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** A request to the computer. [timeoutMs] is the longest wait for each read: for the live events, a wait for the next beat. */
class Request(val method: String, val url: String, val headers: Map<String, String>, val body: ByteArray?, val timeoutMs: Long) {
  /** The path with its query, as the signature covers it. */
  val path: String get() = url.substringAfter("://").let { rest -> rest.indexOf('/').let { if (it < 0) "/" else rest.substring(it) } }
}

class Response(val status: Int, val body: ByteArray) {
  val text: String get() = body.toString(Charsets.UTF_8)
}

/** The answer of the live events: its code, and its lines as they come, also the empty ones. [close] ends it. */
interface Lines : Closeable {
  val status: Int
  val lines: Flow<String>
}

/** The way to the computer. The app uses [WebTransport], the demo [DemoComputer], and the tests their own. */
interface Transport {
  /** Sends a request and gives the whole answer. */
  suspend fun send(r: Request): Response

  /** Sends a request and gives the lines of the answer as they come. */
  suspend fun stream(r: Request): Lines
}

/** Why a request did not work. [words] say it to the user, with the same words as the iPhone app. */
sealed class Problem(val words: String) : Exception(words) {
  /** The phone cannot reach the computer: no network, another network, or TokTok does not run. */
  class Unreachable : Problem("TokTok cannot reach your computer. Is it on, in the same network or in Tailscale, and does TokTok run?")

  /** Something answers at the address, but it does not know the key. It is not your computer, or the key changed. */
  class Stranger : Problem("The computer at this address does not know your key. Pair the phone again.")

  /** The computer does not take this key any more: the phone was removed, or "New key" was used. */
  class Revoked : Problem("Your computer does not take this key any more. Pair the phone again.")

  /** The request came too late, so TokTok did nothing. The app does not send it again by itself. */
  class Late : Problem("This came too late, so TokTok did nothing. Look again, then try once more.")

  /** TokTok on the computer is too old for this app. */
  class TooOld : Problem("TokTok on your computer is too old for this app. Update it with: npm install -g toktok")

  /** No event came for 45 seconds, so the line is dead. */
  class Silent : Problem("The line to your computer is quiet. TokTok connects again.")

  /** TokTok did not do it, and says why. */
  class Refused(text: String) : Problem(text)

  /** The computer at the address shows another certificate than the one in the link. */
  class OtherCertificate :
    Problem("The computer at this address has another certificate than the one in your link, so the app sends nothing to it. Pair the phone again with the code on your computer.")

  override fun equals(other: Any?) = other is Problem && other::class == this::class && other.words == words

  override fun hashCode() = words.hashCode()
}

/** Talks to TokTok on the computer with the rules of `docs/ios.md`: hello, signed requests and the live events. */
class Link(val pairing: Pairing, private val userAgent: String, private val transport: Transport = WebTransport(pairing.tls)) {
  private val lock = Mutex()
  private var session: String? = null
  private var n = 0L
  /** The clock of the computer minus the clock of the phone, in milliseconds. */
  private var ahead = 0L

  companion object {
    /** A request that types into a terminal is good for this long. A computer that wakes up later does nothing with it. */
    const val TYPING_TIME = 30_000L

    /** TokTok gives pictures of up to 12 MB (src/facts.js). */
    const val MOST_PICTURE = 16_000_000

    /** The longest wait for the next line of the live events. The computer sends a beat each 20 seconds (src/server.js). */
    const val STREAM_WAIT = 60_000L

    private val random = SecureRandom()

    /** The name of the app and the phone for the `User-Agent`. TokTok shows "Android phone" in its list of phones. */
    fun userAgent(version: String, system: String) = "TokTok/$version (Android; Android $system)"

    internal val phoneNow: Long get() = System.currentTimeMillis()

    /**
     * How long the phone waits for an answer, in milliseconds. A photo or a file takes some seconds on the computer, and on a slow line
     * (50 KB each second) a large body takes more than 3 minutes.
     */
    fun wait(body: ByteArray?, long: Boolean = false): Long {
      val size = body?.size ?: 0
      return if (long || size > 200_000) maxOf(180_000L, size / 50L) else 30_000L
    }

    /** A transport says [Problem.OtherCertificate] itself. Each other error means that the computer is out of reach. */
    internal fun problem(e: Throwable): Throwable = if (e is Problem || e is CancellationException) e else Problem.Unreachable()

    internal fun query(value: String) = Pairing.query(value)
  }

  private fun request(method: String, path: String, body: ByteArray?, timeoutMs: Long, sign: String? = null): Request {
    val headers = buildMap {
      put("User-Agent", userAgent)
      if (method == "POST") put("Content-Type", "application/json")
      sign?.let { put("x-toktok", it) }
    }
    return Request(method, pairing.address + path, headers, body, timeoutMs)
  }

  /** Starts a session. The app asks a question, and the computer must give the proof that it knows the key. Call it with the lock. */
  private suspend fun hello(): String {
    val ask = Signer.hex(ByteArray(16).also(random::nextBytes))
    val r = request("POST", "/api/v1/hello", J.body("id" to pairing.id, "ask" to ask).toByteArray(), 15_000)
    val res = try { transport.send(r) } catch (e: Exception) { throw problem(e) }
    // A TokTok from before version 1 of the API has no /api/v1/.
    if (res.status == 404) throw Problem.TooOld()
    val h = J.obj(J.parse(res.text)).takeIf { res.status == 200 } ?: throw Problem.Stranger()
    val session = J.str(h["session"]) ?: throw Problem.Stranger()
    val now = J.long(h["now"]) ?: throw Problem.Stranger()
    if (!Regex("[0-9a-f]{24}").matches(session) || J.str(h["proof"]) != Signer.proof(pairing.key, ask, session, now)) throw Problem.Stranger()
    if ((J.int(h["api"]) ?: 0) < 1) throw Problem.TooOld()
    ahead = now - phoneNow
    this.session = session
    return session
  }

  /** A signed request. The number goes up for each one, and the signature covers the path with its query and the exact body. */
  private suspend fun signed(method: String, path: String, body: ByteArray?, until: Long?, long: Boolean = false): Request = lock.withLock {
    val s = session ?: hello()
    n += 1
    val full = until?.let { path + (if ('?' in path) "&" else "?") + "until=${it + ahead}" } ?: path
    // The live events stay open, and the computer sends a beat each 20 seconds: after 60 seconds without one, the line is dead, as in the
    // iPhone app. Each other request gets an answer soon, or it failed.
    val timeout = if (path.startsWith("/api/v1/stream")) STREAM_WAIT else wait(body, long)
    val sign = Signer.header(pairing.id, pairing.key, s, n, method, full, body?.toString(Charsets.UTF_8) ?: "")
    request(method, full, body, timeout, sign)
  }

  /** What to do with an answer that is not good: say hello again one time (null), or stop with a problem. */
  private suspend fun trouble(status: Int, text: String, again: Boolean): Problem? {
    val a = J.obj(J.parse(text))
    return when {
      status == 401 && J.str(a?.get("code")) == "late" -> Problem.Late()
      status == 401 && !again -> { lock.withLock { session = null }; null }
      status == 403 -> Problem.Revoked()
      else -> Problem.Refused(J.str(a?.get("error")) ?: "TokTok answered with the code $status.")
    }
  }

  /**
   * Sends a signed request and gives the answer. [typing]: the request types into a terminal, so it gets a last moment. [long]: the body
   * carries a photo or a file, which can take long on the computer and on a slow line.
   */
  suspend fun call(method: String, path: String, body: String? = null, typing: Boolean = false, long: Boolean = false): ByteArray {
    val bytes = body?.toByteArray(Charsets.UTF_8)
    // The phone waits that long for a photo, so TokTok can still type it then, but not after the phone gave up.
    val until = if (typing) phoneNow + maxOf(TYPING_TIME, wait(bytes, long)) else null
    var again = false
    while (true) {
      val r = signed(method, path, bytes, until, long)
      val res = try { transport.send(r) } catch (e: Exception) { throw problem(e) }
      if (res.status in 200..299) return res.body
      trouble(res.status, res.text, again)?.let { throw it }
      again = true
    }
  }

  /** Opens the live events, and says hello again one time if the session is old. */
  private suspend fun openEvents(): Lines {
    var again = false
    while (true) {
      val r = signed("GET", "/api/v1/stream?parts=1", null, null)
      val s = try { transport.stream(r) } catch (e: Exception) { throw problem(e) }
      if (s.status == 200) return s
      val text = StringBuilder()
      try {
        s.lines.collect { if (text.length < 2000) text.append(it) }
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        // The words of the refusal are only a help: without them, the code says enough.
      } finally {
        s.close()
      }
      trouble(s.status, text.toString(), again)?.let { throw it }
      again = true
    }
  }

  /**
   * The feed after each event. It ends with a problem when the line breaks, or when nothing came for [quietMs] (45 seconds).
   *
   * The flow runs in the coroutine that collects it, one event after the other, so each event arrives before the problem. The transport
   * reads the network on its own threads.
   */
  fun events(quietMs: Long = 45_000): Flow<Feed> = flow {
    val s = openEvents()
    try {
      coroutineScope {
        val heard = AtomicLong(System.nanoTime())
        val dog = launch {
          while (true) {
            delay(minOf(quietMs / 9, 5_000))
            if ((System.nanoTime() - heard.get()) / 1_000_000 >= quietMs) throw Problem.Silent()
          }
        }
        val parser = EventLines()
        var feed = Feed()
        try {
          s.lines.collect { line ->
            heard.set(System.nanoTime())
            parser.take(line)?.let {
              feed = feed.take(it)
              emit(feed)
            }
          }
        } catch (e: Exception) {
          // When the app ends the line, as after the first feed of a pairing, the read that waits can fail with an error of the network.
          // That is the end, not a problem: an error here would win over the end, and the pairing would fail.
          currentCoroutineContext().ensureActive()
          if (e is CancellationException || e is Feed.Problem) throw e
          // The first error stays as the cause, for the log of a developer. The words are the same for each break.
          throw Problem.Unreachable().apply { initCause(e) }
        }
        dog.cancel()
      }
      throw Problem.Unreachable()
    } finally {
      s.close()
    }
  }

  // The buttons of a card, as `Actions.swift` of the iPhone app.

  private fun read(data: ByteArray) = J.obj(J.parse(data.toString(Charsets.UTF_8))) ?: throw Problem.Refused("TokTok sent an answer that this app cannot read. Update the app or TokTok.")

  /** The settings of the computer. */
  suspend fun settings(): Settings = Settings.of(read(call("GET", "/api/v1/config"))) ?: throw Problem.Refused("TokTok sent an answer that this app cannot read. Update the app or TokTok.")

  /** The `/` commands and the skills of the agent. */
  suspend fun commands(agent: String): List<Command> {
    val o = read(call("GET", "/api/v1/commands?key=${query(agent)}"))
    val bad = Problem.Refused("TokTok sent an answer that this app cannot read. Update the app or TokTok.")
    return J.list(o["commands"])?.map { c -> J.obj(c)?.let { Command(J.str(it["name"]) ?: throw bad, J.str(it["text"]) ?: throw bad) } ?: throw bad } ?: emptyList()
  }

  /** A heart, or a double tap. The button settings of the computer say what TokTok types. Gives the number of hearts. */
  suspend fun heart(agent: String, double: Boolean = false): Int = J.int(read(call("POST", "/api/v1/heart", J.body("key" to agent, "double" to double), typing = true))["hearts"]) ?: 0

  /** Types the text for "go on". */
  suspend fun goOn(agent: String) { call("POST", "/api/v1/continue", J.body("key" to agent), typing = true) }

  /** Hides the card for the snooze time of the computer, or shows it again with [off]. */
  suspend fun snooze(agent: String, off: Boolean = false) { call("POST", "/api/v1/snooze", J.body("key" to agent, "off" to (if (off) true else null))) }

  /** Pins the card, or removes the pin. Gives true when the card is pinned now. */
  suspend fun pin(agent: String): Boolean = J.bool(read(call("POST", "/api/v1/pin", J.body("key" to agent)))["pinned"]) ?: false

  /** Stops the work of the agent, as Esc in its terminal. The agent stays open. */
  suspend fun stop(agent: String) { call("POST", "/api/v1/stop", J.body("key" to agent)) }

  /** Marks the card as seen. */
  suspend fun seen(agent: String) { call("POST", "/api/v1/seen", J.body("key" to agent)) }

  /** Picks an option of the open menu. [sig] is the mark of the menu: if the menu changed, TokTok refuses. [text]: your own words, for "Type something else". */
  suspend fun answer(agent: String, sig: String, index: Int, text: String? = null) {
    call("POST", "/api/v1/answer", J.body("key" to agent, "sig" to sig, "index" to index, "text" to text), typing = true)
  }

  /** What goes with a message. TokTok saves it on the computer, and the agent gets its path. */
  sealed class Extra {
    /** A JPEG. */
    class Photo(val data: ByteArray) : Extra()

    /** Any other file, with up to 10 MB (`fileOf` in `src/photos.js`). */
    class File(val name: String, val data: ByteArray) : Extra()

    companion object {
      const val MOST_FILE = 10_000_000
    }
  }

  /** Types a message to the agent, for example a short reply. With a photo or a file, the text can be empty. */
  suspend fun say(agent: String, text: String, extra: Extra? = null) {
    val b64 = Base64.getEncoder()
    val body = when (extra) {
      is Extra.Photo -> J.body("key" to agent, "text" to text, "photo" to b64.encodeToString(extra.data))
      is Extra.File -> J.body("key" to agent, "text" to text, "file" to mapOf("name" to extra.name, "data" to b64.encodeToString(extra.data)))
      null -> J.body("key" to agent, "text" to text)
    }
    call("POST", "/api/v1/say", body, typing = true, long = extra != null)
  }

  /** The picture of a step: a photo that you sent, or a picture of the agent. */
  suspend fun image(agent: String, n: Int): ByteArray {
    val data = call("GET", "/api/v1/image?key=${query(agent)}&n=$n")
    if (data.size > MOST_PICTURE) throw Problem.Refused("This picture is too large for the phone.")
    return data
  }
}
