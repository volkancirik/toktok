import Foundation
import Testing

@testable import TokTokKit

/// A made-up computer with the rules of `src/auth.js`: hello with a proof, signed requests, and sessions.
actor FakeComputer: Transport {
  let key: String
  let id: String
  /// The clock of the computer: 3 hours ahead of the phone, so the test sees that the app uses it.
  let ahead: Int64 = 3 * 3_600_000
  var sessions: Set<String> = []
  var hellos = 0
  /// The proof of hello is right.
  var knowsKey = true
  /// A TokTok from before version 1 of the API.
  var old = false
  /// The next signed request finds its session gone, as after a restart of TokTok.
  var forget = false
  /// The answer for a path, instead of 200 and {}.
  var answers: [String: (Int, String)] = [:]
  /// The lines of the live events. stays: the line stays open after them.
  var events: [String] = []
  var stays = false
  var signed: [(path: String, n: Int, body: String, agent: String?, origin: String?)] = []

  init(key: String = "deadbeef" + "deadbeef" + "deadbeef" + "deadbeef", id: String = "0a1b2c3d") {
    self.key = key
    self.id = id
  }

  func set(old: Bool? = nil, knowsKey: Bool? = nil, forget: Bool? = nil, answer: (String, Int, String)? = nil, events: [String]? = nil, stays: Bool? = nil) {
    if let old { self.old = old }
    if let knowsKey { self.knowsKey = knowsKey }
    if let forget { self.forget = forget }
    if let answer { answers[answer.0] = (answer.1, answer.2) }
    if let events { self.events = events }
    if let stays { self.stays = stays }
  }

  var now: Int64 { Link.phoneNow + ahead }

  static func reply(_ r: URLRequest, _ status: Int, _ body: String) -> (Data, HTTPURLResponse) {
    (Data(body.utf8), HTTPURLResponse(url: r.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!)
  }

  struct Ask: Decodable { let id: String, ask: String }

  /// The answer of the computer, or nil for a signed request that it takes.
  func check(_ r: URLRequest) -> (Int, String)? {
    let c = URLComponents(url: r.url!, resolvingAgainstBaseURL: false)!
    let path = c.percentEncodedPath + (c.percentEncodedQuery.map { "?\($0)" } ?? "")
    let body = r.httpBody.map { String(decoding: $0, as: UTF8.self) } ?? ""
    let parts = (r.value(forHTTPHeaderField: "x-toktok") ?? "").split(separator: ":").map(String.init)
    guard parts.count == 4, parts[0] == id, let n = Int(parts[2]),
      parts[3] == Signer.sign(key: key, session: parts[1], n: n, method: r.httpMethod ?? "", path: path, body: body)
    else { return (403, #"{"error":"This key does not work any more.","code":"key"}"#) }
    if forget {
      forget = false
      sessions.removeAll()
    }
    guard sessions.contains(parts[1]) else { return (401, #"{"error":"Say hello again.","code":"session"}"#) }
    signed.append((path, n, body, r.value(forHTTPHeaderField: "User-Agent"), r.value(forHTTPHeaderField: "Origin")))
    return answers[c.percentEncodedPath]
  }

  func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
    if old { return Self.reply(r, 404, #"{"error":"Not found."}"#) }
    if r.url?.path == "/api/v1/hello" {
      hellos += 1
      let a = try JSONDecoder().decode(Ask.self, from: r.httpBody ?? Data())
      let session = String(repeating: String(format: "%02x", hellos), count: 12)
      sessions.insert(session)
      let now = now
      let proof = knowsKey && a.id == id ? Signer.proof(key: key, ask: a.ask, session: session, now: now) : "00"
      return Self.reply(r, 200, #"{"session":"\#(session)","now":\#(now),"build":"test","api":1,"proof":"\#(proof)"}"#)
    }
    let (status, body) = check(r) ?? (200, "{}")
    return Self.reply(r, status, body)
  }

  func lines(_ r: URLRequest) async throws -> (HTTPURLResponse, AsyncThrowingStream<String, any Error>) {
    let (status, body) = check(r) ?? (200, "")
    let list = status == 200 ? events : [body]
    let open = stays && status == 200
    let stream = AsyncThrowingStream<String, any Error> { c in
      for line in list { c.yield(line) }
      if !open { c.finish() }
    }
    return (Self.reply(r, status, "").1, stream)
  }
}

/// A computer that cannot be reached.
struct Away: Transport {
  func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) { throw URLError(.cannotConnectToHost) }
  func lines(_ r: URLRequest) async throws -> (HTTPURLResponse, AsyncThrowingStream<String, any Error>) { throw URLError(.cannotConnectToHost) }
}

struct LinkTests {
  static let pairing = Pairing(id: "0a1b2c3d", key: "deadbeef" + "deadbeef" + "deadbeef" + "deadbeef", base: "http://127.0.0.1:4747")
  static let agent = Link.userAgent(version: "0.1.0", device: "iPhone", system: "18.2")

  @Test func theAppSaysHelloAndSignsEachRequest() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    try await link.call("GET", "/api/v1/config")
    try await link.call("POST", "/api/v1/seen", body: Data(#"{"key":"demo-1"}"#.utf8))
    let signed = await mac.signed
    #expect(await mac.hellos == 1)
    #expect(signed.map(\.path) == ["/api/v1/config", "/api/v1/seen"])
    #expect(signed.map(\.n) == [1, 2])
    #expect(signed[1].body == #"{"key":"demo-1"}"#)
    #expect(signed.allSatisfy { $0.agent == "TokTok/0.1.0 (iPhone; iOS 18.2)" && $0.origin == nil })
  }

  @Test func aComputerWithoutTheProofGetsNoRequest() async {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(knowsKey: false)
    await #expect(throws: Link.Problem.stranger) { try await link.call("GET", "/api/v1/config") }
    #expect(await mac.signed.isEmpty)
    // Another key gives another proof.
    let other = Link(
      Pairing(id: Self.pairing.id, key: "c0ffee00" + "c0ffee00" + "c0ffee00" + "c0ffee00", base: Self.pairing.base), transport: FakeComputer(),
      userAgent: Self.agent)
    await #expect(throws: Link.Problem.stranger) { try await other.call("GET", "/api/v1/config") }
  }

  @Test func aTokTokWithoutVersion1IsTooOld() async {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(old: true)
    await #expect(throws: Link.Problem.tooOld) { try await link.call("GET", "/api/v1/config") }
  }

  @Test func anOldSessionGetsOneMoreHello() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    try await link.call("GET", "/api/v1/config")
    await mac.set(forget: true)
    try await link.call("GET", "/api/v1/config")
    #expect(await mac.hellos == 2)
    #expect(await mac.signed.count == 2)
  }

  @Test func eachRefusalHasItsOwnProblem() async {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(answer: ("/api/v1/answer", 401, #"{"error":"This request came too late, so TokTok did nothing.","code":"late"}"#))
    await #expect(throws: Link.Problem.late) { try await link.answer("demo-1", sig: "d1", index: 0) }
    await mac.set(answer: ("/api/v1/answer", 409, #"{"error":"The menu changed. Read it again before you answer.","code":"changed"}"#))
    await #expect(throws: Link.Problem.refused("The menu changed. Read it again before you answer.")) { try await link.answer("demo-1", sig: "d1", index: 0) }
    await mac.set(answer: ("/api/v1/answer", 500, "not json"))
    await #expect(throws: Link.Problem.refused("TokTok answered with the code 500.")) { try await link.answer("demo-1", sig: "d1", index: 0) }
    // One late answer is not sent again.
    #expect(await mac.signed.count == 3)
    let away = Link(Self.pairing, transport: Away(), userAgent: Self.agent)
    await #expect(throws: Link.Problem.unreachable) { try await away.call("GET", "/api/v1/config") }
  }

  @Test func aRemovedPhoneMustPairAgain() async {
    let link = Link(Pairing(id: "ffffffff", key: Self.pairing.key, base: Self.pairing.base), transport: FakeComputer(), userAgent: Self.agent)
    await #expect(throws: Link.Problem.stranger) { try await link.call("GET", "/api/v1/config") }
    let mac = FakeComputer()
    let revoked = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(answer: ("/api/v1/config", 403, #"{"error":"This key does not work any more.","code":"key"}"#))
    await #expect(throws: Link.Problem.revoked) { try await revoked.call("GET", "/api/v1/config") }
  }

  @Test func anAnswerHasALastMomentOnTheClockOfTheComputer() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    let before = Link.phoneNow
    try await link.answer("demo-2", sig: "d2", index: 0)
    try await link.say("demo-6", "Search while you type")
    try await link.answer("demo-2", sig: "d2", index: 3, text: "Dots for each hour")
    let signed = await mac.signed
    #expect(signed.map { $0.path.split(separator: "?")[0] } == ["/api/v1/answer", "/api/v1/say", "/api/v1/answer"])
    #expect(signed[0].body == #"{"index":0,"key":"demo-2","sig":"d2"}"#)
    #expect(signed[1].body == #"{"key":"demo-6","text":"Search while you type"}"#)
    #expect(signed[2].body == #"{"index":3,"key":"demo-2","sig":"d2","text":"Dots for each hour"}"#)
    for s in signed {
      let until = try #require(Int64(s.path.split(separator: "=").last ?? ""))
      let want = before + mac.ahead + Link.typingTime
      #expect(abs(until - want) < 2000, "\(s.path)")
    }
  }

  @Test func aPhotoOrAFileGoesWithTheMessageAndGetsMoreTime() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    let before = Link.phoneNow
    let photo = Data(repeating: 0xAB, count: 300_000)
    try await link.say("demo-6", "", with: .photo(photo))
    try await link.say("demo-6", "Read it", with: .file(name: "notes.txt", data: Data("hi".utf8)))
    _ = try await link.image("claude:a b", n: 7)
    let signed = await mac.signed
    #expect(signed[0].body == #"{"key":"demo-6","photo":"\#(photo.base64EncodedString())","text":""}"#)
    #expect(signed[1].body == #"{"file":{"data":"aGk=","name":"notes.txt"},"key":"demo-6","text":"Read it"}"#)
    // A photo or a file can take 3 minutes, also a small one: TokTok saves it first. So TokTok can type it until then.
    let until = signed.prefix(2).map { Int64($0.path.split(separator: "=").last ?? "") ?? 0 }
    #expect(abs(until[0] - (before + mac.ahead + 180_000)) < 2000)
    #expect(abs(until[1] - (before + mac.ahead + 180_000)) < 2000)
    #expect(Link.wait(Data(count: 300_000)) == 180 && Link.wait(nil) == 30 && Link.wait(Data(count: 10), long: true) == 180)
    // A file of 10 MB is a body of 13.3 MB, which takes 266 s at 50 KB each second.
    #expect(Link.wait(Data(count: 13_300_000), long: true) == 266)
    // The key goes into the address with only safe signs, and the signature covers that address.
    #expect(signed[2].path == "/api/v1/image?key=claude%3Aa%20b&n=7")
  }

  @Test func aScreenOfThePageHasTheKeyAfterTheHash() {
    let key = String(repeating: "ab", count: 16)
    let tls = String(repeating: "cd", count: 32)
    let wifi = Pairing(id: "0a1b2c3d", key: key, base: "http://192.168.1.20:4747", tls: tls)
    // With a fingerprint, the page comes with TLS, as the requests do.
    #expect(wifi.page(.files, agent: "claude:a b")?.absoluteString == "https://192.168.1.20:4747/#k=0a1b2c3d.\(key)&a=claude%3Aa%20b&open=files")
    let far = Pairing(id: "0a1b2c3d", key: key, base: "https://mac.example.ts.net")
    #expect(far.page(.limits)?.absoluteString == "https://mac.example.ts.net/#k=0a1b2c3d.\(key)&open=limits")
    #expect(Pairing.Screen.files.ofAgent && Pairing.Screen.terminal.ofAgent && !Pairing.Screen.me.ofAgent && !Pairing.Screen.inbox.ofAgent)
    // The page shows the key to its script, so it comes only with encryption.
    let safe = ["https://mac.example.ts.net", "http://100.101.102.103:4747", "http://mac.example.ts.net:4747"].map {
      Pairing(id: "0a1b2c3d", key: key, base: $0).safePage
    }
    #expect(safe == [true, true, true] && wifi.safePage)
    let plain = ["http://192.168.1.20:4747", "http://100.200.1.2:4747", "http://mac.local:4747", "http://100.64"].map {
      Pairing(id: "0a1b2c3d", key: key, base: $0).safePage
    }
    #expect(plain == [false, false, false, false])
  }

  @Test func theEventsGiveTheFeedAfterEachEvent() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(events: [
      ": beat", "", "data: {\"agents\":[\(FeedTests.shop)]}", "", "data: {\"agents\":[{\"key\":\"demo-1\",\"same\":true},\(FeedTests.weather)]}", "",
    ])
    var got: [[String]] = []
    do { for try await feed in link.events() { got.append(feed.agents.map(\.key)) } } catch let p as Link.Problem {
      // The line of the fake ends after its events.
      #expect(p == .unreachable)
    }
    #expect(got == [["demo-1"], ["demo-1", "demo-2"]])
    #expect(await mac.signed.map(\.path) == ["/api/v1/stream?parts=1"])
  }

  @Test func aQuietLineIsDead() async {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    await mac.set(events: ["data: {\"agents\":[]}", ""], stays: true)
    var events = 0
    await #expect(throws: Link.Problem.silent) { for try await _ in link.events(quiet: .milliseconds(300)) { events += 1 } }
    #expect(events == 1)
  }

  @Test func theEventsOfAnOldSessionGetOneMoreHello() async throws {
    let mac = FakeComputer()
    let link = Link(Self.pairing, transport: mac, userAgent: Self.agent)
    try await link.call("GET", "/api/v1/config")
    await mac.set(forget: true, events: ["data: {\"agents\":[]}", ""])
    var events = 0
    do { for try await _ in link.events() { events += 1 } } catch {}
    #expect(events == 1)
    #expect(await mac.hellos == 2)
  }
}
