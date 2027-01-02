package com.volkancirik.toktok.kit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** The demo inside the app: the same Link as for a computer, against DemoComputer. */
class DemoTest {
  private fun link(end: Long = 30_000) = Link(DemoComputer.PAIRING, LinkTest.AGENT, DemoComputer(pause = 50, end = end))

  /** The first feed of the live events for which [ok] is true. Two seconds at most. */
  private suspend fun until(l: Link, ok: (Feed) -> Boolean): Feed = withTimeout(2_000) { l.events().first(ok) }

  private fun Feed.agent(key: String) = assertNotNull(agents.firstOrNull { it.key == key })

  @Test
  fun theDemoHasTheAgentsOfTheComputerDemo() = runBlocking {
    val l = link()
    val feed = until(l) { it.agents.isNotEmpty() }
    assertEquals(9, feed.agents.size)
    assertEquals(DemoComputer.SAVED_REPLIES, l.settings().savedReplies)
    assertEquals("demo-1", feed.agents.first().key)
    assertEquals("approval", feed.agents.first().menu?.kind)
    // The approval says what it deletes, so a first look sees that too.
    assertEquals("This deletes 3 files, 1,284 lines", feed.agents.first().menu?.loss?.words)
    assertTrue(feed.agents.any { it.group == Agent.Group.Working })
    assertTrue(feed.agents.any { it.replies.isNotEmpty() })
    assertEquals(3, l.commands("demo-1").size)
  }

  @Test
  fun anApprovalGoesOutAndTheAgentAnswers() = runBlocking {
    val l = link()
    val menu = assertNotNull(until(l) { it.agents.isNotEmpty() }.agent("demo-1").menu)
    // An old mark is refused, as on the computer.
    assertEquals(Problem.Refused("The menu changed. Read it again before you answer."), assertFailsWith<Problem.Refused> { l.answer("demo-1", "old", 0) })
    l.answer("demo-1", menu.sig, 0)
    val a = until(l) { f -> f.agents.firstOrNull { it.key == "demo-1" }?.lastAnswer == DemoComputer.ANSWER }.agent("demo-1")
    assertEquals(null, a.menu)
    assertEquals(Agent.Group.Done, a.group)
    assertEquals(listOf("user", "say"), a.talk.takeLast(2).map { it.kind })
    assertEquals("Yes", a.talk.takeLast(2).first().text)
  }

  @Test
  fun yourOwnWordsAndAMessageWhileAMenuIsOpen() = runBlocking {
    val l = link()
    val first = until(l) { it.agents.isNotEmpty() }
    assertEquals(Problem.Refused(DemoComputer.MENU_OPEN), assertFailsWith<Problem.Refused> { l.say("demo-2", "Hello") })
    val rain = assertNotNull(first.agent("demo-2").menu)
    val own = rain.options.indexOfFirst { it.free }
    assertTrue(own >= 0)
    l.answer("demo-2", rain.sig, own, "Dots for each hour")
    val a = until(l) { f -> f.agents.firstOrNull { it.key == "demo-2" }?.talk?.any { it.text == "Dots for each hour" } == true }.agent("demo-2")
    assertEquals(null, a.menu)
  }

  @Test
  fun aFileGetsTheNameThatTokTokGivesIt() {
    assertEquals("my-notes.txt", DemoComputer.fileName("../../my notes.txt"))
    assertEquals("file", DemoComputer.fileName("..."))
    assertEquals("txt", DemoComputer.fileName(".txt"))
    assertEquals("a-b", DemoComputer.fileName("a\\\\b/a-b"))
    assertEquals("x".repeat(60) + ".pdf", DemoComputer.fileName("x".repeat(80) + ".pdf"))
    assertEquals("Café.md", DemoComputer.fileName("Cafe\u0301.md"))
  }

  @Test
  fun theButtonsChangeTheDemo() = runBlocking {
    val l = link()
    until(l) { it.agents.isNotEmpty() }
    assertTrue(l.pin("demo-3"))
    l.snooze("demo-3")
    assertTrue(until(l) { f -> f.agents.firstOrNull { it.key == "demo-3" }?.snoozed == true }.agent("demo-3").pinned)
    l.snooze("demo-3", off = true)
    until(l) { f -> f.agents.firstOrNull { it.key == "demo-3" }?.snoozed == false }
    Unit
  }

  @Test
  fun aHeartOrGoOnWhileAMenuIsOpenIsRefused() = runBlocking {
    val l = link()
    until(l) { it.agents.isNotEmpty() }
    assertEquals(Problem.Refused(DemoComputer.MENU_OPEN), assertFailsWith<Problem.Refused> { l.goOn("demo-1") })
    assertEquals(Problem.Refused(DemoComputer.MENU_OPEN), assertFailsWith<Problem.Refused> { l.heart("demo-1") })
  }

  @Test
  fun aHeartTypesAThumbsUp() = runBlocking {
    val l = link()
    val feed = until(l) { it.agents.isNotEmpty() }
    val calm = feed.agents.first { it.menu == null && it.state !in setOf("asks", "question") && it.steps.lastOrNull { s -> s.kind != "screen" }?.let { s -> s.kind == "say" && s.text?.trim()?.endsWith("?") == true } != true }
    assertEquals(calm.hearts + 1, l.heart(calm.key))
    until(l) { f -> f.agents.firstOrNull { it.key == calm.key }?.talk?.any { it.text == DemoComputer.THUMBS } == true }
    Unit
  }

  @Test
  fun theAgentAtWorkFinishesByItself() = runBlocking {
    val l = link(end = 100)
    until(l) { f -> f.agents.firstOrNull { it.key == "demo-4" }?.group == Agent.Group.Done }
    Unit
  }

  @Test
  fun onlyAnAgentAtWorkStops() = runBlocking {
    val l = link()
    until(l) { it.agents.isNotEmpty() }
    assertFailsWith<Problem.Refused> { l.stop("demo-1") }
    l.stop("demo-4")
    until(l) { f -> f.agents.firstOrNull { it.key == "demo-4" }?.lastAnswer == "Stopped. Tell me what to do next." }
    Unit
  }

  @Test
  fun aPhotoGoesToTheDemoAndComesBack() = runBlocking {
    val l = link()
    until(l) { it.agents.isNotEmpty() }
    val jpeg = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte()) + ByteArray(200)
    assertFailsWith<Problem.Refused> { l.say("demo-3", "", Link.Extra.Photo(ByteArray(200))) }
    l.say("demo-3", "", Link.Extra.Photo(jpeg))
    val step = until(l) { f -> f.agents.firstOrNull { it.key == "demo-3" }?.steps?.any { it.photo } == true }.agent("demo-3").steps.first { it.photo }
    assertEquals("Look at this picture.", step.text)
    assertTrue(l.image("demo-3", step.n).contentEquals(jpeg))
  }
}
