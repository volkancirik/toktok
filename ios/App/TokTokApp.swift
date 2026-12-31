import SwiftUI

@main
struct TokTokApp: App {
  @State private var computer = Computer()

  var body: some Scene {
    WindowGroup { RootView().environment(computer) }
  }
}

/// The pairing until the app has a link, then the feed. The line to the computer is open only while the app is on the screen.
struct RootView: View {
  @Environment(Computer.self) private var computer
  @Environment(\.scenePhase) private var phase

  var body: some View {
    if computer.pairing == nil {
      PairView()
    } else {
      FeedView().task(id: phase == .active) {
        if phase == .active { await computer.run() }
      }
    }
  }
}
