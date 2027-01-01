import Testing

@testable import TokTokKit

struct SpokenTests {
  @Test func theWordsThatYouSpeakGoAfterTheWordsInTheField() {
    #expect(Spoken.join("", "Run the tests") == "Run the tests")
    #expect(Spoken.join("Fix the", "login page") == "Fix the login page")
    #expect(Spoken.join("First line\n", "second line") == "First line\nsecond line")
    #expect(Spoken.join("Stay. ", " Go on ") == "Stay. Go on")
    #expect(Spoken.join("Nothing heard", "  ") == "Nothing heard")
  }
}
