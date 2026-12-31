import Foundation
import Testing

@testable import TokTokKit

/// The events have the form of `GET /api/v1/stream?parts=1` of the demo (`src/demo.js`).
struct FeedTests {
  static let weather = #"""
    {"key":"demo-2","kind":"grok","label":"grok","model":"grok-4.7","title":"Pick a chart for the rain forecast","folder":"weather-app","group":"waiting","state":"question","why":"Waits for you, 2 min","facts":"","branch":"main","menu":{"kind":"question","title":"How do you want to see the rain?","sig":"d2","options":[{"label":"Bars for each hour","note":"Easy to read on a phone"},{"label":"Type something else","free":true}]},"replies":[],"pinned":false,"snoozed":false,"computer":{"id":"demo","name":"Mac mini"},"steps":[],"a field of a newer TokTok":{"x":1}}
    """#
  static let shop = #"""
    {"key":"demo-1","kind":"claude","label":"claude-code","title":"Remove the old price tables","folder":"bakery-shop","group":"waiting","why":"Waits for approval, 6 min","facts":"Edited 1 file, 41 tests pass","branch":"main","menu":{"kind":"approval","title":"Do you want to proceed?","command":"rm -r src/old-prices","sig":"d1","options":[{"label":"Yes"},{"label":"No"}]}}
    """#

  @Test func anEventGivesTheAgentsInTheirOrder() throws {
    var feed = Feed()
    #expect(feed.loading)
    try feed.take(#"{"agents":[\#(Self.shop),\#(Self.weather)],"errors":[],"limits":{}}"#)
    #expect(!feed.loading)
    #expect(feed.agents.map(\.key) == ["demo-1", "demo-2"])
    let w = feed.agents[1]
    #expect(w.label == "grok" && w.folder == "weather-app" && w.group == .waiting && w.why == "Waits for you, 2 min")
    #expect(w.menu?.sig == "d2" && w.menu?.options.map(\.label) == ["Bars for each hour", "Type something else"])
    #expect(w.menu?.options.map(\.free) == [false, true])
    #expect(w.menu?.options.first?.note == "Easy to read on a phone")
    #expect(w.computer == "Mac mini")
    #expect(feed.agents[0].menu?.command == "rm -r src/old-prices")
  }

  @Test func anAgentThatDidNotChangeKeepsItsLastCopy() throws {
    var feed = Feed()
    try feed.take(#"{"agents":[\#(Self.shop),\#(Self.weather)]}"#)
    try feed.take(#"{"agents":[{"key":"demo-2","same":true},{"key":"demo-1","same":true}]}"#)
    #expect(feed.agents.map(\.key) == ["demo-2", "demo-1"])
    #expect(feed.agents[0].menu?.sig == "d2")
    // An agent that is not in the event is gone.
    try feed.take(#"{"agents":[{"key":"demo-1","same":true}]}"#)
    #expect(feed.agents.map(\.key) == ["demo-1"])
  }

  @Test func aMarkWithoutACopyNeedsAFullList() {
    var feed = Feed()
    #expect(throws: Feed.Problem.unknownAgent("demo-9")) { try feed.take(#"{"agents":[{"key":"demo-9","same":true}]}"#) }
  }

  @Test func oneBadAgentStaysOutAndTheOthersStay() throws {
    var feed = Feed()
    try feed.take(#"{"agents":[{"title":"no key"},null,7,\#(Self.shop)]}"#)
    #expect(feed.agents.map(\.key) == ["demo-1"])
  }

  @Test func aGroupOrAFieldOfANewerTokTokDoesNotBreakTheApp() throws {
    var feed = Feed()
    try feed.take(#"{"agents":[{"key":"k","group":"dreaming","menu":null}],"loading":true,"news":[1,2]}"#)
    #expect(feed.agents.first?.group == .working)
    #expect(feed.agents.first?.label == "")
    #expect(feed.loading)
  }

  @Test func textThatIsNotAnEventIsRefused() {
    var feed = Feed()
    #expect(throws: Feed.Problem.notAnEvent) { try feed.take("not json") }
    #expect(throws: Feed.Problem.notAnEvent) { try feed.take(#"{"errors":[]}"#) }
  }

  @Test func theCardsThatYouSawKeepTheirPlaces() throws {
    var feed = Feed()
    let agent = { (key: String, group: String) in #"{"key":"\#(key)","group":"\#(group)"}"# }
    try feed.take(#"{"agents":[\#(agent("a", "waiting")),\#(agent("b", "waiting")),\#(agent("c", "working"))]}"#)
    #expect(Feed.order(seen: [], feed.agents).map(\.key) == ["a", "b", "c"])
    // You answered a. It works now, so TokTok puts it after b. On the screen it stays first, and b comes next.
    try feed.take(#"{"agents":[\#(agent("b", "waiting")),\#(agent("a", "working")),\#(agent("c", "working"))]}"#)
    #expect(Feed.order(seen: ["a"], feed.agents).map(\.key) == ["a", "b", "c"])
    // A new agent that needs you comes after the cards that you saw, before the others.
    try feed.take(#"{"agents":[\#(agent("d", "waiting")),\#(agent("b", "waiting")),\#(agent("a", "working")),\#(agent("c", "working"))]}"#)
    #expect(Feed.order(seen: ["a", "b"], feed.agents).map(\.key) == ["a", "b", "d", "c"])
    // An agent that closed goes away, also from the cards that you saw.
    try feed.take(#"{"agents":[\#(agent("d", "waiting")),\#(agent("c", "working"))]}"#)
    #expect(Feed.order(seen: ["a", "b", "a"], feed.agents).map(\.key) == ["d", "c"])
  }

  @Test func aSnoozedCardStaysOutOfTheFeed() throws {
    var feed = Feed()
    try feed.take(#"{"agents":[{"key":"a","group":"waiting","snoozed":true},{"key":"b","group":"done"},{"key":"c","group":"idle"}]}"#)
    #expect(Feed.order(seen: ["a"], feed.agents).map(\.key) == ["b", "c"])
    #expect(feed.agents.last?.group == .idle)
  }

  @Test func theStepsGiveTheChatAndTheLastAnswer() throws {
    var feed = Feed()
    // The steps of demo-3 in src/demo.js, with one step that the app cannot read.
    let steps = #"""
      [{"t":1798700800000,"kind":"user","text":"Make the snake faster.","n":1},
       {"t":1798700904153,"kind":"edit","file":"src/snake.js","minus":1,"plus":1,"del":["level * 1.5"],"add":["Math.min(level, 9) * 1.5"],"n":3},
       "not a step",
       {"t":1798700924153,"kind":"run","cmd":"npm test","out":["# pass 19","# fail 0"],"ok":true,"n":4},
       {"t":1798700944153,"kind":"say","text":"Done. All 19 tests pass.","n":5}]
      """#
    try feed.take(#"{"agents":[{"key":"demo-3","group":"done","state":"done","hearts":2,"chats":2,"steps":\#(steps)}]}"#)
    let a = try #require(feed.agents.first)
    #expect(a.steps.map(\.kind) == ["user", "edit", "run", "say"])
    #expect(a.talk.map(\.n) == [1, 5])
    #expect(a.lastAnswer == "Done. All 19 tests pass.")
    #expect(a.steps[1].file == "src/snake.js" && a.steps[1].add == ["Math.min(level, 9) * 1.5"] && a.steps[1].plus == 1)
    #expect(a.steps[2].cmd == "npm test" && a.steps[2].ok == true && a.steps[2].out.last == "# fail 0")
    #expect(a.hearts == 2 && a.chats == 2 && a.state == "done")
  }

  @Test func theLinesGiveOneEventAtTheEmptyLine() {
    var lines = EventLines()
    #expect(lines.take(": beat") == nil)
    #expect(lines.take("") == nil)
    #expect(lines.take(#"data: {"agents":[]}"#) == nil)
    #expect(lines.take("") == #"{"agents":[]}"#)
    #expect(lines.take("data:a") == nil)
    #expect(lines.take("data: b") == nil)
    #expect(lines.take("event: other") == nil)
    #expect(lines.take("") == "a\nb")
  }
}
