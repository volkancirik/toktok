import Foundation

/// A made-up computer inside the app, for "Try the demo": the agents of `src/demo.js` (see `DemoAgents.swift`), which react to your taps.
///
/// It answers the same requests as TokTok, with the same rules for the menus, but it uses no network, and it reads and types nothing.
/// So the app works the same way with the demo and with your computer.
public actor DemoComputer: Transport {
  /// The pairing of the demo. It goes into no keychain.
  public static let pairing = Pairing(id: "00000000", key: String(repeating: "0", count: 32), base: "http://demo.invalid")

  /// The answer of a demo agent after your message, as in `src/demo.js`.
  static let answer = "This is a demo, so I only play a part. In real use, your message goes into the terminal of the agent."

  /// The order of the groups, as `GROUPS` in `src/config.js`.
  static let groups = ["waiting", "trouble", "done", "working", "idle"]

  /// The words of TokTok (`src/collector.js` and `src/config.js`), so that the demo refuses as the computer does.
  static let menuOpen = "A menu is open. Answer it first, because typed text could pick a choice."
  static let asks = "This agent asks you something, and a heart could count as a yes. Answer it in Chat."
  static let thumbs = "👍 (just a like, not an approval)"
  static let goOn = "Looks good, continue."
  /// The last words of an agent that works when the demo starts, as in `src/demo.js`.
  static let ends = ["demo-4": "All 200 recipes are in the book, and all 24 tests pass."]
  /// The usual saved replies of TokTok, `savedReplies` in `src/config.js`. A test checks that they are the same.
  static let savedReplies = ["Continue", "Run the tests", "Explain it shorter"]

  var agents: [[String: Any]]
  /// Your photos, for each agent and step.
  var pictures: [String: Data] = [:]
  var listeners: [UUID: AsyncThrowingStream<String, any Error>.Continuation] = [:]
  /// How long a demo agent works after your message.
  let pause: Duration
  /// How long the agent that works at the start goes on by itself.
  let end: Duration
  /// Counts each change of group. In a group of done or working agents, the last change comes first, as in `rank` of `src/feed.js`.
  var changes = 0
  var started = false

  public init(pause: Duration = .seconds(3), end: Duration = .seconds(15)) {
    self.pause = pause
    self.end = end
    agents = (try? JSONSerialization.jsonObject(with: Data(Self.agents.utf8))) as? [[String: Any]] ?? []
  }

  /// An agent that works at the start finishes after some time, as in `src/demo.js`. So App Review sees it finish.
  func start() {
    guard !started else { return }
    started = true
    for a in agents where a["group"] as? String == "working" {
      let key = a["key"] as? String ?? ""
      Task {
        try? await Task.sleep(for: end)
        finish(key, Self.ends[key] ?? Self.answer)
      }
    }
  }

  static func reply(_ r: URLRequest, _ status: Int, _ body: Any) -> (Data, HTTPURLResponse) {
    let data = (try? JSONSerialization.data(withJSONObject: body)) ?? Data("{}".utf8)
    return (data, HTTPURLResponse(url: r.url ?? URL(string: pairing.base)!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: nil)!)
  }

  static func refused(_ r: URLRequest, _ words: String, _ code: String) -> (Data, HTTPURLResponse) {
    reply(r, 409, ["error": words, "code": code])
  }

  public func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
    let path = r.url?.path ?? ""
    let body = r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any] ?? [:]
    if path == "/api/v1/hello" {
      // The demo knows its own key, so its proof is right.
      let session = String(repeating: "0", count: 24)
      let now = Link.phoneNow
      let proof = Signer.proof(key: Self.pairing.key, ask: body["ask"] as? String ?? "", session: session, now: now)
      return Self.reply(r, 200, ["session": session, "now": now, "build": "demo", "api": 1, "proof": proof])
    }
    let query = r.url.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
    let key = body["key"] as? String ?? query.first { $0.name == "key" }?.value ?? ""
    switch path {
    case "/api/v1/config": return Self.reply(r, 200, ["name": "Demo", "config": ["savedReplies": Self.savedReplies], "demo": true])
    case "/api/v1/commands":
      let list = [
        ["name": "/usage", "text": "Usage of your account"], ["name": "/model", "text": "Pick the model"],
        ["name": "/compact", "text": "Make the conversation shorter"],
      ]
      return Self.reply(r, 200, ["commands": list])
    case "/api/v1/seen": return Self.reply(r, 200, ["ok": true])
    default: break
    }
    guard let i = agents.firstIndex(where: { $0["key"] as? String == key }) else { return Self.refused(r, "This agent is closed.", "closed") }
    switch path {
    case "/api/v1/answer":
      guard let menu = agents[i]["menu"] as? [String: Any], let options = menu["options"] as? [[String: Any]] else {
        return Self.refused(r, "The menu is gone. Someone answered it already.", "gone")
      }
      guard menu["sig"] as? String == body["sig"] as? String, let index = body["index"] as? Int, options.indices.contains(index) else {
        return Self.refused(r, "The menu changed. Read it again before you answer.", "changed")
      }
      let free = options[index]["free"] as? Bool ?? false
      let words = free ? (body["text"] as? String ?? "") : options[index]["label"] as? String ?? ""
      work(i, words)
    case "/api/v1/image":
      let n = query.first { $0.name == "n" }?.value ?? ""
      guard let data = pictures["\(key) \(n)"], let url = r.url else { return Self.reply(r, 404, ["error": "No image."]) }
      return (data, HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "image/jpeg"])!)
    case "/api/v1/say":
      // The rules of `say` in src/collector.js, and the file name of src/demo.js.
      let photo = (body["photo"] as? String).flatMap { Data(base64Encoded: $0) }
      if body["photo"] != nil, photo.map(Self.isJpeg) != true { return Self.refused(r, "This is not a picture that TokTok can send.", "photo") }
      let file = body["file"] as? [String: Any]
      let name = (file?["name"] as? String).map(Self.fileName) ?? ""
      let bytes = (file?["data"] as? String).flatMap { Data(base64Encoded: $0) }?.count ?? 0
      if file != nil, file?["name"] as? String == nil || bytes == 0 || bytes > Link.Extra.mostFile {
        return Self.refused(r, "TokTok can send a file with up to 10 MB, and not an empty one.", "file")
      }
      if agents[i]["menu"] is [String: Any] { return Self.refused(r, Self.menuOpen, "menu") }
      var text = (body["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
      if text.isEmpty { text = photo != nil ? "Look at this picture." : file != nil ? "Look at this file." : "" }
      if file != nil { text += "\n\nFile: /demo/files/1-00000000/\(name)" }
      if text.isEmpty { return Self.refused(r, "The message is empty.", "empty") }
      work(i, text, photo: photo)
    case "/api/v1/continue":
      if agents[i]["menu"] is [String: Any] { return Self.refused(r, Self.menuOpen, "menu") }
      work(i, Self.goOn)
    case "/api/v1/heart":
      // The usual buttons: a heart types a thumbs up into the agent (heart in src/collector.js). A thumbs up can read as "yes" when the
      // agent asks something, so TokTok refuses it then. A short form of that rule: for the texts of the demo it gives the same result.
      let last = (agents[i]["steps"] as? [[String: Any]] ?? []).last { $0["kind"] as? String != "screen" }
      let asks = ["asks", "question"].contains(agents[i]["state"] as? String ?? "")
      let question = last?["kind"] as? String == "say" && (last?["text"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("?")
      if asks || question { return Self.refused(r, Self.asks, "asks") }
      if agents[i]["menu"] is [String: Any] { return Self.refused(r, Self.menuOpen, "menu") }
      let hearts = (agents[i]["hearts"] as? Int ?? 0) + 1
      agents[i]["hearts"] = hearts
      work(i, Self.thumbs)
      return Self.reply(r, 200, ["ok": true, "hearts": hearts])
    case "/api/v1/pin":
      let pinned = !(agents[i]["pinned"] as? Bool ?? false)
      agents[i]["pinned"] = pinned
      publish()
      return Self.reply(r, 200, ["ok": true, "pinned": pinned])
    case "/api/v1/snooze":
      agents[i]["snoozed"] = !(body["off"] as? Bool ?? false)
      publish()
    case "/api/v1/stop":
      guard agents[i]["group"] as? String == "working" else {
        return Self.refused(r, "This agent does not work now, so there is nothing to stop.", "idle")
      }
      finish(key, "Stopped. Tell me what to do next.")
    default: return Self.reply(r, 404, ["error": "The demo does not have this."])
    }
    return Self.reply(r, 200, ["ok": true])
  }

  /// Your words go to the agent. It works for a moment, then it answers.
  func work(_ i: Int, _ words: String, photo: Data? = nil) {
    // The key comes first: publish() puts the agents in a new order, so i is another agent after it.
    let key = agents[i]["key"] as? String ?? ""
    var steps = agents[i]["steps"] as? [[String: Any]] ?? []
    let n = next(steps)
    var step: [String: Any] = ["n": n, "kind": "user", "text": words]
    if let photo {
      pictures["\(key) \(n)"] = photo
      step["image"] = true
      step["photo"] = true
    }
    steps.append(step)
    agents[i]["steps"] = steps
    agents[i]["menu"] = nil
    agents[i]["replies"] = [[String: Any]]()
    agents[i]["error"] = nil
    for (k, v) in ["group": "working", "state": "working", "why": "Works now"] { agents[i][k] = v }
    changed(i)
    publish()
    Task {
      try? await Task.sleep(for: pause)
      finish(key, Self.answer)
    }
  }

  /// The agent says its last words and is done. An agent that you stopped before does not answer again.
  func finish(_ key: String, _ words: String) {
    guard let i = agents.firstIndex(where: { $0["key"] as? String == key }), agents[i]["group"] as? String == "working" else { return }
    var steps = agents[i]["steps"] as? [[String: Any]] ?? []
    steps.append(["n": next(steps), "kind": "say", "text": words])
    agents[i]["steps"] = steps
    for (k, v) in ["group": "done", "state": "done", "why": "Finished just now"] { agents[i][k] = v }
    changed(i)
    publish()
  }

  /// The name that TokTok gives a file, as `fileOf` in src/photos.js: only letters, numbers and ._- stay.
  static func fileName(_ raw: String) -> String {
    let last = raw.precomposedStringWithCanonicalMapping.split(omittingEmptySubsequences: false) { $0 == "/" || $0 == "\\" }.last.map(String.init) ?? ""
    let all = last.replacing(/[^\p{L}\p{N}._\-]+/, with: "-").replacing(/^[.\-]+/, with: "")
    let end = all.firstMatch(of: /\.[\p{L}\p{N}]{1,10}$/).map { String($0.output) } ?? ""
    let base = String(all.dropLast(end.count).prefix(60))
    return (base.isEmpty ? "file" : base) + end
  }

  /// A JPEG starts with these 3 bytes (`photoOf` in src/photos.js).
  static func isJpeg(_ d: Data) -> Bool { d.count > 100 && d.count < Picture.most && d.prefix(3) == Data([0xFF, 0xD8, 0xFF]) }

  func next(_ steps: [[String: Any]]) -> Int { (steps.compactMap { $0["n"] as? Int }.max() ?? 0) + 1 }

  func changed(_ i: Int) {
    changes += 1
    agents[i]["change"] = changes
  }

  /// The order of need, the number of messages, and an event to each open line.
  func publish() {
    for i in agents.indices {
      let steps = agents[i]["steps"] as? [[String: Any]] ?? []
      agents[i]["chats"] = steps.filter { ["say", "user", "screen"].contains($0["kind"] as? String ?? "") }.count
    }
    let rank = { (a: [String: Any]) in Self.groups.firstIndex(of: a["group"] as? String ?? "") ?? Self.groups.count }
    // Waiting and trouble keep the order of the start. In the other groups, the agent that changed last comes first.
    let last = { (a: [String: Any]) in ["waiting", "trouble"].contains(a["group"] as? String ?? "") ? 0 : -(a["change"] as? Int ?? 0) }
    agents = agents.enumerated().sorted { (rank($0.element), last($0.element), $0.offset) < (rank($1.element), last($1.element), $1.offset) }
      .map(\.element)
    for c in listeners.values { emit(c) }
  }

  func emit(_ c: AsyncThrowingStream<String, any Error>.Continuation) {
    guard let data = try? JSONSerialization.data(withJSONObject: ["agents": agents, "loading": false]) else { return }
    c.yield("data: \(String(decoding: data, as: UTF8.self))")
    c.yield("")
  }

  func drop(_ id: UUID) { listeners[id] = nil }

  /// The live events: the agents now, then after each change. A beat each 20 seconds shows that the line works.
  public func lines(_ r: URLRequest) async throws -> (HTTPURLResponse, AsyncThrowingStream<String, any Error>) {
    start()
    let id = UUID()
    let (stream, c) = AsyncThrowingStream<String, any Error>.makeStream()
    listeners[id] = c
    emit(c)
    let beat = Task {
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(20))
        c.yield(": beat")
      }
    }
    c.onTermination = { _ in
      beat.cancel()
      Task { await self.drop(id) }
    }
    return (Self.reply(r, 200, [String: Any]()).1, stream)
  }
}
