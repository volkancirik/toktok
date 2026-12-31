import SwiftUI
import TokTokKit

/// The first screen: the link of `toktok phone`. A scan of the QR code comes in a later step.
struct PairView: View {
  @Environment(Computer.self) private var computer
  @State private var link = ""
  @State private var result: String?
  @State private var busy = false

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("http://…/#k=…", text: $link)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.URL)
            .accessibilityIdentifier("link")
          Button(busy ? "Connecting…" : "Connect") { Task { await connect() } }
            .disabled(busy || link.isEmpty)
            .accessibilityIdentifier("connect")
        } header: {
          Text("On your computer, run toktok phone. Then paste its link here.")
        }
        if let result {
          Section { Text(result).accessibilityIdentifier("result") }
        }
      }
      .navigationTitle("TokTok")
    }
  }

  func connect() async {
    busy = true
    result = nil
    result = await computer.pair(link)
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
