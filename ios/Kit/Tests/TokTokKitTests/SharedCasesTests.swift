import Foundation
import Testing

@testable import TokTokKit

/// The server checks the same files in `test/vectors.test.js`. So the app and the server agree on each case.
struct SharedCasesTests {
  struct Signed: Decodable {
    let about: String
    let k: String
    let id: String
    let session: String
    let n: Int
    let method: String
    let path: String
    let body: String
    let sig: String
    let header: String
  }

  struct Link: Decodable {
    let about: String
    let link: String
    let ok: Bool
    let id: String?
    let k: String?
    let base: String?
    let why: String?
    let tls: String?
    let address: String?
  }

  struct Proof: Decodable {
    let about: String
    let k: String
    let ask: String
    let session: String
    let now: Int64
    let proof: String
  }

  struct File<Case: Decodable>: Decodable { let cases: [Case] }

  /// `test/vectors` in the repo, found from the place of this file.
  static func cases<Case: Decodable>(_ name: String) throws -> [Case] {
    var root = URL(fileURLWithPath: #filePath)
    for _ in 0..<5 { root.deleteLastPathComponent() }
    let data = try Data(contentsOf: root.appending(path: "test/vectors/\(name).json"))
    return try JSONDecoder().decode(File<Case>.self, from: data).cases
  }

  @Test func eachSignatureIsTheOneOfTheServer() throws {
    let all: [Signed] = try Self.cases("sign")
    #expect(!all.isEmpty)
    for c in all {
      #expect(Signer.sign(key: c.k, session: c.session, n: c.n, method: c.method, path: c.path, body: c.body) == c.sig, "\(c.about)")
      #expect(Signer.header(id: c.id, key: c.k, session: c.session, n: c.n, method: c.method, path: c.path, body: c.body) == c.header, "\(c.about)")
    }
  }

  @Test func eachProofIsTheOneOfTheServer() throws {
    let all: [Proof] = try Self.cases("proof")
    #expect(all.count >= 2)
    for c in all {
      #expect(Signer.proof(key: c.k, ask: c.ask, session: c.session, now: c.now) == c.proof, "\(c.about)")
    }
  }

  @Test func eachLinkIsReadAsTheServerReadsIt() throws {
    let all: [Link] = try Self.cases("link")
    #expect(all.contains { $0.ok } && all.contains { $0.why == "near" } && all.contains { $0.why == "link" })
    for c in all {
      do throws(Pairing.Refusal) {
        let p = try Pairing.parse(c.link)
        #expect(c.ok, "\(c.about): the server refuses this link")
        #expect(p == Pairing(id: c.id ?? "", key: c.k ?? "", base: c.base ?? "", tls: c.tls), "\(c.about)")
        #expect(p.address == (c.address ?? c.base), "\(c.about)")
        // The keychain keeps the link in this form, and gives back the same pairing.
        #expect((try? Pairing.parse(p.link)) == p, "\(c.about)")
      } catch {
        #expect(!c.ok, "\(c.about): the server takes this link")
        #expect((error == .notNear ? "near" : "link") == c.why, "\(c.about)")
      }
    }
  }

  @Test func aNameIsNotAnAddress() {
    #expect(Pairing.ipv4("192.168.1.20") == [192, 168, 1, 20])
    #expect(Pairing.ipv4("10.0.0.0") == [10, 0, 0, 0])
    for host in ["192.168.1", "192.168.1.256", "1.2.3.4.5", "a.b.c.d", "192.168.1.", "１.2.3.4", "010.0.0.1", "192.168.01.20", "0x0a.0.0.1"] {
      #expect(Pairing.ipv4(host) == nil, "\(host)")
    }
  }
}
