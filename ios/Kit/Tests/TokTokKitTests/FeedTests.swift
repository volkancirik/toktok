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

  /// The menus of the collector (`src/collector.js`), with what an approval allows.
  static func approval(_ menu: String) -> String {
    #"{"key":"a","kind":"claude","label":"claude-code","title":"","folder":"shop","group":"waiting","menu":\#(menu)}"#
  }

  @Test func anApprovalSaysWhatYouWouldLose() throws {
    var feed = Feed()
    try feed.take(
      #"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"Do you want to proceed?","command":"rm -r src/old","part":true,"sig":"s","options":[{"label":"Yes"}],"loss":{"count":2001,"lines":91234,"more":true,"files":[{"file":"src/old/a.json","lines":902,"bytes":40000},{"file":"src/old/logo.png","lines":null,"bytes":1500}]}}"#))]}"#
    )
    let m = try #require(feed.agents.first?.menu)
    #expect(m.part && m.context.isEmpty && m.edit == nil)
    let loss = try #require(m.loss)
    #expect(loss.words == "This deletes more than 2,001 files, more than 91,234 lines")
    #expect(loss.shared == "src/old/")
    #expect(loss.files.map(\.lines) == [902, nil] && loss.files[1].bytes == 1500)
    // The files of two folders share no folder.
    try feed.take(
      #"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"","command":"rm a.txt b/c.txt","sig":"s","loss":{"count":1,"lines":1,"files":[{"file":"b/c.txt","lines":1,"bytes":2},{"file":"a.txt","lines":0,"bytes":0}]}}"#))]}"#
    )
    #expect(feed.agents.first?.menu?.loss?.shared == "")
    #expect(feed.agents.first?.menu?.loss?.words == "This deletes 1 file, 1 line")
  }

  @Test func anApprovalOfAnEditSaysWhichLinesGoAndCome() throws {
    var feed = Feed()
    let change = #"{"file":"src/price.js","add":["let a = 1;","let b = 2;"],"del":["old();"],"plus":2,"minus":1,"patch":true,"size":3}"#
    try feed.take(#"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"Edit?","sig":"s","options":[],"edit":\#(change)}"#))]}"#)
    let c = try #require(feed.agents.first?.menu?.edit)
    #expect(c.name == "price.js" && c.folder == "src/" && c.patch && !c.gone)
    #expect(c.words == "Edits in src/" && c.lines == "Lines: 2 added, 1 removed")
    #expect(c.add == ["let a = 1;", "let b = 2;"] && c.del == ["old();"])
    let gone = #"{"file":"notes.md","add":[],"del":["a","b"],"plus":0,"minus":12,"gone":true}"#
    try feed.take(#"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"","sig":"s","edit":\#(gone)}"#))]}"#)
    #expect(feed.agents.first?.menu?.edit?.words == "Deletes")
    #expect(feed.agents.first?.menu?.edit?.lines == "Lines: 12 lines removed")
    let write = #"{"file":"a/b/new.txt","add":["x"],"del":[],"plus":3,"minus":0}"#
    try feed.take(#"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"","sig":"s","edit":\#(write)}"#))]}"#)
    #expect(feed.agents.first?.menu?.edit?.words == "Writes in a/b/")
    #expect(feed.agents.first?.menu?.edit?.lines == "Lines: 3 added")
    #expect(feed.agents.first?.menu?.edit?.patch == false)
  }

  @Test func aTrustQuestionShowsTheFolderWhereTheAgentWorks() throws {
    var feed = Feed()
    let menu = #"{"kind":"trust","title":"Do you trust the files in this folder?","sig":"s","options":[{"label":"Yes"}]}"#
    try feed.take(
      #"{"agents":[\#(Self.approval(menu).replacingOccurrences(of: "\"folder\":\"shop\"", with: #""folder":"shop","cwd":"/Users/me/copies/shop-2""#))]}"#)
    #expect(feed.agents.first?.place == "~/copies/shop-2")
    #expect(feed.agents.first?.menu?.kind == "trust")
    try feed.take(#"{"agents":[{"key":"b","cwd":"/srv/Users/x"},{"key":"c"}]}"#)
    #expect(feed.agents.map(\.place) == ["/srv/Users/x", ""])
  }

  @Test func aPartOfTheMenuThatTheAppCannotReadDoesNotHideTheMenu() throws {
    var feed = Feed()
    try feed.take(
      #"{"agents":[\#(Self.approval(#"{"kind":"approval","title":"Go?","sig":"s","options":[{"label":"Yes"}],"loss":{"count":"many"},"edit":[1],"context":["Allow the tool?","  fetch example.com"]}"#))]}"#
    )
    let m = try #require(feed.agents.first?.menu)
    #expect(m.loss == nil && m.edit == nil && m.options.map(\.label) == ["Yes"])
    #expect(m.context == ["Allow the tool?", "  fetch example.com"])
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

  @Test func theStepsSayWhichOnesHaveAPicture() throws {
    var feed = Feed()
    // As `steps` in `view` of src/collector.js: your photo, a picture of the agent, and the screenshot of a run.
    let steps = #"""
      [{"kind":"user","text":"Look at this picture.","image":true,"photo":true,"n":1},
       {"kind":"image","image":true,"n":2},
       {"kind":"run","cmd":"npm run shot","pic":"shots/home.png","n":3},
       {"kind":"say","text":"Here it is.","image":{"odd":1},"n":4}]
      """#
    try feed.take(#"{"agents":[{"key":"demo-5","group":"done","state":"done","steps":\#(steps)}]}"#)
    let a = try #require(feed.agents.first)
    #expect(a.steps.map(\.hasPicture) == [true, true, true, false])
    #expect(a.steps.map(\.photo) == [true, false, false, false])
    #expect(a.steps[2].pic == "shots/home.png")
    // The last picture of the agent is the screenshot. Your own photo does not count.
    #expect(a.lastPicture?.n == 3)
    try feed.take(#"{"agents":[{"key":"demo-5","group":"done","state":"done","steps":[{"kind":"user","image":true,"photo":true,"n":1}]}]}"#)
    #expect(feed.agents.first?.lastPicture == nil)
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
