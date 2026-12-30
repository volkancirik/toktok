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

  // A picture of the screen at a failure, because xcodebuild says only which step failed. The run is not at its end yet here, so hasSucceeded is still false: count the failures.
  override func tearDown() async throws {
    if (testRun?.totalFailureCount ?? 0) > 0 { shot("failed-\(name.split(separator: " ").last?.filter(\.isLetter) ?? "test")") }
    XCUIDevice.shared.orientation = .portrait
  }

  func shot(_ name: String) {
    guard let dir = env["TOKTOK_SHOTS"] else { return }
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(dir)/\(name).png"))
  }

  // The element that you can tap now. The feed holds the buttons of other cards too, out of view.
  // Each look at a button asks the simulator again. On a Mac with a high load that takes seconds, so the wait is long. The element comes as soon as it is there.
  func shown(_ q: XCUIElementQuery, _ what: String, timeout: Double = 20) -> XCUIElement {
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

  // The simulator can turn late, or lose the first request. So the test asks again, and waits until the window has turned.
  func turn(_ to: UIDeviceOrientation) {
    let wide = to.isLandscape, end = Date().addingTimeInterval(10)
    XCUIDevice.shared.orientation = to
    var again = Date().addingTimeInterval(5)
    while Date() < end && (screen.width > screen.height) != wide {
      if Date() > again { XCUIDevice.shared.orientation = wide ? .portrait : .landscapeLeft; RunLoop.current.run(until: Date().addingTimeInterval(0.5)); XCUIDevice.shared.orientation = to; again = .distantFuture }
      RunLoop.current.run(until: Date().addingTimeInterval(0.25))
    }
    RunLoop.current.run(until: Date().addingTimeInterval(1))
  }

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
    // A Mac with a high load can need more than 10 seconds here. Two steps with their own waits tell which one is slow.
    shown(web.buttons.matching(label("Chat")), "Chat").tap()
    XCTAssert(web.textViews.matching(NSPredicate(format: "placeholderValue CONTAINS %@", "Add a comment")).firstMatch.waitForExistence(timeout: 20), "the chat does not open")
    XCTAssert(web.staticTexts.matching(label("Dots for each hour")).firstMatch.waitForExistence(timeout: 20), "the chat does not show your answer")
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

    turn(.landscapeLeft)
    shot("6-terminal-turned")
    XCTAssertGreaterThan(screen.width, screen.height, "the phone did not turn")
    XCTAssertGreaterThan(back.frame.width, back.frame.height, "the terminal is on its side in the turned phone")
    aboveKeyboard(box, "the terminal, phone turned")
    // While you type in a turned phone, the bar of iOS above the keyboard leaves only a low strip of the page. The text box and the keys share one row there.
    let tab = shown(web.buttons.matching(label("Tab")), "the Tab key of the turned terminal")
    let bar = ["Done", "Previous", "Next"].map { safari.buttons[$0] }.filter { $0.exists }.map(\.frame).reduce(CGRect.null) { $0.union($1) }
    print("TOKTOK turned: window \(screen) box \(box.frame) back \(back.frame) tab \(tab.frame) bar of iOS \(bar) keyboard \(keyboard.frame)")
    XCTAssertEqual(tab.frame.midY, box.frame.midY, accuracy: 6, "the keys are not in the row of the text box")
    XCTAssertGreaterThan(box.frame.width, screen.width * 0.4, "the text box of the turned terminal is too narrow")
    for (what, e) in [("the text box", box.frame), ("Turn back", back.frame), ("Tab", tab.frame)] where !bar.isNull {
      XCTAssertFalse(e.intersects(bar), "the bar of iOS over the keyboard covers \(what)")
    }
    // A key of the terminal keeps the keyboard up, and the row stays where it is. The demo refuses the key itself, because it has no real agent.
    tab.tap()
    RunLoop.current.run(until: Date().addingTimeInterval(1.5))
    XCTAssert(keyboard.exists, "a key of the terminal closes the keyboard")
    XCTAssertEqual(tab.frame.midY, box.frame.midY, accuracy: 6, "the row moves after a key")
    box.typeText(" /tmp")
    XCTAssertEqual(box.value as? String, "ls -la /tmp", "the turned terminal does not take the words")

    // You can leave the terminal while the keyboard is up.
    back.tap()
    XCTAssert(back.waitForNonExistence(timeout: 5), "Turn back does not close the terminal while the keyboard is up")
    RunLoop.current.run(until: Date().addingTimeInterval(1))
    shot("7-feed-turned")
    // The feed of a turned phone takes the whole screen. A small drawn phone in the middle would have its buttons far from the edge.
    let share = shown(web.buttons.matching(label("Share")), "the feed in the turned phone")
    XCTAssertGreaterThan(share.frame.maxX, screen.width * 0.85, "the turned feed is a small drawn phone, not the whole screen")
    // A command must show in full before you approve it. The bars of Safari leave a low page, so the choices go to the right of the command.
    let yes = shown(web.buttons.matching(label("Yes")), "the choices of the approval in the turned phone")
    XCTAssertGreaterThan(yes.frame.minX, screen.width * 0.4, "the choices are under the command in the turned phone, so the command has almost no room")
    // The page draws the command one letter at a time, so the test finds the lines above and below it: "Wants to run" and "This deletes 3 files".
    let above = shown(web.staticTexts.matching(label("Wants to run")), "the line above the command"), below = shown(web.staticTexts.matching(label("This deletes")), "the line below the command")
    print("TOKTOK command: above \(above.frame) below \(below.frame) yes \(yes.frame)")
    XCTAssertGreaterThan(below.frame.minY, above.frame.maxY + 20, "no room for the command between its lines")
    XCTAssertLessThanOrEqual(below.frame.maxY, screen.maxY, "the end of the command is below the screen")
    XCTAssertLessThanOrEqual(max(above.frame.maxX, below.frame.maxX), yes.frame.minX + 1, "the command is not at the left of the choices")
  }
}
