package com.volkancirik.toktok.kit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class FeedTest {
  private fun feed(vararg agents: String) = Feed().take("""{"agents":[${agents.joinToString(",")}]}""")

  @Test
  fun anEventGivesTheAgentsInTheirOrder() {
    val f = feed(
      """{"key":"claude:1","kind":"claude","label":"claude-code","title":"Fix the tests","folder":"shop","cwd":"/Users/me/work/shop","group":"waiting","why":"Waits for approval, 6 min","facts":"Edited 1 file","branch":"main","hearts":2,"chats":3,"computer":{"name":"studio"},
        "menu":{"kind":"approval","title":"Do you want to proceed?","command":"npm test","sig":"s1","options":[{"label":"Yes"},{"label":"No","note":"and tell it why"},{"label":"Type something else","free":true}]}}""",
      """{"key":"codex:2","group":"done","replies":[{"label":"Yes","say":"yes"}]}""",
    )
    val a = f.agents[0]
    assertEquals(listOf("claude:1", "codex:2"), f.agents.map { it.key })
    assertEquals(Agent.Group.Waiting, a.group)
    assertEquals("claude-code", a.label)
    assertEquals("~/work/shop", a.place)
    assertEquals("studio", a.computer)
    assertEquals(listOf("Yes", "No", "Type something else"), a.menu?.options?.map { it.label })
    assertEquals("and tell it why", a.menu?.options?.get(1)?.note)
    assertTrue(a.menu?.options?.get(2)?.free == true)
    assertEquals(listOf(Agent.Reply("Yes", "yes")), f.agents[1].replies)
    // Without a label, the kind is the name of the program.
    assertEquals("", f.agents[1].label)
    assertTrue(!f.loading)
  }

  @Test
  fun anApprovalSaysWhatYouWouldLose() {
    val a = feed("""{"key":"a","menu":{"kind":"approval","title":"t","command":"rm -r src/old","sig":"s","options":[],"loss":{"count":3,"lines":1284,"files":[{"file":"src/old/a.js","lines":900,"bytes":20000},{"file":"src/old/b.png","bytes":4096}]}}}""").agents[0]
    val loss = assertNotNull(a.menu?.loss)
    assertEquals("This deletes 3 files, 1,284 lines", loss.words)
    assertEquals("src/old/", loss.shared)
    assertEquals(null, loss.files[1].lines)
    assertEquals("This deletes more than 1 file, more than 2 lines", loss.copy(count = 1, lines = 2, more = true).words)
  }

  @Test
  fun anApprovalOfAnEditSaysWhichLinesGoAndCome() {
    val e = assertNotNull(feed("""{"key":"a","menu":{"kind":"approval","title":"t","sig":"s","options":[],"edit":{"file":"src/price.js","add":["a","b","c"],"del":["x"],"plus":3,"minus":1,"patch":true}}}""").agents[0].menu?.edit)
    assertEquals("price.js", e.name)
    assertEquals("Edits in src/", e.words)
    assertEquals("Lines: 3 added, 1 removed", e.lines)
    assertEquals("Writes", e.copy(file = "new.txt", minus = 0).words)
    assertEquals("Lines: 1 line removed", e.copy(gone = true).lines)
    assertEquals("Deletes in src/", e.copy(gone = true).words)
  }

  @Test
  fun aPartOfTheMenuThatTheAppCannotReadDoesNotHideTheMenu() {
    val m = assertNotNull(feed("""{"key":"a","menu":{"kind":"approval","title":"t","sig":"s","options":[{"label":"Yes"}],"edit":{"plus":3},"loss":"many","context":[1,2]}}""").agents[0].menu)
    assertNull(m.edit)
    assertNull(m.loss)
    assertEquals(emptyList(), m.context)
    assertEquals(listOf("Yes"), m.options.map { it.label })
  }

  @Test
  fun anAgentThatDidNotChangeKeepsItsLastCopy() {
    val first = feed("""{"key":"a","title":"One"}""", """{"key":"b","title":"Two"}""")
    val next = first.take("""{"agents":[{"key":"b","same":true},{"key":"a","title":"One more"}]}""")
    assertEquals(listOf("Two", "One more"), next.agents.map { it.title })
  }

  @Test
  fun aMarkWithoutACopyNeedsAFullList() {
    assertEquals("x", assertFailsWith<Feed.Problem.UnknownAgent> { Feed().take("""{"agents":[{"key":"x","same":true}]}""") }.key)
  }

  @Test
  fun oneBadAgentStaysOutAndTheOthersStay() {
    val f = feed("""{"key":"a"}""", """{"title":"no key"}""", """7""", """{"key":"c","menu":{"title":"no sig"}}""", """{"key":"d","steps":[{"kind":"say","text":"hi"},5,{"kind":"run","out":"not a list","ok":true}]}""")
    assertEquals(listOf("a", "d"), f.agents.map { it.key })
    assertEquals(listOf("say", "run"), f.agents[1].steps.map { it.kind })
    assertEquals(emptyList(), f.agents[1].steps[1].out)
  }

  @Test
  fun aGroupOrAFieldOfANewerTokTokDoesNotBreakTheApp() {
    val a = feed("""{"key":"a","group":"dreaming","future":{"x":1},"hearts":"many"}""").agents[0]
    assertEquals(Agent.Group.Working, a.group)
    assertEquals(0, a.hearts)
  }

  @Test
  fun textThatIsNotAnEventIsRefused() {
    assertFailsWith<Feed.Problem.NotAnEvent> { Feed().take("hello") }
    assertFailsWith<Feed.Problem.NotAnEvent> { Feed().take("""{"agents":3}""") }
  }

  @Test
  fun theCardsThatYouSawKeepTheirPlaces() {
    val agents = feed("""{"key":"a"}""", """{"key":"b"}""", """{"key":"c"}""").agents
    // You saw c, then a. b comes after them, in the order of need.
    assertEquals(listOf("c", "a", "b"), Feed.order(listOf("c", "a", "c"), agents).map { it.key })
    // A card of an agent that closed goes away.
    assertEquals(listOf("a", "b", "c"), Feed.order(listOf("gone"), agents).map { it.key })
  }

  @Test
  fun aSnoozedCardStaysOutOfTheFeed() {
    val agents = feed("""{"key":"a","snoozed":true}""", """{"key":"b"}""").agents
    assertEquals(listOf("b"), Feed.order(listOf("a"), agents).map { it.key })
  }

  @Test
  fun theStepsGiveTheChatAndTheLastAnswer() {
    val a = feed("""{"key":"a","steps":[{"n":1,"kind":"user","text":"Go"},{"n":2,"kind":"run","cmd":"npm test","ok":true},{"n":3,"kind":"say","text":"Done."},{"n":4,"kind":"screen","text":"menu"},{"n":5,"kind":"user","text":"x","image":true,"photo":true}]}""").agents[0]
    assertEquals(listOf(1, 3, 4, 5), a.talk.map { it.n })
    assertEquals("Done.", a.lastAnswer)
    assertTrue(a.steps.last().hasPicture)
  }

  @Test
  fun theLinesGiveOneEventAtTheEmptyLine() {
    val p = EventLines()
    assertNull(p.take(": beat"))
    assertNull(p.take("data: {\"a\":"))
    assertNull(p.take("data:1}"))
    assertEquals("{\"a\":\n1}", p.take(""))
    assertNull(p.take(""))
  }

  @Test
  fun theSettingsComeFromTheComputer() {
    val s = assertNotNull(Settings.of(J.parse("""{"name":"studio","config":{"snoozeMinutes":10,"snoozeWakes":false,"buttons":{"heart":"continue","save":"pin","share":"teleport"},"savedReplies":["Go on"," ",""]}}""")))
    assertEquals("studio", s.name)
    assertEquals(Settings.Action.Continue, s.buttons.heart)
    assertEquals(Settings.Action.Pin, s.buttons.save)
    // An action that the app does not have keeps the usual one.
    assertEquals(Settings.Action.Share, s.buttons.share)
    assertEquals(listOf("Go on"), s.savedReplies)
    assertEquals("Snoozed for 10 min", s.snoozeWords)
    assertEquals("Snoozed for 30 min, or until it needs you", Settings().snoozeWords)
  }
}
