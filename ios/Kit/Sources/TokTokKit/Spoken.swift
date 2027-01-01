import Foundation

/// The words of the mic button go after the words that are in the field.
public enum Spoken {
  /// The field while you speak: its words from before, a space, then what the phone heard so far.
  public static func join(_ before: String, _ heard: String) -> String {
    let heard = heard.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !heard.isEmpty else { return before }
    guard let last = before.last else { return heard }
    return last.isWhitespace ? before + heard : before + " " + heard
  }

  /// One request of speech to text on the phone stops after this time. Then you tap the mic again.
  public static let most: Duration = .seconds(60)
}
