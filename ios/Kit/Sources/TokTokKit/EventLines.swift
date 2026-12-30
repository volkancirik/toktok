import Foundation

/// Reads the server-sent events of `GET /api/v1/stream`, one line at a time.
///
/// An event is one or more `data:` lines and an empty line. A line that starts with `:` is a beat: it only shows that the line still works.
public struct EventLines: Sendable {
  var data: [String] = []

  public init() {}

  /// Takes one line without its line break. At the empty line after an event, it gives the data of that event.
  public mutating func take(_ line: String) -> String? {
    if line.isEmpty {
      defer { data.removeAll() }
      return data.isEmpty ? nil : data.joined(separator: "\n")
    }
    guard line.hasPrefix("data:") else { return nil }
    let value = line.dropFirst(5)
    data.append(String(value.first == " " ? value.dropFirst() : value))
    return nil
  }
}
