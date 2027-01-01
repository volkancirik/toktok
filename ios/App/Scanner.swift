import AVFoundation
import SwiftUI

/// The camera view for the QR code of `toktok phone`. It reads only the text of the code, keeps no picture, and closes.
struct ScanSheet: View {
  let found: (String) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var access = Access.asking

  enum Access { case asking, open, refused, noCamera }

  var body: some View {
    NavigationStack {
      Group {
        switch access {
        case .asking:
          ProgressView()
        case .open:
          Camera { text in
            dismiss()
            found(text)
          }
          .ignoresSafeArea(edges: .bottom)
        case .refused:
          ContentUnavailableView(
            "TokTok may not use the camera", systemImage: "camera",
            description: Text("Allow it in Settings > TokTok, or paste the link of toktok phone."))
        case .noCamera:
          ContentUnavailableView(
            "No camera", systemImage: "camera", description: Text("This device has no camera that TokTok can use. Paste the link of toktok phone."))
        }
      }
      .navigationTitle("Scan the QR code")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.accessibilityIdentifier("scan cancel") }
      }
    }
    .task {
      guard AVCaptureDevice.default(for: .video) != nil else {
        access = .noCamera
        return
      }
      access = await AVCaptureDevice.requestAccess(for: .video) ? .open : .refused
    }
  }
}

/// The view of the camera, with the reader of QR codes.
struct Camera: UIViewControllerRepresentable {
  let found: (String) -> Void

  func makeUIViewController(context: Context) -> CameraController { CameraController(found: found) }
  func updateUIViewController(_ controller: CameraController, context: Context) {}
}

final class CameraController: UIViewController, @preconcurrency AVCaptureMetadataOutputObjectsDelegate {
  let found: (String) -> Void
  let session = Session()
  let preview: AVCaptureVideoPreviewLayer
  /// Turns the picture with the phone, so that it stands up also when the phone lies on its side.
  var rotation: AVCaptureDevice.RotationCoordinator?
  /// The first code ends the scan: the camera sends the same code many times each second.
  var done = false

  init(found: @escaping (String) -> Void) {
    self.found = found
    preview = AVCaptureVideoPreviewLayer(session: session.capture)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func viewDidLoad() {
    super.viewDidLoad()
    guard let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera), session.capture.canAddInput(input)
    else { return }
    session.capture.addInput(input)
    rotation = AVCaptureDevice.RotationCoordinator(device: camera, previewLayer: preview)
    let output = AVCaptureMetadataOutput()
    guard session.capture.canAddOutput(output) else { return }
    session.capture.addOutput(output)
    // The main queue, so the code comes to this view on the main thread.
    output.setMetadataObjectsDelegate(self, queue: .main)
    output.metadataObjectTypes = [.qr]
    preview.videoGravity = .resizeAspectFill
    view.layer.addSublayer(preview)
  }

  // Start and stop go with the view on the screen. A sheet that you pull down a little and let go calls viewWillDisappear, then
  // viewWillAppear, so a start in viewDidLoad would leave the camera off.
  override func viewWillAppear(_ animated: Bool) {
    super.viewWillAppear(animated)
    if !done { session.start() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    session.stop()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    preview.frame = view.bounds
    if let angle = rotation?.videoRotationAngleForHorizonLevelPreview, let c = preview.connection, c.isVideoRotationAngleSupported(angle) {
      c.videoRotationAngle = angle
    }
  }

  func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
    guard !done, let text = objects.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first else { return }
    done = true
    session.stop()
    found(text)
  }
}

/// The capture session. Start and stop take time, so they run on a queue of their own, not on the main thread.
final class Session: @unchecked Sendable {
  let capture = AVCaptureSession()
  let queue = DispatchQueue(label: "toktok.camera")

  func start() { queue.async { self.capture.startRunning() } }
  func stop() { queue.async { self.capture.stopRunning() } }
}
