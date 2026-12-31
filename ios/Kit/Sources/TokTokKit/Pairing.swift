import Foundation

/// The link in the QR code of `toktok phone`, for example `http://192.168.1.20:4747/#k=<id>.<key>`.
public struct Pairing: Equatable, Sendable {
  /// The id of the key: 8 hex characters.
  public let id: String
  /// The key: 32 hex characters. It goes into the keychain, and never out of the phone.
  public let key: String
  /// The address of the computer: the scheme, the host and the port, without the default port.
  public let base: String

  /// Why a link is not good.
  public enum Refusal: Error, Equatable, Sendable {
    /// The text is not a link of TokTok.
    case notALink
    /// The address is not in your own network and not in Tailscale.
    case notNear
  }

  /// Reads the text of the QR code with the rules of `parse` in `src/computers.js`.
  ///
  /// Only an address in your own network or in Tailscale is good, so the key cannot go to a place on the internet.
  /// The cases in `test/vectors/link.json` show each rule.
  public static func parse(_ text: String) throws(Refusal) -> Pairing {
    guard let url = URLComponents(string: text.trimmingCharacters(in: .whitespacesAndNewlines)),
      let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
      url.user == nil, url.password == nil,
      let host = url.host?.lowercased(), !host.isEmpty,
      // The system gives the name with %2F, %23 or %3F read as / # ?, and then the address goes to another host. The server refuses these too.
      host.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || ".-:[]".contains($0)) }),
      let fragment = url.percentEncodedFragment,
      let match = fragment.wholeMatch(of: /k=([0-9a-f]{8})\.([0-9a-f]{32})/)
    else { throw .notALink }
    let near = ipv4(host).map(isNear) ?? (host == "localhost" || (scheme == "https" && host.hasSuffix(".ts.net")))
    guard near else { throw .notNear }
    let port = url.port.flatMap { $0 == (scheme == "https" ? 443 : 80) ? nil : ":\($0)" } ?? ""
    return Pairing(id: String(match.1), key: String(match.2), base: "\(scheme)://\(host)\(port)")
  }

  /// The four numbers of an IPv4 address, or nil for anything else.
  ///
  /// A number with a leading zero is not a number here: the system and the server can read `010` as 8, so the address could be one on the internet.
  /// A link of TokTok never has one.
  static func ipv4(_ host: String) -> [UInt8]? {
    let parts = host.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 4 else { return nil }
    let numbers = parts.compactMap { part in
      part.count <= 3 && part.allSatisfy(\.isASCII) && part.allSatisfy(\.isNumber) && (part == "0" || part.first != "0") ? UInt8(part) : nil
    }
    return numbers.count == 4 ? numbers : nil
  }

  /// Your own network (10/8, 172.16/12, 192.168/16), Tailscale (100.64/10) and this computer (127/8).
  static func isNear(_ ip: [UInt8]) -> Bool {
    switch (ip[0], ip[1]) {
    case (10, _), (127, _), (192, 168): true
    case (172, 16...31): true
    case (100, 64...127): true
    default: false
    }
  }
}
