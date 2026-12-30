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
  private var link: TokTokKit.Link?

  init() {
    Keys.freshInstall()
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
    agents = []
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

  /// Keeps the line to the computer open while the app is on the screen. After a break, it waits 1, 2, 4 … up to 15 seconds.
  func run() async {
    var wait = 1.0
    line = .connecting
    while !Task.isCancelled, let link {
      do {
        for try await feed in link.events() {
          show(feed)
          wait = 1
        }
        // The app left the screen. The next start says "Connecting…" again.
        if Task.isCancelled { return }
        line = .away(TokTokKit.Link.Problem.unreachable.words)
      } catch let problem as TokTokKit.Link.Problem {
        switch problem {
        case .revoked, .stranger, .tooOld:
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
      try? await Task.sleep(for: .seconds(wait))
      wait = min(wait * 2, 15)
    }
  }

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
    guard let link else { return }
    do throws(TokTokKit.Link.Problem) { try await link.say(a.key, r.say) } catch { note = error.words }
  }

  /// Removes the link from this phone. The computer still lists the phone until you remove it there.
  func forget() {
    Keys.forget()
    pairing = nil
    link = nil
    agents = []
    line = .connecting
  }
}
