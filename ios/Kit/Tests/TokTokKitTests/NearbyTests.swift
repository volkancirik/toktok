import Foundation
import Network
import Testing

@testable import TokTokKit

struct NearbyTests {
  static let tls = String(repeating: "ab", count: 32)
  static let old = Pairing(id: "0123abcd", key: String(repeating: "cd", count: 16), base: "http://192.168.1.20:4747", tls: tls)

  @Test func onlyAnAnnouncementWithTheFingerprintOfTheLinkGivesANewAddress() throws {
    let txt = ["v": "1", "tls": String(repeating: "ab", count: 8)]
    let p = try #require(Nearby.pairing(Self.old, txt: txt, host: "192.168.1.31", port: 4747))
    #expect(p.base == "http://192.168.1.31:4747")
    #expect(p.id == Self.old.id && p.key == Self.old.key && p.tls == Self.tls)
    #expect(Nearby.pairing(Self.old, txt: ["tls": String(repeating: "AB", count: 8)], host: "10.0.0.5", port: 80)?.base == "http://10.0.0.5")
    #expect(Nearby.pairing(Self.old, txt: ["tls": String(repeating: "ab", count: 7) + "ac"], host: "192.168.1.31", port: 4747) == nil)
    #expect(Nearby.pairing(Self.old, txt: [:], host: "192.168.1.31", port: 4747) == nil)
    #expect(Nearby.pairing(Self.old, txt: txt, host: "8.8.8.8", port: 4747) == nil, "an address on the internet")
    let plain = Pairing(id: Self.old.id, key: Self.old.key, base: Self.old.base)
    #expect(Nearby.pairing(plain, txt: txt, host: "192.168.1.31", port: 4747) == nil, "a link without a fingerprint")
  }

  @Test func theAppLooksOnlyForAComputerInTheWiFiWithAFingerprint() {
    #expect(Self.old.findable)
    #expect(Pairing(id: Self.old.id, key: Self.old.key, base: "http://127.0.0.1:4747", tls: Self.tls).findable)
    #expect(!Pairing(id: Self.old.id, key: Self.old.key, base: "http://192.168.1.20:4747").findable, "no fingerprint")
    #expect(!Pairing(id: Self.old.id, key: Self.old.key, base: "http://100.101.1.2:4747", tls: Self.tls).findable, "Tailscale")
    #expect(!Pairing(id: Self.old.id, key: Self.old.key, base: "https://mac.example.ts.net", tls: nil).findable)
  }

  /// The real search, with announcements of dns-sd on the loopback interface of this Mac: nothing goes into the Wi-Fi. The fingerprint is
  /// new for each run, so two runs at the same time do not see the announcements of each other.
  @Test(.timeLimit(.minutes(1))) func theSearchGivesEachAnnouncementOfThisComputer() async throws {
    let tls = (0..<32).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    var ports: Set<UInt16> = []
    var listeners: [NWListener] = []
    var announcements: [Int32] = []
    defer {
      for a in announcements { close(a) }
      for l in listeners { l.cancel() }
    }
    // Your computer, and a false one with the same fingerprint. Only the certificate shows which one is yours, later.
    for n in 0..<2 {
      let l = try NWListener(using: Self.loopback)
      l.newConnectionHandler = { $0.cancel() }
      let port = try await Self.ready(l)
      listeners.append(l)
      ports.insert(port)
      announcements.append(try Self.announce(port: port, tls: tls, name: "TokTok kit test \(n)", host: "toktok-kit-\(n).local"))
    }
    let mine = Pairing(id: Self.old.id, key: Self.old.key, base: "http://127.0.0.1:9", tls: tls)
    var found: Set<String> = []
    for await p in Nearby.candidates(mine, within: .seconds(10)) {
      #expect(p.id == mine.id && p.tls == tls)
      found.insert(p.base)
      if found.count == 2 { break }
    }
    #expect(found == Set(ports.map { "http://127.0.0.1:\($0)" }))
    // Another computer, and a link without a fingerprint.
    let other = Pairing(id: Self.old.id, key: Self.old.key, base: "http://127.0.0.1:9", tls: String(repeating: "12", count: 32))
    let start = ContinuousClock.now
    for await p in Nearby.candidates(other, within: .seconds(1)) { Issue.record("found \(p.base)") }
    #expect(ContinuousClock.now - start < .seconds(5))
    for await p in Nearby.candidates(Pairing(id: Self.old.id, key: Self.old.key, base: "http://127.0.0.1:9")) { Issue.record("found \(p.base)") }
  }

  @Test func aSearchEndsWhenYouStopToRead() async {
    let task = Task { () -> Int in
      var n = 0
      for await _ in Nearby.candidates(Self.old, within: .seconds(30)) { n += 1 }
      return n
    }
    task.cancel()
    let start = ContinuousClock.now
    #expect(await task.value == 0)
    #expect(ContinuousClock.now - start < .seconds(5))
  }

  static var loopback: NWParameters {
    let p = NWParameters.tcp
    p.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    return p
  }

  final class Once: @unchecked Sendable { var done = false }

  static func ready(_ l: NWListener) async throws -> UInt16 {
    try await withCheckedThrowingContinuation { (c: CheckedContinuation<UInt16, any Error>) in
      // The state changes only on this queue.
      let queue = DispatchQueue(label: "nearby test")
      let once = Once()
      l.stateUpdateHandler = { state in
        guard !once.done else { return }
        switch state {
        case .ready:
          once.done = true
          c.resume(returning: l.port?.rawValue ?? 0)
        case .failed(let e):
          once.done = true
          c.resume(throwing: e)
        default: break
        }
      }
      l.start(queue: queue)
    }
  }

  /// dns-sd announces until its input closes, as in src/phone.js: the shell then ends its own process group with "kill 0". The shell starts
  /// in a new group, so nothing else is in it, and it gets no other open file of the test. Close the file that this gives to end it.
  static func announce(port: UInt16, tls: String, name: String, host: String) throws -> Int32 {
    var ends: [Int32] = [0, 0]
    guard pipe(&ends) == 0 else { throw POSIXError(.EIO) }
    var attr: posix_spawnattr_t? = nil
    posix_spawnattr_init(&attr)
    defer { posix_spawnattr_destroy(&attr) }
    posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETPGROUP | POSIX_SPAWN_CLOEXEC_DEFAULT))
    posix_spawnattr_setpgroup(&attr, 0)
    var files: posix_spawn_file_actions_t? = nil
    posix_spawn_file_actions_init(&files)
    defer { posix_spawn_file_actions_destroy(&files) }
    posix_spawn_file_actions_adddup2(&files, ends[0], 0)
    posix_spawn_file_actions_addopen(&files, 1, "/dev/null", O_WRONLY, 0)
    posix_spawn_file_actions_addopen(&files, 2, "/dev/null", O_WRONLY, 0)
    let args = [
      "/bin/sh", "-c", #""$@" & read -r _; kill 0"#, "sh", "/usr/bin/dns-sd", "-i", "lo0", "-P", name, Nearby.type, "local", String(port), host,
      "127.0.0.1", "v=1", "tls=\(tls.prefix(16))",
    ]
    var argv: [UnsafeMutablePointer<CChar>?] = args.map { strdup($0) } + [nil]
    defer { for a in argv { free(a) } }
    var pid: pid_t = 0
    let started = posix_spawn(&pid, "/bin/sh", &files, &attr, &argv, environ)
    close(ends[0])
    guard started == 0 else {
      close(ends[1])
      throw POSIXError(POSIXErrorCode(rawValue: started) ?? .EIO)
    }
    return ends[1]
  }
}
