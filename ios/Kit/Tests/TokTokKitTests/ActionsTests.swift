import Foundation
import Testing

@testable import TokTokKit

/// The buttons of a card and the settings, against the made-up computer of LinkTests.
struct ActionsTests {
  static func link() -> (Link, FakeComputer) {
    let mac = FakeComputer()
    return (Link(LinkTests.pairing, transport: mac, userAgent: LinkTests.agent), mac)
  }

  @Test func theSettingsComeFromTheComputer() async throws {
    let (link, mac) = Self.link()
    // "terminal" is a button of the web page that the app does not have: that button keeps its usual action.
    await mac.set(
      answer: (
        "/api/v1/config", 200,
        #"{"name":"Mac mini","config":{"snoozeMinutes":10,"snoozeWakes":false,"buttons":{"heart":"continue","save":"pin","comment":"terminal"},"savedReplies":["Run the tests"," ","Explain it shorter"]},"own":false}"#
      ))
    let s = try await link.settings()
    #expect(s.name == "Mac mini" && s.snoozeMinutes == 10 && !s.snoozeWakes)
    #expect(s.buttons.heart == .continue && s.buttons.save == .pin && s.buttons.comment == .chat && s.buttons.doubleTap == .thumbs)
    #expect(s.snoozeWords == "Snoozed for 10 min")
    #expect(Settings().snoozeWords == "Snoozed for 30 min, or until it needs you")
    #expect(s.savedReplies == ["Run the tests", "Explain it shorter"])
    #expect(Settings().savedReplies.isEmpty)
  }

  @Test func aHeartTypesSoItHasALastMoment() async throws {
    let (link, mac) = Self.link()
    await mac.set(answer: ("/api/v1/heart", 200, #"{"ok":true,"hearts":3}"#))
    #expect(try await link.heart("demo-3", double: true) == 3)
    let r = try #require(await mac.signed.last)
    #expect(r.path.hasPrefix("/api/v1/heart?until="))
    #expect(r.body == #"{"double":true,"key":"demo-3"}"#)
  }

  @Test func aHeartForAQuestionIsRefusedWithTheWordsOfTokTok() async {
    let (link, mac) = Self.link()
    await mac.set(answer: ("/api/v1/heart", 409, #"{"error":"This agent asks you something. Answer it first.","code":"asks"}"#))
    await #expect(throws: Link.Problem.refused("This agent asks you something. Answer it first.")) { try await link.heart("demo-6") }
  }

  @Test func theOtherButtonsSendTheirBodies() async throws {
    let (link, mac) = Self.link()
    await mac.set(answer: ("/api/v1/pin", 200, #"{"ok":true,"pinned":true}"#))
    try await link.snooze("a")
    try await link.snooze("a", off: true)
    #expect(try await link.pin("a"))
    try await link.stop("a")
    try await link.seen("a")
    try await link.goOn("a")
    let signed = await mac.signed
    #expect(
      signed.map { $0.path.split(separator: "?").first.map(String.init) ?? "" } == [
        "/api/v1/snooze", "/api/v1/snooze", "/api/v1/pin", "/api/v1/stop", "/api/v1/seen", "/api/v1/continue",
      ])
    #expect(signed.map(\.body) == [#"{"key":"a"}"#, #"{"key":"a","off":true}"#, #"{"key":"a"}"#, #"{"key":"a"}"#, #"{"key":"a"}"#, #"{"key":"a"}"#])
    // Only "go on" types into the terminal. Stop presses Esc, and TokTok checks the state first.
    #expect(signed.map { $0.path.contains("until=") } == [false, false, false, false, false, true])
  }

  @Test func theCommandsOfAnAgentWithAKeyThatNeedsSigns() async throws {
    let (link, mac) = Self.link()
    await mac.set(answer: ("/api/v1/commands", 200, #"{"commands":[{"name":"/usage","text":"Usage of your account"}]}"#))
    #expect(try await link.commands("a b/c&d") == [Command(name: "/usage", text: "Usage of your account")])
    #expect(await mac.signed.last?.path == "/api/v1/commands?key=a%20b%2Fc%26d")
    // A letter that is not ASCII is sent with % too, so the address is always a good URL.
    _ = try await link.commands("café")
    #expect(await mac.signed.last?.path == "/api/v1/commands?key=caf%C3%A9")
  }

  @Test func anAnswerThatTheAppCannotReadIsAProblem() async {
    let (link, mac) = Self.link()
    await mac.set(answer: ("/api/v1/pin", 200, "[]"))
    await #expect(throws: Link.Problem.refused("TokTok sent an answer that this app cannot read. Update the app or TokTok.")) { try await link.pin("a") }
  }
}
