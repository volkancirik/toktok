import XCTest

// TokTok in Safari on an iPhone, as a person uses it: taps, the keyboard of the phone, and turns of the phone.
// ci/iphone.js starts a demo server and gives its address in TOKTOK_URL. The pictures go to TOKTOK_SHOTS.
@MainActor
final class PhoneTests: XCTestCase {
  let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  var web: XCUIElement { safari.webViews.firstMatch }
  var env: [String: String] { ProcessInfo.processInfo.environment }

  override func setUp() async throws {
    continueAfterFailure = false
    XCUIDevice.shared.orientation = .portrait
    let url = try XCTUnwrap(env["TOKTOK_URL"].flatMap(URL.init(string:)), "TOKTOK_URL is missing")
    XCUIDevice.shared.system.open(url)
    XCTAssert(safari.wait(for: .runningForeground, timeout: 20), "Safari did not open")
    let open = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Open"]
    if open.waitForExistence(timeout: 2) { open.tap() }
    XCTAssert(web.buttons["Home"].waitForExistence(timeout: 20), "the feed did not load")
  }

  override func tearDown() async throws { XCUIDevice.shared.orientation = .portrait }

  func shot(_ name: String) {
    guard let dir = env["TOKTOK_SHOTS"] else { return }
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
  }

  // The element that you can tap now. The feed holds the buttons of other cards too, out of view.
  func shown(_ q: XCUIElementQuery, _ what: String, timeout: Double = 8) -> XCUIElement {
    let end = Date().addingTimeInterval(timeout)
    while Date() < end {
      if let e = q.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return e }
      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    XCTFail("Not on the screen: \(what)"); return q.firstMatch
  }
  func label(_ text: String) -> NSPredicate { NSPredicate(format: "label CONTAINS %@", text) }
  var keyboard: XCUIElement { safari.keyboards.firstMatch }
  var screen: CGRect { safari.windows.firstMatch.frame }

  // The words that you type must stay in view above the keyboard.
  func aboveKeyboard(_ box: XCUIElement, _ what: String) {
    XCTAssert(keyboard.waitForExistence(timeout: 5), "\(what): no keyboard")
    RunLoop.current.run(until: Date().addingTimeInterval(2))
    XCTAssertGreaterThanOrEqual(box.frame.minY, screen.minY, "\(what): the text box is above the top of the screen")
    XCTAssertLessThanOrEqual(box.frame.maxY, keyboard.frame.minY + 1, "\(what): the keyboard covers the text box")
  }

  func testYourOwnAnswerToAQuestion() {
    // The weather card asks a question. It has "Type something else" as its last choice.
    var own = web.buttons.matching(label("Type something else")).firstMatch
    for _ in 0..<8 where !(own.exists && own.isHittable) { web.swipeUp(); RunLoop.current.run(until: Date().addingTimeInterval(1)); own = web.buttons.matching(label("Type something else")).firstMatch }
    shot("1-question")
    own.tap()
    let box = shown(web.textViews, "the text box for your answer")
    aboveKeyboard(box, "your own answer")
    shot("2-own-answer")
    box.typeText("Dots for each hour")
    shot("3-typed")
    box.typeText("\n")
    RunLoop.current.run(until: Date().addingTimeInterval(1.5))
    shot("3-sent")
    XCTAssert(own.waitForNonExistence(timeout: 15), "the question is still open after the answer")
    // Your answer is in the chat of the agent, as if you had typed it in the terminal.
    shown(web.buttons.matching(label("Chat")), "Chat").tap()
    XCTAssert(web.staticTexts.matching(label("Dots for each hour")).firstMatch.waitForExistence(timeout: 10), "the chat does not show your answer")
    shot("3-answered")
  }

  func testTheTerminalStandsAsThePhoneStands() {
    shown(web.buttons.matching(label("Share")), "Share").tap()
    shown(web.buttons.matching(label("Full terminal")), "Full terminal in Share").tap()
    let back = shown(web.buttons.matching(label("Turn back")), "the terminal")
    XCTAssertGreaterThan(back.frame.width, back.frame.height, "the terminal is on its side while the phone stands")
    shot("4-terminal")

    let box = shown(web.textViews.matching(NSPredicate(format: "placeholderValue CONTAINS %@", "real terminal")), "the text box of the terminal")
    box.tap()
    aboveKeyboard(box, "the terminal, phone up")
    box.typeText("ls -la")
    XCTAssertEqual(box.value as? String, "ls -la", "the text box does not take the words")
    shot("5-terminal-typing")

    XCUIDevice.shared.orientation = .landscapeLeft
    RunLoop.current.run(until: Date().addingTimeInterval(2))
    shot("6-terminal-turned")
    print("TOKTOK frames: window \(screen) web \(web.frame) box \(box.frame) back \(back.frame) keyboard \(keyboard.frame)")
    XCTAssertGreaterThan(screen.width, screen.height, "the phone did not turn")
    XCTAssertGreaterThan(box.frame.width, screen.width * 0.7, "the turned terminal does not take the whole width")
    XCTAssertGreaterThan(back.frame.width, back.frame.height, "the terminal is on its side in the turned phone")
    aboveKeyboard(box, "the terminal, phone turned")
    box.typeText(" /tmp")
    XCTAssertEqual(box.value as? String, "ls -la /tmp", "the turned terminal does not take the words")

    // The feed of a turned phone takes the whole screen. A small drawn phone in the middle would have its buttons far from the edge.
    back.tap()
    let share = shown(web.buttons.matching(label("Share")), "the feed in the turned phone")
    XCTAssertGreaterThan(share.frame.maxX, screen.width * 0.85, "the turned feed is a small drawn phone, not the whole screen")
    shot("7-feed-turned")
  }
}
