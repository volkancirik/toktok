package com.volkancirik.toktok.kit

import java.text.Normalizer
import java.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.buffer
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * A made-up computer inside the app, for "Try the demo": the agents of `src/demo.js` (from `demo-agents.json`), which react to your taps.
 *
 * It answers the same requests as TokTok, with the same rules for the menus, but it uses no network, and it reads and types nothing. So
 * the app works the same way with the demo and with your computer. The iPhone app has the same demo (`DemoComputer.swift`).
 * [pause]: how long a demo agent works after your message. [end]: how long the agent that works at the start goes on by itself.
 */
class DemoComputer(private val pause: Long = 3_000, private val end: Long = 15_000) : Transport, AutoCloseable {
  companion object {
    /** The pairing of the demo. It goes into no keystore. */
    val PAIRING = Pairing(id = "00000000", key = "0".repeat(32), base = "http://demo.invalid")

    /** The answer of a demo agent after your message, as in `src/demo.js`. */
    const val ANSWER = "This is a demo, so I only play a part. In real use, your message goes into the terminal of the agent."

    /** The order of the groups, as `GROUPS` in `src/config.js`. */
    private val GROUPS = listOf("waiting", "trouble", "done", "working", "idle")

    // The words of TokTok (`src/collector.js` and `src/config.js`), so that the demo refuses as the computer does.
    const val MENU_OPEN = "A menu is open. Answer it first, because typed text could pick a choice."
    const val ASKS = "This agent asks you something, and a heart could count as a yes. Answer it in Chat."
    const val THUMBS = "👍 (just a like, not an approval)"
    const val GO_ON = "Looks good, continue."

    /** The last words of an agent that works when the demo starts, as in `src/demo.js`. */
    private val ENDS = mapOf("demo-4" to "All 200 recipes are in the book, and all 24 tests pass.")

    /** The usual saved replies of TokTok, `savedReplies` in `src/config.js`. A test checks that they are the same. */
    val SAVED_REPLIES = listOf("Continue", "Run the tests", "Explain it shorter")

    /** A photo is at most this large, as `Picture.most` of the iPhone app. */
    const val MOST_PHOTO = 4_000_000

    /** The agents of the demo, in the order of need, as the live events of TokTok give them. */
    internal fun agents(): MutableList<MutableMap<String, Any?>> {
      val text = DemoComputer::class.java.getResourceAsStream("/toktok/demo-agents.json")?.use { it.readBytes().toString(Charsets.UTF_8) } ?: "[]"
      @Suppress("UNCHECKED_CAST")
      return (plain(J.parse(text)) as? List<Any?>)?.map { (it as Map<String, Any?>).toMutableMap() }?.toMutableList() ?: mutableListOf()
    }

    /** JSON as plain values: maps, lists, texts, numbers and true or false. */
    private fun plain(e: JsonElement?): Any? = when (e) {
      null, JsonNull -> null
      is JsonObject -> e.mapValues { plain(it.value) }
      is JsonArray -> e.map(::plain)
      is JsonPrimitive -> if (e.isString) e.content else J.bool(e) ?: J.int(e) ?: J.long(e) ?: e.content.toDoubleOrNull()
    }

    /** The name that TokTok gives a file, as `fileOf` in src/photos.js: only letters, numbers and ._- stay. */
    fun fileName(raw: String): String {
      val last = Normalizer.normalize(raw, Normalizer.Form.NFC).split('/', '\\').last()
      val all = last.replace(Regex("[^\\p{L}\\p{N}._\\-]+"), "-").replace(Regex("^[.\\-]+"), "")
      val end = Regex("\\.[\\p{L}\\p{N}]{1,10}$").find(all)?.value ?: ""
      val base = all.dropLast(end.length).take(60)
      return base.ifEmpty { "file" } + end
    }

    /** A JPEG starts with these 3 bytes (`photoOf` in src/photos.js). */
    fun isJpeg(d: ByteArray) = d.size in 101 until MOST_PHOTO && d[0] == 0xFF.toByte() && d[1] == 0xD8.toByte() && d[2] == 0xFF.toByte()
  }

  private val lock = Mutex()
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private var agents = agents()
  /** Your photos, for each agent and step. */
  private val pictures = mutableMapOf<String, ByteArray>()
  private val listeners = mutableMapOf<Int, SendChannel<String>>()
  private var nextListener = 0
  /** Counts each change of group. In a group of done or working agents, the last change comes first, as in `rank` of `src/feed.js`. */
  private var changes = 0
  private var started = false

  /** Ends the timers of the demo. */
  override fun close() = scope.cancel()

  private fun reply(status: Int, body: Map<String, Any?>) = Response(status, J.body(*body.map { it.key to it.value }.toTypedArray()).toByteArray())

  private fun refused(words: String, code: String) = reply(409, mapOf("error" to words, "code" to code))

  private val ok get() = reply(200, mapOf("ok" to true))

  /** An agent that works at the start finishes after some time, as in `src/demo.js`. So a first look sees it finish. */
  private fun start() {
    if (started) return
    started = true
    for (a in agents.filter { it["group"] == "working" }) {
      val key = a["key"] as? String ?: continue
      scope.launch {
        delay(end)
        lock.withLock { finish(key, ENDS[key] ?: ANSWER) }
      }
    }
  }

  override suspend fun send(r: Request): Response = lock.withLock { answer(r) }

  @Suppress("UNCHECKED_CAST")
  private fun answer(r: Request): Response {
    val path = r.path.substringBefore('?')
    val body = J.obj(r.body?.let { J.parse(it.toString(Charsets.UTF_8)) }) ?: JsonObject(emptyMap())
    if (path == "/api/v1/hello") {
      // The demo knows its own key, so its proof is right.
      val session = "0".repeat(24)
      val now = Link.phoneNow
      val proof = Signer.proof(PAIRING.key, J.str(body["ask"]) ?: "", session, now)
      return reply(200, mapOf("session" to session, "now" to now, "build" to "demo", "api" to 1, "proof" to proof))
    }
    val query = r.path.substringAfter('?', "").split('&').filter { '=' in it }.associate { it.substringBefore('=') to decode(it.substringAfter('=')) }
    val key = J.str(body["key"]) ?: query["key"] ?: ""
    when (path) {
      "/api/v1/config" -> return reply(200, mapOf("name" to "Demo", "config" to mapOf("savedReplies" to SAVED_REPLIES), "demo" to true))
      "/api/v1/commands" -> return reply(200, mapOf("commands" to listOf(
        mapOf("name" to "/usage", "text" to "Usage of your account"), mapOf("name" to "/model", "text" to "Pick the model"),
        mapOf("name" to "/compact", "text" to "Make the conversation shorter"),
      )))
      "/api/v1/seen" -> return ok
    }
    val i = agents.indexOfFirst { it["key"] == key }
    if (i < 0) return refused("This agent is closed.", "closed")
    val a = agents[i]
    when (path) {
      "/api/v1/answer" -> {
        val menu = a["menu"] as? Map<String, Any?>
        val options = menu?.get("options") as? List<Map<String, Any?>> ?: return refused("The menu is gone. Someone answered it already.", "gone")
        val index = J.int(body["index"])
        if (menu["sig"] != J.str(body["sig"]) || index == null || index !in options.indices) return refused("The menu changed. Read it again before you answer.", "changed")
        val free = options[index]["free"] == true
        work(i, if (free) J.str(body["text"]) ?: "" else options[index]["label"] as? String ?: "")
      }
      "/api/v1/image" -> {
        val data = pictures["$key ${query["n"] ?: ""}"] ?: return reply(404, mapOf("error" to "No image."))
        return Response(200, data)
      }
      "/api/v1/say" -> {
        // The rules of `say` in src/collector.js, and the file name of src/demo.js.
        val b64 = Base64.getDecoder()
        val photo = J.str(body["photo"])?.let { runCatching { b64.decode(it) }.getOrNull() }
        if (body["photo"] != null && photo?.let(::isJpeg) != true) return refused("This is not a picture that TokTok can send.", "photo")
        val file = J.obj(body["file"])
        val name = J.str(file?.get("name"))
        val bytes = J.str(file?.get("data"))?.let { runCatching { b64.decode(it) }.getOrNull() }?.size ?: 0
        if (body["file"] != null && (name == null || bytes == 0 || bytes > Link.Extra.MOST_FILE)) return refused("TokTok can send a file with up to 10 MB, and not an empty one.", "file")
        if (a["menu"] is Map<*, *>) return refused(MENU_OPEN, "menu")
        var text = (J.str(body["text"]) ?: "").trim()
        if (text.isEmpty()) text = if (photo != null) "Look at this picture." else if (body["file"] != null) "Look at this file." else ""
        if (body["file"] != null) text += "\n\nFile: /demo/files/1-00000000/${fileName(name ?: "")}"
        if (text.isEmpty()) return refused("The message is empty.", "empty")
        work(i, text, photo)
      }
      "/api/v1/continue" -> {
        if (a["menu"] is Map<*, *>) return refused(MENU_OPEN, "menu")
        work(i, GO_ON)
      }
      "/api/v1/heart" -> {
        // The usual buttons: a heart types a thumbs up into the agent (heart in src/collector.js). A thumbs up can read as "yes" when the
        // agent asks something, so TokTok refuses it then. A short form of that rule: for the texts of the demo it gives the same result.
        val steps = a["steps"] as? List<Map<String, Any?>> ?: emptyList()
        val last = steps.lastOrNull { it["kind"] != "screen" }
        val asks = a["state"] in setOf("asks", "question")
        val question = last?.get("kind") == "say" && (last["text"] as? String ?: "").trim().endsWith("?")
        if (asks || question) return refused(ASKS, "asks")
        if (a["menu"] is Map<*, *>) return refused(MENU_OPEN, "menu")
        val hearts = ((a["hearts"] as? Int) ?: 0) + 1
        a["hearts"] = hearts
        work(i, THUMBS)
        return reply(200, mapOf("ok" to true, "hearts" to hearts))
      }
      "/api/v1/pin" -> {
        val pinned = a["pinned"] != true
        a["pinned"] = pinned
        publish()
        return reply(200, mapOf("ok" to true, "pinned" to pinned))
      }
      "/api/v1/snooze" -> {
        a["snoozed"] = J.bool(body["off"]) != true
        publish()
      }
      "/api/v1/stop" -> {
        if (a["group"] != "working") return refused("This agent does not work now, so there is nothing to stop.", "idle")
        finish(key, "Stopped. Tell me what to do next.")
      }
      else -> return reply(404, mapOf("error" to "The demo does not have this."))
    }
    return ok
  }

  private fun decode(s: String): String = try { java.net.URLDecoder.decode(s, "UTF-8") } catch (_: Exception) { s }

  @Suppress("UNCHECKED_CAST")
  private fun steps(i: Int) = (agents[i]["steps"] as? List<Map<String, Any?>>)?.toMutableList() ?: mutableListOf()

  private fun next(steps: List<Map<String, Any?>>) = (steps.mapNotNull { it["n"] as? Int }.maxOrNull() ?: 0) + 1

  /** Your words go to the agent. It works for a moment, then it answers. */
  private fun work(i: Int, words: String, photo: ByteArray? = null) {
    // The key comes first: publish() puts the agents in a new order, so i is another agent after it.
    val a = agents[i]
    val key = a["key"] as? String ?: ""
    val steps = steps(i)
    val n = next(steps)
    val step = mutableMapOf<String, Any?>("n" to n, "kind" to "user", "text" to words)
    if (photo != null) {
      pictures["$key $n"] = photo
      step["image"] = true
      step["photo"] = true
    }
    steps.add(step)
    a["steps"] = steps
    a["menu"] = null
    a["replies"] = emptyList<Any?>()
    a["error"] = null
    a["group"] = "working"
    a["state"] = "working"
    a["why"] = "Works now"
    changed(i)
    publish()
    scope.launch {
      delay(pause)
      lock.withLock { finish(key, ANSWER) }
    }
  }

  /** The agent says its last words and is done. An agent that you stopped before does not answer again. */
  private fun finish(key: String, words: String) {
    val i = agents.indexOfFirst { it["key"] == key }
    if (i < 0 || agents[i]["group"] != "working") return
    val steps = steps(i)
    steps.add(mapOf("n" to next(steps), "kind" to "say", "text" to words))
    agents[i]["steps"] = steps
    agents[i]["group"] = "done"
    agents[i]["state"] = "done"
    agents[i]["why"] = "Finished just now"
    changed(i)
    publish()
  }

  private fun changed(i: Int) {
    changes += 1
    agents[i]["change"] = changes
  }

  /** The order of need, the number of messages, and an event to each open line. */
  @Suppress("UNCHECKED_CAST")
  private fun publish() {
    for (a in agents) a["chats"] = (a["steps"] as? List<Map<String, Any?>> ?: emptyList()).count { it["kind"] in setOf("say", "user", "screen") }
    val rank = { a: Map<String, Any?> -> GROUPS.indexOf(a["group"]).let { if (it < 0) GROUPS.size else it } }
    // Waiting and trouble keep the order of the start. In the other groups, the agent that changed last comes first.
    val last = { a: Map<String, Any?> -> if (a["group"] in setOf("waiting", "trouble")) 0 else -((a["change"] as? Int) ?: 0) }
    agents = agents.withIndex().sortedWith(compareBy({ rank(it.value) }, { last(it.value) }, { it.index })).map { it.value }.toMutableList()
    for (c in listeners.values) emit(c)
  }

  private fun emit(c: SendChannel<String>) {
    c.trySend("data: ${J.body("agents" to agents, "loading" to false)}")
    c.trySend("")
  }

  /** The live events: the agents now, then after each change. A beat each 20 seconds shows that the line works. */
  override suspend fun stream(r: Request): Lines = object : Lines {
    override val status = 200
    override val lines: Flow<String> = channelFlow {
      val id = lock.withLock {
        start()
        val id = nextListener++
        listeners[id] = channel
        emit(channel)
        id
      }
      val beat = launch {
        while (true) {
          delay(20_000)
          send(": beat")
        }
      }
      awaitClose {
        beat.cancel()
        scope.launch { lock.withLock { listeners.remove(id) } }
      }

    }.buffer(Channel.UNLIMITED)

    override fun close() {}
  }
}
