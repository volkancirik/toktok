import SwiftUI
import TokTokKit
import WebKit

/// One screen of the TokTok page, which the app opens inside it. Identifiable, for the sheet.
struct Web: Identifiable {
  let id = UUID()
  let screen: Pairing.Screen
  let url: URL
  /// The fingerprint of the certificate of the computer in the Wi-Fi, or nil with Tailscale.
  let pin: String?
}

extension Pairing.Screen {
  /// The name of the screen in the menus and in its title.
  var title: String {
    switch self {
    case .terminal: "Full terminal"
    case .changes: "All changes"
    case .files: "Files"
    case .apps: "Running app"
    case .points: "Go back"
    case .next: "When it finishes"
    case .limits: "Limits"
    case .me: "Settings"
    case .inbox: "Search"
    case .projects: "Projects"
    }
  }

  var icon: String {
    switch self {
    case .terminal: "terminal"
    case .changes: "plus.forwardslash.minus"
    case .files: "folder"
    case .apps: "globe"
    case .points: "arrow.uturn.backward"
    case .next: "clock"
    case .limits: "gauge.with.dots.needle.33percent"
    case .me: "gearshape"
    case .inbox: "magnifyingglass"
    case .projects: "square.grid.2x2"
    }
  }
}

/// A screen of the TokTok page: all changes, the files, the terminal and others, with the same key as the app. When you close the
/// screen on the page, the app closes it too.
struct WebScreen: View {
  let web: Web
  /// A tap on an agent in the page: the app shows its card. False for an agent that the app does not know.
  let show: (String) -> Bool
  @Environment(Computer.self) private var computer
  @Environment(\.dismiss) private var dismiss
  /// True until the page says that the screen is open.
  @State private var loading = true
  @State private var problem: String?
  /// The last message of the page. A screen can close right after it, for example after "Sent": then the app shows it.
  @State private var said: (text: String, at: Date)?

  var body: some View {
    NavigationStack {
      ZStack {
        PageView(web: web) { message in
          switch message {
          case "open": loading = false
          case "closed": close()
          case "gone": problem = "This agent closed."
          case "locked": problem = TokTokKit.Link.Problem.revoked.words
          case let m where m.hasPrefix("note:"): said = (String(m.dropFirst(5)), .now)
          case let m where m.hasPrefix("agent:"): if show(String(m.dropFirst(6))) { dismiss() }
          default: break
          }
        } failed: { words in
          loading = false
          if problem == nil { problem = words }
        }
        .opacity(problem == nil ? 1 : 0)
        if let problem {
          ContentUnavailableView(problem, systemImage: "exclamationmark.triangle").accessibilityIdentifier("web problem")
        } else if loading {
          ProgressView()
        }
      }
      // A page that never opens the screen, for example because its computer sends no feed.
      .task {
        try? await Task.sleep(for: .seconds(30))
        if loading && problem == nil {
          loading = false
          problem = TokTokKit.Link.Problem.unreachable.words
        }
      }
      .navigationTitle(web.screen.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.accessibilityIdentifier("web done") }
      }
    }
  }

  func close() {
    if let said, Date.now.timeIntervalSince(said.at) < 5 { computer.note = said.text }
    dismiss()
  }
}

/// The web view. It keeps no data after it closes, it trusts only the certificate of the pairing link, and it shows only the page of the
/// computer: each other address opens in Safari.
struct PageView: UIViewRepresentable {
  let web: Web
  let heard: (String) -> Void
  let failed: (String) -> Void

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeUIView(context: Context) -> WKWebView {
    let config = WKWebViewConfiguration()
    // The page keeps the key in its storage. This storage goes away with the screen.
    config.websiteDataStore = .nonPersistent()
    config.userContentController.add(context.coordinator, name: "toktok")
    let view = WKWebView(frame: .zero, configuration: config)
    view.navigationDelegate = context.coordinator
    view.uiDelegate = context.coordinator
    view.load(URLRequest(url: web.url))
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) { context.coordinator.parent = self }

  static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
    view.stopLoading()
    view.configuration.userContentController.removeScriptMessageHandler(forName: "toktok")
  }

  /// The scheme, the host and the port, with the usual port when the address has none.
  static func origin(_ scheme: String?, _ host: String?, _ port: Int?) -> String {
    let s = scheme?.lowercased() ?? ""
    let p = port.flatMap { $0 > 0 ? $0 : nil } ?? (s == "https" ? 443 : 80)
    return "\(s)://\(host?.lowercased() ?? ""):\(p)"
  }

  static func origin(_ url: URL) -> String { origin(url.scheme, url.host(), url.port) }

  final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var parent: PageView
    init(_ parent: PageView) { self.parent = parent }

    var home: String { PageView.origin(parent.web.url) }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      // Only the page of the computer speaks to the app.
      let from = message.frameInfo.securityOrigin
      guard message.frameInfo.isMainFrame, PageView.origin(from.protocol, from.host, from.port) == home, let text = message.body as? String
      else { return }
      parent.heard(text)
    }

    func webView(_ webView: WKWebView, respondTo challenge: URLAuthenticationChallenge) async -> (
      URLSession.AuthChallengeDisposition, URLCredential?
    ) {
      guard let pin = parent.web.pin else { return (.performDefaultHandling, nil) }
      // The fingerprint is for the computer of the link only.
      let space = challenge.protectionSpace
      guard PageView.origin("https", space.host, space.port) == home else { return (.cancelAuthenticationChallenge, nil) }
      let (answer, same) = Certificate.decide(challenge, sha256: pin)
      if same == false { parent.failed(TokTokKit.Link.Problem.otherCertificate.words) }
      return answer
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
      guard let to = action.request.url else { return .cancel }
      if ["about", "blob", "data"].contains(to.scheme) || PageView.origin(to) == home { return .allow }
      // A link to another address, for example the running app of an agent, opens in Safari.
      if ["http", "https"].contains(to.scheme), action.navigationType == .linkActivated { await UIApplication.shared.open(to) }
      return .cancel
    }

    func webView(
      _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    )
      -> WKWebView?
    {
      // A link for a new window opens in Safari.
      if let to = action.request.url, ["http", "https"].contains(to.scheme) { UIApplication.shared.open(to) }
      return nil
    }

    /// iOS can end the part of the web view that runs the page, for example when it needs memory. The screen then loads again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: parent.web.url)) }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { fail(error) }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { fail(error) }

    func fail(_ error: any Error) {
      let e = error as NSError
      // A stop of the app, or a link that opened in Safari, is no problem.
      // 102: WebKit stopped the load on its own rule, for example for a link that opened in Safari.
      if (e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled) || (e.domain == "WebKitErrorDomain" && e.code == 102) { return }
      parent.failed(TokTokKit.Link.Problem.unreachable.words)
    }
  }
}
