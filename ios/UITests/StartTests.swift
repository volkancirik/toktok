import XCTest

/// The app on a simulator, with real taps and the keyboard of the phone.
final class StartTests: XCTestCase {
  private let key = "#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef"

  /// The app starts again for each link, so no text of the last link stays in the field.
  @MainActor func testTheAppReadsALinkAsTheComputerDoes() {
    let app = XCUIApplication()
    for (link, words) in [
      ("http://192.168.1.20:4747/\(key)", "Good: http://192.168.1.20:4747"),
      ("http://8.8.8.8:4747/\(key)", "This address is not in your own network and not in Tailscale."),
      ("http://192.168.1.20:4747/", "This is not a link of TokTok. On your computer, run toktok phone."),
    ] {
      app.launch()
      XCTAssert(app.navigationBars["TokTok"].waitForExistence(timeout: 20), "The first screen does not open")
      let field = app.textFields["link"]
      let result = app.staticTexts["result"]
      field.tap()
      field.typeText(link)
      app.buttons["check"].tap()
      XCTAssert(result.waitForExistence(timeout: 5), "No answer for \(link)")
      XCTAssertEqual(result.label, words, link)
    }
  }
}
