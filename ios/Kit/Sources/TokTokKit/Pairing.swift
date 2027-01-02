import Foundation

/// The link in the QR code of `toktok phone`, for example `http://192.168.1.20:4747/#k=<id>.<key>&tls=<fingerprint>`.
public struct Pairing: Equatable, Sendable {
  /// The id of the key: 8 hex characters.
  public let id: String
  /// The key: 32 hex characters. It goes into the keychain, and never out of the phone.
  public let key: String
  /// The address of the computer: the scheme, the host and the port, without the default port.
  public let base: String
  /// The SHA-256 of the own certificate of TokTok: 64 hex characters, or nil.
  /// With it, the app uses TLS on the same port and trusts only that certificate, so nobody else in the Wi-Fi can read or change what goes to the computer.
  public let tls: String?

  public init(id: String, key: String, base: String, tls: String? = nil) {
    self.id = id
    self.key = key
    self.base = base
    self.tls = tls
  }

  /// Where the requests go: with a fingerprint, https on the same host and port.
  public var address: String {
    guard tls != nil, let u = URLComponents(string: base), let host = u.host else { return base }
    return "https://\(host):\(u.port ?? 80)"
  }

  /// The link again, as the keychain keeps it.
  public var link: String { "\(base)/#k=\(id).\(key)" + (tls.map { "&tls=\($0)" } ?? "") }

  /// The screens of the TokTok page that the app opens inside it, as `SCREENS` in public/app.js. A test checks that they are the same.
  public enum Screen: String, CaseIterable, Sendable {
    case terminal, changes, files, apps, points, next, limits, me, inbox, projects

    /// The screen shows one agent.
    public var ofAgent: Bool { ![.limits, .me, .inbox, .projects].contains(self) }
  }

  /// The page shows the key to its own script. So the app opens it only with encryption: TLS with the fingerprint of the link, https,
  /// or an address of Tailscale (100.64.0.0/10, or a name of *.ts.net), which encrypts all its traffic. An old link for plain http in the
  /// Wi-Fi gives no page: a person in the same Wi-Fi could change the script.
  public var safePage: Bool {
    guard tls == nil else { return true }
    guard let u = URLComponents(string: base), let host = u.host?.lowercased() else { return false }
    if u.scheme == "https" || host.hasSuffix(".ts.net") { return true }
    let part = host.split(separator: ".", omittingEmptySubsequences: false).map { Int($0) }
    guard part.count == 4, let a = part[0], let b = part[1] else { return false }
    return a == 100 && (64...127).contains(b)
  }

  /// The app can look for the computer in the Wi-Fi when its address changes (`Nearby`): the link has a fingerprint, and a number that is
  /// not of Tailscale. An address of Tailscale does not change.
  public var findable: Bool {
    guard tls != nil, let host = URLComponents(string: base)?.host, let ip = Self.ipv4(host) else { return false }
    return !(ip[0] == 100 && (64...127).contains(ip[1]))
  }

  /// The address of one screen of the page. The key is in the part after #, which the web view does not send.
  public func page(_ screen: Screen, agent: String? = nil) -> URL? {
    URL(string: "\(address)/#k=\(id).\(key)" + (agent.map { "&a=\(Link.query($0))" } ?? "") + "&open=\(screen.rawValue)")
  }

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
      // The system gives the name with %2F, %23, %3F or %3A read as / # ? :, and then the address goes to another host. The server refuses
      // these too. A letter written as %6D is that letter. The : and the brackets of an IPv6 address are good only as they are, not as %XX.
      let written = url.percentEncodedHost,
      host.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || ".-".contains($0) || (!written.contains("%") && ":[]".contains($0))) }),
      let fragment = url.percentEncodedFragment,
      let match = fragment.wholeMatch(of: /k=([0-9a-f]{8})\.([0-9a-f]{32})(?:&tls=([0-9a-f]{64}))?/),
      // With https the certificate of Tailscale is the one to trust, so a fingerprint is only for http.
      match.3 == nil || scheme == "http"
    else { throw .notALink }
    let near = ipv4(host).map(isNear) ?? (host == "localhost" || (scheme == "https" && host.hasSuffix(".ts.net")))
    guard near else { throw .notNear }
    let port = url.port.flatMap { $0 == (scheme == "https" ? 443 : 80) ? nil : ":\($0)" } ?? ""
    return Pairing(id: String(match.1), key: String(match.2), base: "\(scheme)://\(host)\(port)", tls: match.3.map(String.init))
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
