// swift-tools-version: 6.0
// The code that the app and its extensions share. It has no screens, so `swift test` checks it on a Mac without a simulator.
import PackageDescription

let package = Package(
  name: "TokTokKit",
  platforms: [.iOS(.v18), .macOS(.v15)],
  products: [.library(name: "TokTokKit", targets: ["TokTokKit"])],
  targets: [
    .target(name: "TokTokKit"),
    .testTarget(name: "TokTokKitTests", dependencies: ["TokTokKit"]),
  ]
)
