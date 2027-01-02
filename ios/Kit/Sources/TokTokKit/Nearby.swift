import Foundation
import Network

/// Finds your computer again in the same Wi-Fi, after the router gave it a new number.
///
/// In the Wi-Fi, TokTok announces `_toktok._tcp` with the address and the port where it listens, and the first 16 characters of the
/// fingerprint of its certificate (`announce` in src/phone.js). Anybody in the Wi-Fi can make such an announcement, also with the same
/// fingerprint, so a found address is only a guess: the app uses it only after the computer there showed the certificate of the link and
/// the proof of the key.
public enum Nearby {
  /// The type of the announcement. The Info.plist of the app has it in `NSBonjourServices`.
  public static let type = "_toktok._tcp"

  /// The announcement has the start of the fingerprint of the pairing.
  public static func isOf(_ p: Pairing, txt: [String: String]) -> Bool {
    guard let tls = p.tls else { return false }
    return txt["tls"]?.lowercased() == String(tls.prefix(16))
  }

  /// The pairing at an announced address, or nil: the announcement is of another computer, or the address is not near.
  public static func pairing(_ p: Pairing, txt: [String: String], host: String, port: UInt16) -> Pairing? {
    guard isOf(p, txt: txt), let tls = p.tls else { return nil }
    return try? Pairing.parse("http://\(host):\(port)/#k=\(p.id).\(p.key)&tls=\(tls)")
  }

  /// The pairing at each announced address of the computer of `p` that takes a connection, one time each, for `time`. The stream ends
  /// then, or when you stop to read it. A pairing without a fingerprint gives nothing: nothing shows which announcement is of your computer.
  public static func candidates(_ p: Pairing, within time: Duration = .seconds(5)) -> AsyncStream<Pairing> {
    AsyncStream { out in
      guard p.tls != nil else { return out.finish() }
      let search = Search(p, out)
      out.onTermination = { _ in search.stop() }
      search.start(seconds: Double(time.components.seconds) + Double(time.components.attoseconds) / 1e18)
    }
  }
}

/// One search. Its state changes only on its own queue.
private final class Search: @unchecked Sendable {
  let pairing: Pairing
  let out: AsyncStream<Pairing>.Continuation
  let queue = DispatchQueue(label: "toktok.nearby")
  var browser: NWBrowser?
  var tries: [NWEndpoint: NWConnection] = [:]
  var given: Set<String> = []
  var over = false

  init(_ p: Pairing, _ out: AsyncStream<Pairing>.Continuation) {
    pairing = p
    self.out = out
  }

  func start(seconds: Double) {
    queue.async { [self] in
      // The reader stopped before the search started.
      guard !over else { return }
      let b = NWBrowser(for: .bonjourWithTXTRecord(type: Nearby.type, domain: nil), using: .tcp)
      b.browseResultsChangedHandler = { [self] results, _ in results.forEach(look) }
      // Without the permission for the local network, or without a network, the browser fails or waits. The search ends then.
      b.stateUpdateHandler = { [self] state in
        switch state {
        case .failed, .waiting: end()
        default: break
        }
      }
      browser = b
      b.start(queue: queue)
      queue.asyncAfter(deadline: .now() + seconds) { [self] in end() }
    }
  }

  func stop() { queue.async { [self] in end() } }

  /// Opens a connection to an announcement of this computer, to get its IPv4 address and port.
  func look(_ r: NWBrowser.Result) {
    guard !over, tries[r.endpoint] == nil, case .bonjour(let record) = r.metadata else { return }
    let txt = record.dictionary
    guard Nearby.isOf(pairing, txt: txt) else { return }
    let params = NWParameters.tcp
    (params.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options)?.version = .v4
    let c = NWConnection(to: r.endpoint, using: params)
    tries[r.endpoint] = c
    c.stateUpdateHandler = { [self, weak c] state in
      guard let c, !over else { return }
      switch state {
      case .ready:
        if case .hostPort(let host, let port) = c.currentPath?.remoteEndpoint, case .ipv4(let a) = host,
          let found = Nearby.pairing(pairing, txt: txt, host: a.rawValue.map(String.init).joined(separator: "."), port: port.rawValue),
          given.insert(found.base).inserted
        {
          out.yield(found)
        }
        c.cancel()
      // Nothing listens there: an old announcement, or the computer moves right now.
      case .waiting, .failed: c.cancel()
      default: break
      }
    }
    c.start(queue: queue)
  }

  /// Stops all and ends the stream. Runs on the queue.
  func end() {
    guard !over else { return }
    over = true
    browser?.browseResultsChangedHandler = nil
    browser?.stateUpdateHandler = nil
    browser?.cancel()
    browser = nil
    for c in tries.values {
      c.stateUpdateHandler = nil
      c.cancel()
    }
    tries = [:]
    out.finish()
  }
}
