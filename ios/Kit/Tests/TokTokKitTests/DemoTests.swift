import Foundation
import Testing

@testable import TokTokKit

/// The demo inside the app: the same Link as for a computer, against DemoComputer.
struct DemoTests {
  static func link(end: Duration = .seconds(30)) -> Link {
    Link(DemoComputer.pairing, transport: DemoComputer(pause: .milliseconds(50), end: end), userAgent: LinkTests.agent)
  }

  /// The first feed of the live events for which ok is true. Two seconds at most.
  static func until(_ link: Link, _ ok: @escaping @Sendable (Feed) -> Bool) async throws -> Feed {
    try await withThrowingTaskGroup(of: Feed?.self) { g in
      g.addTask {
        for try await feed in link.events() where ok(feed) { return feed }
        return nil
      }
      g.addTask {
        try await Task.sleep(for: .seconds(2))
        return nil
      }
      let first = try await g.next() ?? nil
      g.cancelAll()
      return try #require(first)
    }
  }

  @Test func theDemoHasTheAgentsOfTheComputerDemo() async throws {
    let feed = try await Self.until(Self.link()) { !$0.agents.isEmpty }
    #expect(feed.agents.count == 9)
    #expect(try await Self.link().settings().savedReplies == DemoComputer.savedReplies)
    #expect(feed.agents.first?.key == "demo-1" && feed.agents.first?.menu?.kind == "approval")
    // The approval says what it deletes, so App Review sees that too.
    #expect(feed.agents.first?.menu?.loss?.words == "This deletes 3 files, 1,284 lines")
    #expect(feed.agents.contains { $0.group == .working })
    #expect(feed.agents.contains { !$0.replies.isEmpty })
  }

  @Test func anApprovalGoesOutAndTheAgentAnswers() async throws {
    let link = Self.link()
    let first = try await Self.until(link) { !$0.agents.isEmpty }
    let menu = try #require(first.agents.first?.menu)
    // An old mark is refused, as on the computer.
    await #expect(throws: Link.Problem.refused("The menu changed. Read it again before you answer.")) { try await link.answer("demo-1", sig: "old", index: 0) }
    try await link.answer("demo-1", sig: menu.sig, index: 0)
    let done = try await Self.until(link) { f in f.agents.first { $0.key == "demo-1" }?.lastAnswer == DemoComputer.answer }
    let a = try #require(done.agents.first { $0.key == "demo-1" })
    #expect(a.menu == nil && a.group == .done)
    #expect(a.talk.suffix(2).map(\.kind) == ["user", "say"])
    #expect(a.talk.suffix(2).first?.text == "Yes")
  }

  @Test func yourOwnWordsAndAMessageWhileAMenuIsOpen() async throws {
    let link = Self.link()
    let first = try await Self.until(link) { !$0.agents.isEmpty }
    await #expect(throws: Link.Problem.refused("A menu is open. Answer it first, because typed text could pick a choice.")) {
      try await link.say("demo-2", "Hello")
    }
    let rain = try #require(first.agents.first { $0.key == "demo-2" }?.menu)
    let free = try #require(rain.options.firstIndex { $0.free })
    try await link.answer("demo-2", sig: rain.sig, index: free, text: "Dots for each hour")
    let feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-2" }?.steps.contains { $0.text == "Dots for each hour" } == true }
    #expect(feed.agents.first { $0.key == "demo-2" }?.menu == nil)
  }

  @Test func aPhotoGoesToTheDemoAndComesBack() async throws {
    let link = Self.link()
    _ = try await Self.until(link) { !$0.agents.isEmpty }
    let photo = try #require(Picture.jpeg(cameraFile(300, 200)))
    await #expect(throws: Link.Problem.refused("This is not a picture that TokTok can send.")) {
      try await link.say("demo-3", "", with: .photo(Data("no".utf8)))
    }
    try await link.say("demo-3", "", with: .photo(photo))
    let feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-3" }?.steps.contains { $0.photo } == true }
    let step = try #require(feed.agents.first { $0.key == "demo-3" }?.steps.last { $0.photo })
    #expect(step.text == "Look at this picture." && step.image && step.hasPicture)
    #expect(try await link.image("demo-3", n: step.n) == photo)
    await #expect(throws: Link.Problem.refused("No image.")) { try await link.image("demo-3", n: 0) }
    try await link.say("demo-9", "", with: .file(name: "../plan.md", data: Data("# Plan".utf8)))
    _ = try await Self.until(link) { f in
      f.agents.first { $0.key == "demo-9" }?.steps.contains { $0.text == "Look at this file.\n\nFile: /demo/files/1-00000000/plan.md" } == true
    }
  }

  @Test func aFileGetsTheNameThatTokTokGivesIt() {
    // The cases of fileOf in src/photos.js.
    #expect(DemoComputer.fileName("../plan.md") == "plan.md")
    #expect(DemoComputer.fileName("C:\\Users\\me\\a b?.txt") == "a-b-.txt")
    #expect(DemoComputer.fileName(".env") == "env")
    #expect(DemoComputer.fileName("....") == "file")
    #expect(DemoComputer.fileName("") == "file")
    #expect(DemoComputer.fileName(String(repeating: "x", count: 80) + ".swift") == String(repeating: "x", count: 60) + ".swift")
  }

  @Test func theButtonsChangeTheDemo() async throws {
    let link = Self.link()
    _ = try await Self.until(link) { !$0.agents.isEmpty }
    await #expect(throws: Link.Problem.refused("This agent asks you something, and a heart could count as a yes. Answer it in Chat.")) {
      try await link.heart("demo-6")
    }
    #expect(try await link.heart("demo-3") == 1)
    #expect(try await link.heart("demo-3", double: true) == 2)
    #expect(try await link.pin("demo-3"))
    try await link.snooze("demo-9")
    var feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-9" }?.snoozed == true }
    #expect(feed.agents.first { $0.key == "demo-3" }.map { $0.hearts == 2 && $0.pinned } == true)
    #expect(!Feed.order(seen: [], feed.agents).contains { $0.key == "demo-9" })
    try await link.snooze("demo-9", off: true)
    feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-9" }?.snoozed == false }
    #expect(Feed.order(seen: [], feed.agents).contains { $0.key == "demo-9" })
    #expect(try await link.settings().name == "Demo")
    #expect(try await link.commands("demo-3").contains { $0.name == "/usage" })
  }

  @Test func aHeartOrGoOnWhileAMenuIsOpenIsRefused() async throws {
    let link = Self.link()
    _ = try await Self.until(link) { !$0.agents.isEmpty }
    // On the computer, a heart types a thumbs up, and typed text could pick a choice of the open menu.
    await #expect(throws: Link.Problem.refused(DemoComputer.menuOpen)) { try await link.heart("demo-1") }
    await #expect(throws: Link.Problem.refused(DemoComputer.menuOpen)) { try await link.goOn("demo-1") }
    // A second answer to a menu that is gone gets the words of the computer.
    let first = try await Self.until(link) { !$0.agents.isEmpty }
    let sig = try #require(first.agents.first { $0.key == "demo-1" }?.menu?.sig)
    try await link.answer("demo-1", sig: sig, index: 0)
    await #expect(throws: Link.Problem.refused("The menu is gone. Someone answered it already.")) { try await link.answer("demo-1", sig: sig, index: 0) }
  }

  @Test func aHeartTypesAThumbsUp() async throws {
    let link = Self.link()
    _ = try await Self.until(link) { !$0.agents.isEmpty }
    #expect(try await link.heart("demo-9") == 1)
    let feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-9" }?.lastAnswer == DemoComputer.answer }
    #expect(feed.agents.first { $0.key == "demo-9" }?.talk.suffix(2).first?.text == DemoComputer.thumbs)
  }

  @Test func theAgentAtWorkFinishesByItself() async throws {
    let link = Self.link(end: .milliseconds(100))
    let feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-4" }?.group == .done }
    #expect(feed.agents.first { $0.key == "demo-4" }?.lastAnswer == "All 200 recipes are in the book, and all 24 tests pass.")
    // The agent that finished last is the first of the done agents, as on the computer.
    #expect(feed.agents.first { $0.group == .done }?.key == "demo-4")
  }

  @Test func onlyAnAgentAtWorkStops() async throws {
    let link = Self.link()
    _ = try await Self.until(link) { !$0.agents.isEmpty }
    await #expect(throws: Link.Problem.refused("This agent does not work now, so there is nothing to stop.")) { try await link.stop("demo-3") }
    try await link.stop("demo-4")
    let feed = try await Self.until(link) { f in f.agents.first { $0.key == "demo-4" }?.group == .done }
    #expect(feed.agents.first { $0.key == "demo-4" }?.lastAnswer == "Stopped. Tell me what to do next.")
    // The order of need, as on the computer: a done agent comes after the agents in trouble.
    let stopped = try #require(feed.agents.firstIndex { $0.key == "demo-4" })
    #expect(feed.agents[..<stopped].contains { $0.group == .trouble })
    #expect(!feed.agents[stopped...].contains { $0.group == .trouble })
  }
}
