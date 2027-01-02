package com.volkancirik.toktok.kit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout

/** A made-up computer with the rules of `src/auth.js`: hello with a proof, signed requests, and sessions. */
class FakeComputer(val key: String = "deadbeef".repeat(4), val id: String = "0a1b2c3d") : Transport {
  /** The clock of the computer: 3 hours ahead of the phone, so the test sees that the app uses it. */
  val ahead = 3 * 3_600_000L
  private val lock = Mutex()
  private val sessions = mutableSetOf<String>()
  var hellos = 0
  /** The proof of hello is right. */
  var knowsKey = true
  /** A TokTok from before version 1 of the API. */
  var old = false
  /** When the app ends the live line, the read that waits fails with an error of the network, as on Android. */
  var closedBreaks = false
  /** The next signed request finds its session gone, as after a restart of TokTok. */
  var forget = false
  /** The answer for a path, instead of 200 and {}. */
  val answers = mutableMapOf<String, Pair<Int, String>>()
  /** The lines of the live events. stays: the line stays open after them. */
  var events = listOf<String>()
  var stays = false

  data class Signed(val path: String, val n: Long, val body: String, val agent: String?, val timeout: Long)

  val signed = mutableListOf<Signed>()

  /** The answer of the computer, or null for a signed request that it takes. */
  private fun check(r: Request): Pair<Int, String>? {
    val body = r.body?.toString(Charsets.UTF_8) ?: ""
    val parts = (r.headers["x-toktok"] ?: "").split(":")
    val n = parts.getOrNull(2)?.toLongOrNull()
    if (parts.size != 4 || parts[0] != id || n == null || parts[3] != Signer.sign(key, parts[1], n, r.method, r.path, body)) {
      return 403 to """{"error":"This key does not work any more.","code":"key"}"""
    }
    if (forget) {
      forget = false
      sessions.clear()
    }
    if (parts[1] !in sessions) return 401 to """{"error":"Say hello again.","code":"session"}"""
    signed.add(Signed(r.path, n, body, r.headers["User-Agent"], r.timeoutMs))
    return answers[r.path.substringBefore('?')]
  }

  override suspend fun send(r: Request): Response = lock.withLock {
    if (old) return@withLock Response(404, """{"error":"Not found."}""".toByteArray())
    if (r.path == "/api/v1/hello") {
      hellos += 1
      val a = J.obj(J.parse(r.body!!.toString(Charsets.UTF_8)))!!
      val session = "%02x".format(hellos).repeat(12)
      sessions.add(session)
      val now = System.currentTimeMillis() + ahead
      val proof = if (knowsKey && J.str(a["id"]) == id) Signer.proof(key, J.str(a["ask"])!!, session, now) else "00"
      return@withLock Response(200, """{"session":"$session","now":$now,"build":"test","api":1,"proof":"$proof"}""".toByteArray())
    }
    val (status, body) = check(r) ?: (200 to "{}")
    Response(status, body.toByteArray())
  }

  override suspend fun stream(r: Request): Lines {
    val refusal = lock.withLock { if (old) 404 to "{}" else check(r) }
    val all = if (refusal == null) events else listOf(refusal.second)
    return object : Lines {
      override val status = refusal?.first ?: 200
      override val lines: Flow<String> = flow {
        for (l in all) emit(l)
        if (stays && refusal == null) {
          // As Android: the end of the connection makes the read that waits fail, with its own error.
          try { kotlinx.coroutines.awaitCancellation() } catch (_: kotlinx.coroutines.CancellationException) { if (closedBreaks) throw java.io.IOException("Socket closed") }
        }
      }.flowOn(Dispatchers.IO)

      override fun close() {}
    }
  }
}

class LinkTest {
  companion object {
    const val AGENT = "TokTok/1.0 (Android; Android 16)"
    val pairing = Pairing("0a1b2c3d", "deadbeef".repeat(4), "http://192.168.1.20:4747")

    fun link(c: FakeComputer) = Link(pairing, AGENT, c)
  }

  @Test
  fun theAppSaysHelloAndSignsEachRequest() = runBlocking {
    val c = FakeComputer()
    val l = link(c)
    l.seen("claude:1")
    l.seen("claude:2")
    assertEquals(1, c.hellos)
    assertEquals(listOf(1L, 2L), c.signed.map { it.n })
    assertEquals("""{"key":"claude:1"}""", c.signed[0].body)
    assertEquals(AGENT, c.signed[0].agent)
    assertEquals(30_000L, c.signed[0].timeout)
  }

  @Test
  fun aComputerWithoutTheProofGetsNoRequest() = runBlocking {
    val c = FakeComputer().apply { knowsKey = false }
    assertFailsWith<Problem.Stranger> { link(c).seen("claude:1") }
    assertTrue(c.signed.isEmpty())
    // Another key is a stranger too: its proof is not the one of this key.
    assertFailsWith<Problem.Stranger> { Link(pairing.copy(key = "c0ffee00".repeat(4)), AGENT, FakeComputer()).seen("claude:1") }
  }

  @Test
  fun aTokTokWithoutVersion1IsTooOld() = runBlocking {
    assertFailsWith<Problem.TooOld> { link(FakeComputer().apply { old = true }).settings() }
    Unit
  }

  @Test
  fun anOldSessionGetsOneMoreHello() = runBlocking {
    val c = FakeComputer()
    val l = link(c)
    l.seen("a")
    c.forget = true
    l.seen("b")
    assertEquals(2, c.hellos)
    assertEquals(listOf("""{"key":"a"}""", """{"key":"b"}"""), c.signed.map { it.body })
  }

  @Test
  fun eachRefusalHasItsOwnProblem() = runBlocking {
    val c = FakeComputer()
    c.answers["/api/v1/answer"] = 401 to """{"error":"Too late.","code":"late"}"""
    c.answers["/api/v1/pin"] = 403 to """{"error":"No."}"""
    c.answers["/api/v1/stop"] = 409 to """{"error":"This agent does not work now.","code":"idle"}"""
    c.answers["/api/v1/seen"] = 500 to "oops"
    val l = link(c)
    assertFailsWith<Problem.Late> { l.answer("a", "s", 0) }
    assertFailsWith<Problem.Revoked> { l.pin("a") }
    assertEquals(Problem.Refused("This agent does not work now."), assertFailsWith<Problem.Refused> { l.stop("a") })
    assertEquals(Problem.Refused("TokTok answered with the code 500."), assertFailsWith<Problem.Refused> { l.seen("a") })
  }

  @Test
  fun aRemovedPhoneMustPairAgain() = runBlocking {
    val c = FakeComputer()
    // The computer knows another key now: each request is refused.
    val l = Link(pairing, AGENT, object : Transport by c {
      override suspend fun send(r: Request) = if (r.path == "/api/v1/hello") c.send(r) else Response(403, """{"error":"This key does not work any more."}""".toByteArray())
    })
    assertFailsWith<Problem.Revoked> { l.settings() }
    Unit
  }

  @Test
  fun anAnswerHasALastMomentOnTheClockOfTheComputer() = runBlocking {
    val c = FakeComputer()
    val before = System.currentTimeMillis()
    link(c).answer("claude:1", "x", 0)
    val s = c.signed.single()
    val until = Regex("until=(\\d+)").find(s.path)!!.groupValues[1].toLong()
    assertTrue(until - c.ahead - before in 29_000..31_000, "until is ${until - c.ahead - before} ms after now on the phone")
    assertEquals("""{"index":0,"key":"claude:1","sig":"x"}""", s.body)
    link(c).answer("claude:1", "x", 2, "Dots for each hour")
    assertEquals("""{"index":2,"key":"claude:1","sig":"x","text":"Dots for each hour"}""", c.signed.last().body)
  }

  @Test
  fun aPhotoOrAFileGoesWithTheMessageAndGetsMoreTime() = runBlocking {
    val c = FakeComputer()
    val l = link(c)
    l.say("claude:1", "Look", Link.Extra.File("notes.txt", "hello".toByteArray()))
    val s = c.signed.single()
    assertEquals("""{"file":{"data":"aGVsbG8=","name":"notes.txt"},"key":"claude:1","text":"Look"}""", s.body)
    assertEquals(180_000L, s.timeout)
    l.say("claude:1", "Run the tests")
    assertEquals(30_000L, c.signed.last().timeout)
  }

  @Test
  fun aScreenOfThePageHasTheKeyAfterTheHash() {
    val p = pairing.copy(tls = "ab".repeat(32))
    assertEquals("https://192.168.1.20:4747/#k=0a1b2c3d.${"deadbeef".repeat(4)}&a=claude%3A1&open=terminal", p.page(Pairing.Screen.terminal, "claude:1"))
    assertTrue(p.safePage && !pairing.safePage)
    assertTrue(Pairing("0a1b2c3d", "deadbeef".repeat(4), "http://100.101.102.103:4747").safePage)
    assertEquals(listOf("terminal", "changes", "files", "apps", "points", "next"), Pairing.Screen.entries.filter { it.ofAgent }.map { it.name })
  }

  @Test
  fun theEventsGiveTheFeedAfterEachEvent() = runBlocking {
    val c = FakeComputer()
    c.events = listOf(
      "data: {\"agents\":[{\"key\":\"claude:1\",\"group\":\"waiting\"}],\"loading\":true}", "",
      ": beat",
      "data: {\"agents\":[{\"key\":\"claude:1\",\"same\":true},{\"key\":\"codex:2\"}]}", "",
    )
    val feeds = withTimeout(5_000) { link(c).events().take(2).toList() }
    assertEquals(listOf("claude:1"), feeds[0].agents.map { it.key })
    assertTrue(feeds[0].loading)
    assertEquals(listOf("claude:1", "codex:2"), feeds[1].agents.map { it.key })
    assertEquals(Agent.Group.Waiting, feeds[1].agents[0].group)
    assertEquals("/api/v1/stream?parts=1", c.signed.single().path)
    assertEquals(Link.STREAM_WAIT, c.signed.single().timeout)
  }

  @Test
  fun aLineThatEndsIsOutOfReach() = runBlocking {
    val c = FakeComputer()
    c.events = listOf("data: {\"agents\":[]}", "")
    assertFailsWith<Problem.Unreachable> { withTimeout(5_000) { link(c).events().toList() } }
    Unit
  }

  @Test
  fun aQuietLineIsDead() = runBlocking {
    val c = FakeComputer().apply { stays = true }
    assertFailsWith<Problem.Silent> { withTimeout(5_000) { link(c).events(quietMs = 300).toList() } }
    Unit
  }

  @Test
  fun theEventsOfAnOldSessionGetOneMoreHello() = runBlocking {
    val c = FakeComputer()
    c.events = listOf("data: {\"agents\":[]}", "")
    val l = link(c)
    l.seen("a")
    c.forget = true
    val feed = withTimeout(5_000) { l.events().first() }
    assertTrue(feed.agents.isEmpty())
    assertEquals(2, c.hellos)
  }

  /** The pairing takes the first feed, then ends the line. The error of the read that the end breaks is not a problem of the line. */
  @Test
  fun theFirstFeedComesAlsoWhenTheEndOfTheLineBreaksTheRead() = runBlocking {
    val c = FakeComputer().apply { stays = true; closedBreaks = true }
    c.events = listOf("data: {\"agents\":[{\"key\":\"claude:1\"}]}", "")
    repeat(20) {
      val feed = withTimeout(5_000) { link(c).events().flowOn(Dispatchers.Default).first() }
      assertEquals(listOf("claude:1"), feed.agents.map { it.key })
    }
  }

  @Test
  fun theNameOfTheAppSaysAndroid() {
    assertEquals("TokTok/1.0 (Android; Android 16)", Link.userAgent("1.0", "16"))
  }
}
