import SwiftUI
import TokTokKit

/// A picture that you draw on. Identifiable, for the sheet.
struct Drawing: Identifiable {
  let id = UUID()
  let image: CGImage
}

/// Draw on a picture with your finger, to show the agent what you mean, as on the web page (`public/draw.js`). Done gives the new JPEG.
struct DrawView: View {
  let image: CGImage
  let done: (Data) -> Void
  @Environment(\.dismiss) private var dismiss
  @State private var sketch: Sketch
  @State private var pen = 0
  /// Where the touch of the last line began. iOS can stop a touch without an end, so a new start point makes a new line.
  @State private var start: CGPoint?
  /// The phone makes the new picture.
  @State private var making = false

  init(image: CGImage, done: @escaping (Data) -> Void) {
    self.image = image
    self.done = done
    _sketch = State(initialValue: Sketch(width: image.width, height: image.height))
  }

  var body: some View {
    NavigationStack {
      GeometryReader { g in
        let k = min(g.size.width / Double(image.width), g.size.height / Double(image.height))
        let shown = CGSize(width: Double(image.width) * k, height: Double(image.height) * k)
        ZStack {
          Image(decorative: image, scale: 1).resizable().interpolation(.high)
          Canvas { c, _ in Self.paint(sketch, in: &c, scale: k) }
        }
        .frame(width: shown.width, height: shown.height)
        .contentShape(.rect)
        .gesture(
          DragGesture(minimumDistance: 0)
            .onChanged { v in
              let x = v.location.x / k
              let y = v.location.y / k
              if start == v.startLocation {
                sketch.add(x: x, y: y)
              } else {
                start = v.startLocation
                sketch.begin(x: x, y: y, pen: pen)
              }
            }
            .onEnded { _ in start = nil }
        )
        .position(x: g.size.width / 2, y: g.size.height / 2)
        .accessibilityLabel("Your picture. Draw on it")
        .accessibilityIdentifier("draw picture")
      }
      .padding(.horizontal, 8)
      .background(.black)
      .navigationTitle("Draw on the picture")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.accessibilityIdentifier("draw cancel") }
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") {
            // A picture without a line stays as it was.
            guard !sketch.lines.isEmpty else { return dismiss() }
            making = true
            let sketch = sketch
            let image = image
            Task {
              let jpeg = await Task.detached(priority: .userInitiated) { sketch.render(image).flatMap { Picture.jpeg($0) } }.value
              if let jpeg { done(jpeg) }
              dismiss()
            }
          }
          .disabled(making)
          .accessibilityIdentifier("draw done")
        }
        ToolbarItemGroup(placement: .bottomBar) { pens }
      }
    }
  }

  var pens: some View {
    HStack(spacing: 14) {
      ForEach(Sketch.pens.indices, id: \.self) { i in
        let p = Sketch.pens[i]
        Button {
          pen = i
        } label: {
          Circle().fill(Color(red: p.red, green: p.green, blue: p.blue))
            .frame(width: 28, height: 28)
            .overlay(Circle().stroke(Color.primary, lineWidth: pen == i ? 3 : 0.5))
            .frame(width: 44, height: 44)
        }
        .accessibilityLabel(p.name)
        .accessibilityAddTraits(pen == i ? .isSelected : [])
      }
      Spacer()
      Button {
        sketch.takeBack()
      } label: {
        Image(systemName: "arrow.uturn.backward")
      }
      .disabled(sketch.lines.isEmpty)
      .accessibilityLabel("Take back the last line")
      .accessibilityIdentifier("draw back")
    }
  }

  /// The lines on the screen, in the same place and width as in the picture that goes out.
  static func paint(_ s: Sketch, in c: inout GraphicsContext, scale k: Double) {
    let width = s.thick * k
    for l in s.lines where !l.x.isEmpty {
      let p = Sketch.pens[l.pen]
      let color = Color(red: p.red, green: p.green, blue: p.blue)
      if l.x.count == 1 {
        let r = CGRect(x: l.x[0] * k - width / 2, y: l.y[0] * k - width / 2, width: width, height: width)
        c.fill(Path(ellipseIn: r), with: .color(color))
        continue
      }
      var path = Path()
      path.move(to: CGPoint(x: l.x[0] * k, y: l.y[0] * k))
      for i in 1..<l.x.count { path.addLine(to: CGPoint(x: l.x[i] * k, y: l.y[i] * k)) }
      c.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
    }
  }
}

/// The camera of the phone, for a photo in the chat. It gives the photo, or nil when you cancel.
struct CameraView: UIViewControllerRepresentable {
  let done: (UIImage?) -> Void

  func makeUIViewController(context: Context) -> UIImagePickerController {
    let c = UIImagePickerController()
    c.sourceType = .camera
    c.delegate = context.coordinator
    return c
  }

  func updateUIViewController(_ c: UIImagePickerController, context: Context) {}

  func makeCoordinator() -> Coordinator { Coordinator(done) }

  final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    let done: (UIImage?) -> Void
    init(_ done: @escaping (UIImage?) -> Void) { self.done = done }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
      done(info[.originalImage] as? UIImage)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { done(nil) }
  }
}
