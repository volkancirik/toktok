import CryptoKit
import Foundation
import Security
import Synchronization

/// The way to the computer. The app uses `WebTransport`, and the tests use their own.
public protocol Transport: Sendable {
  /// Sends a request and gives the whole answer.
  func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
  /// Sends a request and gives the lines of the answer as they come, also the empty ones.
  func lines(_ request: URLRequest) async throws -> (HTTPURLResponse, AsyncThrowingStream<String, any Error>)
}

/// Talks to TokTok on the computer with the rules of `docs/ios.md`: hello, signed requests and the live events.
public actor Link {
  public nonisolated let pairing: Pairing
  let transport: any Transport
  let userAgent: String
  var session: String?
  var n = 0
  /// The clock of the computer minus the clock of the phone, in milliseconds.
  var ahead: Int64 = 0

  /// Why a request did not work. `words` says it to the user.
  public enum Problem: Error, Equatable, Sendable {
    /// The phone cannot reach the computer: no network, another network, or TokTok does not run.
    case unreachable
    /// Something answers at the address, but it does not know the key. It is not your computer, or the key changed.
    case stranger
    /// The computer does not take this key any more: the phone was removed, or "New key" was used.
    case revoked
    /// The request came too late, so TokTok did nothing. The app does not send it again by itself.
    case late
    /// TokTok on the computer is too old for this app.
    case tooOld
    /// No event came for 45 seconds, so the line is dead.
    case silent
    /// TokTok did not do it, and says why.
    case refused(String)
    /// The computer at the address shows another certificate than the one in the link.
    case otherCertificate

    public var words: String {
      switch self {
      case .unreachable: "TokTok cannot reach your computer. Is it on, in the same network or in Tailscale, and does TokTok run?"
      case .stranger: "The computer at this address does not know your key. Pair the phone again."
      case .revoked: "Your computer does not take this key any more. Pair the phone again."
      case .late: "This came too late, so TokTok did nothing. Look again, then try once more."
      case .tooOld: "TokTok on your computer is too old for this app. Update it with: npm install -g toktok"
      case .silent: "The line to your computer is quiet. TokTok connects again."
      case .refused(let text): text
      case .otherCertificate:
        "The computer at this address has another certificate than the one in your link, so the app sends nothing to it. Pair the phone again with the code on your computer."
      }
    }
  }

  /// A request that types into a terminal is good for this long. A computer that wakes up later does nothing with it.
  public static let typingTime: Int64 = 30_000

  /// Without a transport, the link uses `WebTransport`, which trusts only the certificate of the pairing when it has one.
  public init(_ pairing: Pairing, transport: (any Transport)? = nil, userAgent: String) {
    self.pairing = pairing
    self.transport = transport ?? WebTransport(pin: pairing.tls)
    self.userAgent = userAgent
  }

  /// The name of the app and the phone for the `User-Agent`. TokTok shows "iPhone" or "iPad" in the list of phones.
  public static func userAgent(version: String, device: String, system: String) -> String {
    "TokTok/\(version) (\(device); iOS \(system))"
  }

  static var phoneNow: Int64 { Int64((Date().timeIntervalSince1970 * 1000).rounded()) }

  struct Hello: Decodable {
    let session: String
    let now: Int64
    let api: Int?
    let proof: String?
  }

  /// Starts a session. The app asks a question, and the computer must give the proof that it knows the key.
  func hello() async throws(Problem) -> String {
    let ask = (0..<16).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    var r = request("POST", "/api/v1/hello")
    r.timeoutInterval = 15
    r.httpBody = Data(#"{"id":"\#(pairing.id)","ask":"\#(ask)"}"#.utf8)
    let (data, http): (Data, HTTPURLResponse)
    do { (data, http) = try await transport.send(r) } catch { throw Self.problem(error) }
    // A TokTok from before version 1 of the API has no /api/v1/.
    if http.statusCode == 404 { throw .tooOld }
    guard http.statusCode == 200, let h = try? JSONDecoder().decode(Hello.self, from: data) else { throw .stranger }
    guard h.session.wholeMatch(of: /[0-9a-f]{24}/) != nil, h.proof == Signer.proof(key: pairing.key, ask: ask, session: h.session, now: h.now) else {
      throw .stranger
    }
    guard (h.api ?? 0) >= 1 else { throw .tooOld }
    ahead = h.now - Self.phoneNow
    session = h.session
    return h.session
  }

  /// A transport says `otherCertificate` itself. Each other error means that the computer is out of reach.
  static func problem(_ error: any Error) -> Problem { (error as? Problem) ?? .unreachable }

  func request(_ method: String, _ path: String) -> URLRequest {
    var r = URLRequest(url: URL(string: pairing.address + path)!)
    r.httpMethod = method
    r.setValue(userAgent, forHTTPHeaderField: "User-Agent")
    if method == "POST" { r.setValue("application/json", forHTTPHeaderField: "Content-Type") }
    r.httpShouldHandleCookies = false
    r.cachePolicy = .reloadIgnoringLocalCacheData
    return r
  }

  /// A signed request. The number goes up for each one, and the signature covers the path with its query and the exact body.
  func signed(_ method: String, _ path: String, body: Data?, until: Int64?, long: Bool = false) async throws(Problem) -> URLRequest {
    let s: String
    if let session { s = session } else { s = try await hello() }
    n += 1
    let full = until.map { path + (path.contains("?") ? "&" : "?") + "until=\($0 + ahead)" } ?? path
    var r = request(method, full)
    r.httpBody = body
    // The live events stay open. Each other request gets an answer soon, or it failed.
    if !path.hasPrefix("/api/v1/stream") { r.timeoutInterval = Self.wait(body, long: long) }
    let text = body.map { String(decoding: $0, as: UTF8.self) } ?? ""
    r.setValue(Signer.header(id: pairing.id, key: pairing.key, session: s, n: n, method: method, path: full, body: text), forHTTPHeaderField: "x-toktok")
    return r
  }

  struct Answer: Decodable {
    let error: String?
    let code: String?
  }

  /// What to do with an answer that is not good: say hello again one time, or stop with a problem.
  func trouble(_ status: Int, _ data: Data, again: Bool) -> Problem? {
    let a = try? JSONDecoder().decode(Answer.self, from: data)
    switch status {
    case 401 where a?.code == "late": return .late
    case 401 where !again:
      session = nil
      return nil
    case 403: return .revoked
    default: return .refused(a?.error ?? "TokTok answered with the code \(status).")
    }
  }

  /// Sends a signed request and gives the answer. typing: the request types into a terminal, so it gets a last moment.
  @discardableResult
  /// long: the body carries a photo or a file, which can take long on the computer and on a slow line.
  public func call(_ method: String, _ path: String, body: Data? = nil, typing: Bool = false, long: Bool = false) async throws(Problem) -> Data {
    // The phone waits that long for a photo, so TokTok can still type it then, but not after the phone gave up.
    let until = typing ? Self.phoneNow + max(Self.typingTime, Int64(Self.wait(body, long: long) * 1000)) : nil
    var again = false
    while true {
      let r = try await signed(method, path, body: body, until: until, long: long)
      let (data, http): (Data, HTTPURLResponse)
      do { (data, http) = try await transport.send(r) } catch { throw Self.problem(error) }
      if (200..<300).contains(http.statusCode) { return data }
      if let p = trouble(http.statusCode, data, again: again) { throw p }
      again = true
    }
  }

  /// The body of a request. The signature covers the exact text, so the keys always come in the same order.
  static func json(_ value: some Encodable) -> Data? {
    let e = JSONEncoder()
    e.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    return try? e.encode(value)
  }

  /// Picks an option of the open menu. sig is the mark of the menu: if the menu changed, TokTok refuses.
  /// text: your own words, for the option "Type something else".
  public func answer(_ agent: String, sig: String, index: Int, text: String? = nil) async throws(Problem) {
    struct Body: Encodable { let key: String, sig: String, index: Int, text: String? }
    try await call("POST", "/api/v1/answer", body: Self.json(Body(key: agent, sig: sig, index: index, text: text)), typing: true)
  }

  /// What goes with a message. TokTok saves it on the computer, and the agent gets its path.
  public enum Extra: Equatable, Sendable {
    /// A JPEG of `Picture.jpeg`.
    case photo(Data)
    /// Any other file, with up to 10 MB (`fileOf` in `src/photos.js`).
    case file(name: String, data: Data)

    public static let mostFile = 10_000_000
  }

  /// Types a message to the agent, for example a short reply. With a photo or a file, the text can be empty.
  public func say(_ agent: String, _ text: String, with extra: Extra? = nil) async throws(Problem) {
    struct File: Encodable { let name: String, data: String }
    struct Body: Encodable { let key: String, text: String, photo: String?, file: File? }
    var body = Body(key: agent, text: text, photo: nil, file: nil)
    switch extra {
    case .photo(let data): body = Body(key: agent, text: text, photo: data.base64EncodedString(), file: nil)
    case .file(let name, let data): body = Body(key: agent, text: text, photo: nil, file: File(name: name, data: data.base64EncodedString()))
    case nil: break
    }
    try await call("POST", "/api/v1/say", body: Self.json(body), typing: true, long: extra != nil)
  }

  /// The picture of a step: a photo that you sent, or a picture of the agent.
  public func image(_ agent: String, n: Int) async throws(Problem) -> Data {
    let data = try await call("GET", "/api/v1/image?key=\(Self.query(agent))&n=\(n)")
    // TokTok gives pictures of up to 12 MB (src/facts.js).
    guard data.count <= 16_000_000 else { throw .refused("This picture is too large for the phone.") }
    return data
  }

  /// How long the phone waits for an answer, in seconds. A photo or a file takes some seconds on the computer, and on a slow line
  /// (50 KB each second) a large body takes more than 3 minutes.
  static func wait(_ body: Data?, long: Bool = false) -> TimeInterval {
    let size = body?.count ?? 0
    return long || size > 200_000 ? max(180, Double(size) / 50_000) : 30
  }

  /// Opens the live events, and says hello again one time if the session is old.
  func openEvents() async throws(Problem) -> AsyncThrowingStream<String, any Error> {
    var again = false
    while true {
      let r = try await signed("GET", "/api/v1/stream?parts=1", body: nil, until: nil)
      let (http, lines): (HTTPURLResponse, AsyncThrowingStream<String, any Error>)
      do { (http, lines) = try await transport.lines(r) } catch { throw Self.problem(error) }
      if http.statusCode == 200 { return lines }
      var text = ""
      do { for try await line in lines where text.count < 2000 { text += line } } catch {}
      if let p = trouble(http.statusCode, Data(text.utf8), again: again) { throw p }
      again = true
    }
  }

  /// The time of the last line, for the 45 seconds without a word.
  final class Heard: Sendable {
    let last = Mutex(ContinuousClock.now)
    func now() { last.withLock { $0 = .now } }
    var quiet: Duration { last.withLock { ContinuousClock.now - $0 } }
  }

  /// The feed after each event. It ends with a problem when the line breaks, or when nothing came for `quiet` (45 seconds).
  public nonisolated func events(quiet: Duration = .seconds(45)) -> AsyncThrowingStream<Feed, any Error> {
    AsyncThrowingStream { c in
      let task = Task {
        do {
          let lines = try await self.openEvents()
          let heard = Heard()
          try await withThrowingTaskGroup(of: Void.self) { g in
            g.addTask {
              var parser = EventLines()
              var feed = Feed()
              for try await line in lines {
                heard.now()
                guard let data = parser.take(line) else { continue }
                try feed.take(data)
                c.yield(feed)
              }
              throw Problem.unreachable
            }
            g.addTask {
              while heard.quiet < quiet { try await Task.sleep(for: min(quiet / 9, .seconds(5))) }
              throw Problem.silent
            }
            try await g.next()
          }
        } catch {
          c.finish(throwing: error)
        }
      }
      c.onTermination = { _ in task.cancel() }
    }
  }
}

/// The transport of the app: URLSession, with no cookies and no cache.
public struct WebTransport: Transport {
  let owner: Owner
  var session: URLSession { owner.session }
  let pin: Pin?

  /// With `pin`, the SHA-256 of a certificate as 64 hex characters, the transport trusts that certificate and no other.
  public init(pin sha256: String? = nil) {
    let c = URLSessionConfiguration.ephemeral
    c.httpCookieAcceptPolicy = .never
    c.urlCache = nil
    c.waitsForConnectivity = false
    c.timeoutIntervalForRequest = 60
    pin = sha256.map(Pin.init)
    owner = Owner(URLSession(configuration: c, delegate: pin, delegateQueue: nil))
  }

  /// A session keeps its delegate until it ends. This ends it when the last copy of the transport goes.
  final class Owner: Sendable {
    let session: URLSession
    init(_ session: URLSession) { self.session = session }
    deinit { session.finishTasksAndInvalidate() }
  }

  /// A refused certificate ends the request as cancelled. Then the words say why.
  func problem(_ error: any Error) -> any Error {
    guard let pin, pin.refused, (error as? URLError)?.code == .cancelled else { return error }
    return Link.Problem.otherCertificate
  }

  public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let (data, response): (Data, URLResponse)
    do { (data, response) = try await session.data(for: request) } catch { throw problem(error) }
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    return (data, http)
  }

  /// The lines of the answer, as they come. URLSession gives no empty lines, but an event ends with one, so this reads the bytes itself.
  public func lines(_ request: URLRequest) async throws -> (HTTPURLResponse, AsyncThrowingStream<String, any Error>) {
    let (bytes, response): (URLSession.AsyncBytes, URLResponse)
    do { (bytes, response) = try await session.bytes(for: request) } catch { throw problem(error) }
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    let stream = AsyncThrowingStream<String, any Error> { c in
      let task = Task {
        var line = Data()
        do {
          for try await b in bytes {
            if b == 0x0A {
              if line.last == 0x0D { line.removeLast() }
              c.yield(String(decoding: line, as: UTF8.self))
              line.removeAll(keepingCapacity: true)
            } else {
              line.append(b)
              if line.count > 32_000_000 { throw URLError(.dataLengthExceedsMaximum) }
            }
          }
          c.finish()
        } catch {
          c.finish(throwing: error)
        }
      }
      c.onTermination = { _ in task.cancel() }
    }
    return (http, stream)
  }
}

/// Trusts one certificate: the one with this SHA-256. It does not ask the system, because nobody else signed the certificate of TokTok.
final class Pin: NSObject, URLSessionDelegate, Sendable {
  let sha256: String
  let last = Mutex(false)

  init(_ sha256: String) { self.sha256 = sha256 }

  /// True when the last certificate was another one.
  var refused: Bool { last.withLock { $0 } }

  static func hex(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

  func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge) async -> (
    URLSession.AuthChallengeDisposition, URLCredential?
  ) {
    let (answer, same) = Certificate.decide(challenge, sha256: sha256)
    if let same { last.withLock { $0 = !same } }
    return answer
  }
}

/// The check of the one certificate that the pairing link names, for the requests and for the web view of the app.
public enum Certificate {
  /// The answer to a question for the certificate. same: nil when the question is of another kind.
  public static func decide(_ challenge: URLAuthenticationChallenge, sha256: String) -> (
    answer: (URLSession.AuthChallengeDisposition, URLCredential?), same: Bool?
  ) {
    let space = challenge.protectionSpace
    guard space.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = space.serverTrust else {
      return ((.performDefaultHandling, nil), nil)
    }
    let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first
    let same = leaf.map { Pin.hex(SecCertificateCopyData($0) as Data) == sha256 } ?? false
    return (same ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil), same)
  }
}
