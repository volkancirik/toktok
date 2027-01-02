import Observation
import SwiftUI
import TokTokKit

/// Your computer as the app sees it: the link, the agents of the last event, and the state of the line.
@Observable @MainActor
final class Computer {
  enum Line: Equatable {
    case connecting
    case live
    /// The line broke, and the app tries again.
    case away(String)
    /// The key does not work any more, or TokTok is too old. Trying again does not help.
    case stopped(String)
  }

  private(set) var pairing: Pairing?
  private(set) var agents: [Agent] = []
  private(set) var loading = true
  private(set) var line = Line.connecting
  /// A short message after a tap, for example why an answer did not go out.
  var note: String?
  /// The settings of the computer: what the buttons do, and how long a snooze is.
  private(set) var settings = Settings()
  /// The made-up agents of "Try the demo", inside the app. The demo goes into no keychain, so the next start shows the pairing again.
  private(set) var demo = false
  private var link: TokTokKit.Link?
  /// Small copies of the pictures that the chat showed, so that it does not load them again each time. iOS empties it when the memory
  /// is low.
  @ObservationIgnored private let pictures = {
    let c = NSCache<NSString, UIImage>()
    c.totalCostLimit = 48_000_000
    return c
  }()
  /// The pictures that load now: two rows with the same picture share one load.
  @ObservationIgnored private var loads: [String: Task<UIImage?, Never>] = [:]
  /// The app looks for the computer in the Wi-Fi at most one time in 30 seconds.
  @ObservationIgnored private var nextSearch = ContinuousClock.now

  init() {
    Keys.freshInstall()
    #if DEBUG
      Self.testAddress()
    #endif
    if let p = Keys.load() { use(p, TokTokKit.Link(p, userAgent: Self.userAgent)) }
  }

  static var userAgent: String {
    let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
    return TokTokKit.Link.userAgent(
      version: version, device: UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone", system: UIDevice.current.systemVersion)
  }

  private func use(_ p: Pairing, _ l: TokTokKit.Link) {
    pairing = p
    link = l
    demo = false
    settings = Settings()
    // A note of the last computer or of the demo does not go to the next one.
    note = nil
    agents = []
    pictures.removeAllObjects()
    loads = [:]
    loading = true
    line = .connecting
  }

  private func show(_ feed: Feed) {
    agents = feed.agents
    loading = feed.loading
    line = .live
  }

  /// Pairs with a link of `toktok phone`. The app keeps the link only after the computer showed that it knows the key, and sent its agents.
  /// Gives the words of the problem, or nil.
  func pair(_ text: String) async -> String? {
    let p: Pairing
    do throws(Pairing.Refusal) { p = try Pairing.parse(text) } catch { return PairView.words(error) }
    let l = TokTokKit.Link(p, userAgent: Self.userAgent)
    do {
      for try await feed in l.events() {
        use(p, l)
        show(feed)
        if !Keys.save(p) { note = "This phone could not keep the key in its keychain, so you must pair again after the next start." }
        return nil
      }
    } catch let problem as TokTokKit.Link.Problem {
      return problem.words
    } catch {}
    return TokTokKit.Link.Problem.unreachable.words
  }

  /// Starts the demo: made-up agents that react to your taps. Nothing goes to a computer.
  func tryDemo() {
    use(DemoComputer.pairing, TokTokKit.Link(DemoComputer.pairing, transport: DemoComputer(), userAgent: Self.userAgent))
    demo = true
  }

  /// Keeps the line to the computer open while the app is on the screen. After a break, it waits 1, 2, 4 … up to 15 seconds.
  func run() async {
    var wait = 1.0
    line = .connecting
    // The settings come after the first event: the line is open then, and a computer that is away does not hold up the feed.
    var asked = false
    while !Task.isCancelled, let link {
      do {
        for try await feed in link.events() {
          show(feed)
          wait = 1
          if !asked {
            asked = true
            // A slow answer of a computer that you left does not change the settings of the next one.
            Task { if let s = try? await link.settings(), self.link === link { settings = s } }
          }
        }
        // The app left the screen. The next start says "Connecting…" again.
        if Task.isCancelled { return }
        line = .away(TokTokKit.Link.Problem.unreachable.words)
      } catch let problem as TokTokKit.Link.Problem {
        switch problem {
        case .revoked, .stranger, .tooOld, .otherCertificate:
          // After a move, another machine can have the old address of your computer. One search after the problem decides.
          if problem == .stranger || problem == .otherCertificate, canSearch {
            line = .away(problem.words)
            let rest = nextSearch - .now
            if rest > .zero { try? await Task.sleep(for: rest) }
            if await findAgain() {
              wait = 1
              continue
            }
            if Task.isCancelled { return }
          }
          // The old cards are not true any more, and the empty feed shows "Pair again".
          agents = []
          line = .stopped(problem.words)
          return
        default: line = .away(problem.words)
        }
      } catch {
        if Task.isCancelled { return }
        line = .away(TokTokKit.Link.Problem.unreachable.words)
      }
      if await findAgain() {
        wait = 1
        continue
      }
      try? await Task.sleep(for: .seconds(wait))
      wait = min(wait * 2, 15)
    }
  }

  /// The app can look for the computer in the Wi-Fi: not in the demo, and only with a fingerprint and an address that is not of Tailscale.
  private var canSearch: Bool { Self.mayFind && !demo && pairing?.findable == true }

  /// Looks for the computer in this Wi-Fi at a new address, after the router gave it a new number. Gives true when the app moved there.
  ///
  /// TokTok announces itself in the Wi-Fi (`Nearby`). The app moves only after the computer at the new address showed the certificate of
  /// the link and the proof of the key, with a signed request. A false announcement fails there and gets nothing. The app tries at most 3
  /// addresses in one search, so false announcements cannot keep it busy.
  private func findAgain() async -> Bool {
    guard canSearch, let p = pairing, let old = link, ContinuousClock.now >= nextSearch, !Task.isCancelled else { return false }
    nextSearch = .now + .seconds(30)
    let before = line
    line = .away("Your computer does not answer at its address. TokTok looks for it in this Wi-Fi…")
    defer { if link === old, case .away = line { line = before } }
    var tried = 0
    for await found in Nearby.candidates(p) where found.base != p.base {
      guard link === old, !Task.isCancelled else { break }
      let l = TokTokKit.Link(found, userAgent: Self.userAgent)
      if let s = try? await l.settings(), link === old, !Task.isCancelled {
        pairing = found
        link = l
        settings = s
        if !Keys.save(found) { note = "This phone could not keep the new address of your computer, so it looks for it again after the next start." }
        return true
      }
      tried += 1
      if tried == 3 { break }
    }
    // A search that stopped early, for example when the app left the screen, does not count.
    if Task.isCancelled { nextSearch = .now }
    return false
  }

  /// The search for the computer in the Wi-Fi. A test build turns it off with the launch argument `find` set to `no`.
  private static var mayFind: Bool {
    #if DEBUG
      UserDefaults.standard.string(forKey: "find") != "no"
    #else
      true
    #endif
  }

  #if DEBUG
    /// A test build puts the old address of the launch argument `address` in the keychain, as after a move of the computer while the app
    /// was closed.
    private static func testAddress() {
      guard let a = UserDefaults.standard.string(forKey: "address"), let p = Keys.load(), let tls = p.tls,
        let moved = try? Pairing.parse("\(a)/#k=\(p.id).\(p.key)&tls=\(tls)")
      else { return }
      Keys.save(moved)
    }
  #endif

  func answer(_ a: Agent, _ index: Int, words: String? = nil) async -> Bool {
    guard let link, let menu = a.menu else { return false }
    do throws(TokTokKit.Link.Problem) {
      try await link.answer(a.key, sig: menu.sig, index: index, text: words)
      return true
    } catch {
      note = error.words
      return false
    }
  }

  func reply(_ a: Agent, _ r: Agent.Reply) async {
    await act { try await $0.say(a.key, r.say) }
  }

  /// Does the work of a button. A problem goes into the note, and so do the words after the work, if any. Gives true when it worked.
  @discardableResult
  private func act(_ done: String? = nil, _ job: (TokTokKit.Link) async throws -> Void) async -> Bool {
    guard let link else { return false }
    do {
      try await job(link)
      if let done { note = done }
      return true
    } catch let problem as TokTokKit.Link.Problem {
      note = problem.words
    } catch {
      note = TokTokKit.Link.Problem.unreachable.words
    }
    return false
  }

  /// A heart, or a double tap. The settings of the computer say what TokTok types.
  func heart(_ a: Agent, double: Bool = false) async {
    await act { try await $0.heart(a.key, double: double) }
  }

  func goOn(_ a: Agent) async { await act { try await $0.goOn(a.key) } }

  func snooze(_ a: Agent) async { await act(settings.snoozeWords) { try await $0.snooze(a.key) } }

  /// Shows a snoozed card again.
  func wake(_ a: Agent) async { await act("\(a.label) is in the feed again") { try await $0.snooze(a.key, off: true) } }

  func pin(_ a: Agent) async {
    var pinned = false
    let worked = await act { pinned = try await $0.pin(a.key) }
    if worked { note = pinned ? "Pinned" : "Not pinned" }
  }

  func stop(_ a: Agent) async { await act("Stopped. The agent is still open.") { try await $0.stop(a.key) } }

  /// The card was on the screen for a moment. A problem here says nothing: it is not a tap of yours.
  func seen(_ a: Agent) async { try? await link?.seen(a.key) }

  /// Types your message to the agent, with a photo or a file if you give one. Gives true when it went out.
  func say(_ a: Agent, _ text: String, with extra: TokTokKit.Link.Extra? = nil) async -> Bool {
    // A photo can take some time. iOS gives the app that time also when you leave it.
    let task = extra == nil ? UIBackgroundTaskIdentifier.invalid : UIApplication.shared.beginBackgroundTask(withName: "message")
    defer { if task != .invalid { UIApplication.shared.endBackgroundTask(task) } }
    return await act { try await $0.say(a.key, text, with: extra) }
  }

  /// A small copy of the picture of a step, for the chat, or nil when the computer does not give it.
  func picture(_ key: String, _ s: Agent.Step) async -> UIImage? {
    let id = "\(key) \(s.n) \(s.t ?? 0)"
    if let p = pictures.object(forKey: id as NSString) { return p }
    if let load = loads[id] { return await load.value }
    guard let link else { return nil }
    let load = Task { () -> UIImage? in
      guard let data = try? await link.image(key, n: s.n) else { return nil }
      // The picture comes from the computer, so the app reads only the plain kinds.
      let small = await Task.detached(priority: .utility) { Picture.image(data, side: 900, strict: true) }.value
      return small.map { UIImage(cgImage: $0) }
    }
    loads[id] = load
    let image = await load.value
    // A slow answer of a computer that you left does not go into the pictures of the next one.
    guard self.link === link else { return image }
    loads[id] = nil
    if let image { pictures.setObject(image, forKey: id as NSString, cost: Int(image.size.width * image.size.height * 4)) }
    return image
  }

  /// The whole picture of a step, as a new JPEG, to draw on it. Nil when the computer does not give it.
  func pictureToDraw(_ key: String, _ s: Agent.Step) async -> Data? {
    guard let data = try? await link?.image(key, n: s.n) else { return nil }
    return await Task.detached(priority: .userInitiated) { Picture.image(data, strict: true).flatMap { Picture.jpeg($0) } }.value
  }

  /// The `/` commands of the agent, or none when the computer does not answer.
  func commands(_ a: Agent) async -> [Command] { (try? await link?.commands(a.key)) ?? [] }

  /// The app can open the screens of the TokTok page: not in the demo, and only with encryption.
  var hasPage: Bool { !demo && pairing?.safePage == true }

  /// One screen of the TokTok page of this computer, with the key of the app.
  func web(_ screen: Pairing.Screen, _ agent: Agent? = nil) -> Web? {
    guard hasPage, let pairing, let url = pairing.page(screen, agent: agent?.key) else { return nil }
    return Web(screen: screen, url: url, pin: pairing.tls)
  }

  /// Removes the link from this phone. The computer still lists the phone until you remove it there.
  func forget() {
    // The demo has no link in the keychain. A link that is there stays.
    if !demo { Keys.forget() }
    demo = false
    note = nil
    pairing = nil
    link = nil
    agents = []
    pictures.removeAllObjects()
    loads = [:]
    line = .connecting
  }
}
