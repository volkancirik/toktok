import SwiftUI
import TokTokKit

/// The first screen: the QR code of `toktok phone`, its link, or the demo.
struct PairView: View {
  @Environment(Computer.self) private var computer
  @State private var link = ""
  @State private var result: String?
  @State private var busy = false
  @State private var scanning = false

  var body: some View {
    NavigationStack {
      Form {
        Section {
          Button("Scan the QR code", systemImage: "qrcode.viewfinder") { scanning = true }
            .disabled(busy)
            .accessibilityIdentifier("scan")
          // The paste button of the system: the app reads the clipboard only when you tap it, so iOS asks nothing.
          // A link that you copy on your Mac is on the iPhone too, with the same Apple account.
          // iOS may call this closure off the main thread. With @Sendable it has no tie to the main thread (in Swift 6 a tie is checked, and a
          // wrong thread stops the app), and the work goes to the main thread.
          PasteButton(payloadType: String.self) { @Sendable texts in
            guard let text = texts.first else { return }
            Task { @MainActor in await connect(text) }
          }
          .disabled(busy)
          .accessibilityIdentifier("paste")
        } header: {
          Text("On your computer, run toktok phone.")
        }
        Section {
          TextField("http://…/#k=…", text: $link)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.URL)
            .accessibilityIdentifier("link")
          Button(busy ? "Connecting…" : "Connect") { Task { await connect(link) } }
            .disabled(busy || link.isEmpty)
            .accessibilityIdentifier("connect")
        } header: {
          Text("Or type its link")
        }
        if let result {
          Section { Text(result).accessibilityIdentifier("result") }
        }
        Section {
          Button("Try the demo", systemImage: "play.circle") { computer.tryDemo() }
            .disabled(busy)
            .accessibilityIdentifier("demo")
        } footer: {
          Text("Made-up agents that react to your taps. Nothing goes to a computer.")
        }
      }
      .navigationTitle("TokTok")
      .sheet(isPresented: $scanning) {
        ScanSheet { text in
          link = text
          Task { await connect(text) }
        }
      }
    }
  }

  func connect(_ text: String) async {
    busy = true
    result = nil
    result = await computer.pair(text)
    busy = false
  }

  /// What the app says about a link that is not good. The words are close to the ones of the computer.
  static func words(_ refusal: Pairing.Refusal) -> String {
    switch refusal {
    case .notNear: "This address is not in your own network and not in Tailscale."
    case .notALink: "This is not a link of TokTok. On your computer, run toktok phone."
    }
  }
}
