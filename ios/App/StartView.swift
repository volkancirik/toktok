import SwiftUI
import TokTokKit

/// The first screen. For now it checks the link of `toktok phone`. The QR code, the keychain and the feed come in the next step.
struct StartView: View {
  @State private var link = ""
  @State private var result: String?

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("http://…/#k=…", text: $link)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.URL)
            .accessibilityIdentifier("link")
          Button("Check the link") { result = Self.check(link) }
            .accessibilityIdentifier("check")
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

  /// What the app says about a link. The words are close to the ones of the computer.
  static func check(_ text: String) -> String {
    do throws(Pairing.Refusal) {
      return "Good: \(try Pairing.parse(text).base)"
    } catch .notNear {
      return "This address is not in your own network and not in Tailscale."
    } catch {
      return "This is not a link of TokTok. On your computer, run toktok phone."
    }
  }
}
