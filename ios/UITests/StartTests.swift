import XCTest

/// The app on a simulator, with real taps and the keyboard of the phone.
final class StartTests: XCTestCase {
  private let key = "#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef"

  @MainActor func testTheAppReadsALinkAsTheComputerDoes() {
    let app = XCUIApplication()
    app.launch()
    XCTAssert(app.navigationBars["TokTok"].waitForExistence(timeout: 20), "The first screen does not open")
    let field = app.textFields["link"]
    let check = app.buttons["check"]
    let result = app.staticTexts["result"]

    for (link, words) in [
      ("http://192.168.1.20:4747/\(key)", "Good: http://192.168.1.20:4747"),
      ("http://8.8.8.8:4747/\(key)", "This address is not in your own network and not in Tailscale."),
      ("http://192.168.1.20:4747/", "This is not a link of TokTok. On your computer, run toktok phone."),
    ] {
      field.tap()
      if let old = field.value as? String, old != field.placeholderValue {
        field.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: old.count))
      }
      field.typeText(link)
      check.tap()
      XCTAssert(result.waitForExistence(timeout: 5), "No answer for \(link)")
      XCTAssertEqual(result.label, words, link)
    }
  }
}
