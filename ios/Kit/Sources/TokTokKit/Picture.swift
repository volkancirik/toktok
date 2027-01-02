import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// A picture that goes from the phone to an agent, as the web page makes it (`shrink` in `public/photo.js`): a JPEG on white, with at
/// most 2000 pixels on its longest side. The new file has none of the facts that a camera writes into a picture, such as the place and
/// the time.
public enum Picture {
  /// The longest side, in pixels.
  public static let side = 2000
  /// TokTok takes a picture of less than 4 MB (`photoOf` in `src/photos.js`).
  public static let most = 4_000_000

  /// The picture as a JPEG for TokTok, or nil when the data is no picture.
  public static func jpeg(_ data: Data, side: Int = side) -> Data? {
    image(data, side: side).flatMap { jpeg($0) }
  }

  /// A picture file as a JPEG for TokTok. ImageIO reads only what it needs, so a large file does not go into the memory.
  public static func jpeg(file url: URL, side: Int = side) -> Data? {
    CGImageSourceCreateWithURL(url as CFURL, nil).flatMap { image($0, side: side, strict: false) }.flatMap { jpeg($0) }
  }

  /// The kinds of picture that the app reads from the computer: those of a screenshot and of the web. A file of another kind can come
  /// from an agent or from a repository, so the app does not give it to the other readers of ImageIO.
  static let plain: Set<String> = [UTType.jpeg, .png, .gif, .webP].map(\.identifier).reduce(into: []) { $0.insert($1) }
  /// A picture from the computer with more pixels than this needs too much memory.
  public static let mostPixels = 50_000_000

  /// Reads a picture, turns it as the camera says, and makes it small. A small picture keeps its size.
  /// strict: the data comes from the computer, so only a JPEG, PNG, GIF or WebP of at most `mostPixels` is read.
  public static func image(_ data: Data, side: Int = side, strict: Bool = false) -> CGImage? {
    CGImageSourceCreateWithData(data as CFData, nil).flatMap { image($0, side: side, strict: strict) }
  }

  static func image(_ source: CGImageSource, side: Int, strict: Bool) -> CGImage? {
    guard CGImageSourceGetCount(source) > 0 else { return nil }
    if strict {
      let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
      let w = facts[kCGImagePropertyPixelWidth] as? Int ?? 0
      let h = facts[kCGImagePropertyPixelHeight] as? Int ?? 0
      guard let type = CGImageSourceGetType(source) as String?, plain.contains(type), w > 0, h > 0, w <= mostPixels / h else { return nil }
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: side,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /// A JPEG of the picture. When the file is too large, it tries a lower quality, then a smaller picture.
  public static func jpeg(_ image: CGImage) -> Data? {
    var now = image
    for _ in 0..<4 {
      guard let flat = flat(now) else { return nil }
      for quality in [0.85, 0.7] {
        if let data = encode(flat, quality: quality), data.count < most { return data }
      }
      guard let smaller = flat.scaled(0.75) else { return nil }
      now = smaller
    }
    return nil
  }

  /// The picture on white in sRGB, because a JPEG has no transparent parts. It is a new picture, so no facts of the old file go with it.
  static func flat(_ image: CGImage) -> CGImage? {
    guard let c = CGContext.rgb(image.width, image.height) else { return nil }
    c.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    c.fill(CGRect(x: 0, y: 0, width: image.width, height: image.height))
    c.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    return c.makeImage()
  }

  static func encode(_ image: CGImage, quality: Double) -> Data? {
    let data = NSMutableData()
    guard let d = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(d, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    return CGImageDestinationFinalize(d) ? data as Data : nil
  }
}

/// The lines that you draw on a picture with your finger, to show the agent what you mean, as on the web page (`public/draw.js`).
/// The points are pixels of the picture, from its top left corner.
public struct Sketch: Equatable, Sendable {
  public struct Pen: Equatable, Sendable {
    public let name: String
    public let red: Double
    public let green: Double
    public let blue: Double
  }

  /// The colors of the web page: red, yellow, blue, white and black.
  public static let pens = [
    Pen(name: "Red", red: 1, green: 0.231, blue: 0.188), Pen(name: "Yellow", red: 1, green: 0.769, blue: 0),
    Pen(name: "Blue", red: 0.039, green: 0.518, blue: 1), Pen(name: "White", red: 1, green: 1, blue: 1),
    Pen(name: "Black", red: 0, green: 0, blue: 0),
  ]

  public struct Line: Equatable, Sendable {
    public var pen: Int
    public var x: [Double]
    public var y: [Double]
  }

  public let width: Int
  public let height: Int
  public private(set) var lines: [Line] = []

  public init(width: Int, height: Int) {
    self.width = width
    self.height = height
  }

  /// The width of a line in pixels, so that it shows on a small and on a large picture.
  public var thick: Double { max(4, Double(max(width, height)) / 130) }

  /// A new line, at a point that you touch.
  public mutating func begin(x: Double, y: Double, pen: Int) {
    lines.append(Line(pen: Self.pens.indices.contains(pen) ? pen : 0, x: [], y: []))
    add(x: x, y: y)
  }

  /// The next point of the line. A point outside the picture goes to its edge.
  public mutating func add(x: Double, y: Double) {
    guard !lines.isEmpty, x.isFinite, y.isFinite else { return }
    lines[lines.count - 1].x.append(min(max(x, 0), Double(width)))
    lines[lines.count - 1].y.append(min(max(y, 0), Double(height)))
  }

  /// Takes back the last line.
  public mutating func takeBack() { _ = lines.popLast() }

  /// The picture with the lines on it. A line of one point is a dot.
  public func render(_ image: CGImage) -> CGImage? {
    guard let c = CGContext.rgb(width, height) else { return nil }
    c.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    // The points count from the top, and the context from the bottom.
    c.translateBy(x: 0, y: Double(height))
    c.scaleBy(x: 1, y: -1)
    c.setLineWidth(thick)
    c.setLineCap(.round)
    c.setLineJoin(.round)
    for l in lines where !l.x.isEmpty {
      let p = Self.pens[l.pen]
      let color = CGColor(red: p.red, green: p.green, blue: p.blue, alpha: 1)
      if l.x.count == 1 {
        c.setFillColor(color)
        c.fillEllipse(in: CGRect(x: l.x[0] - thick / 2, y: l.y[0] - thick / 2, width: thick, height: thick))
        continue
      }
      c.setStrokeColor(color)
      c.beginPath()
      c.move(to: CGPoint(x: l.x[0], y: l.y[0]))
      for i in 1..<l.x.count { c.addLine(to: CGPoint(x: l.x[i], y: l.y[i])) }
      c.strokePath()
    }
    return c.makeImage()
  }
}

extension CGContext {
  /// A context of 8 bits for each color, in sRGB.
  static func rgb(_ width: Int, _ height: Int) -> CGContext? {
    guard width > 0, height > 0, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    return CGContext(
      data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
  }
}

extension CGImage {
  func scaled(_ k: Double) -> CGImage? {
    let w = max(1, Int((Double(width) * k).rounded()))
    let h = max(1, Int((Double(height) * k).rounded()))
    guard let c = CGContext.rgb(w, h) else { return nil }
    c.interpolationQuality = .high
    c.draw(self, in: CGRect(x: 0, y: 0, width: w, height: h))
    return c.makeImage()
  }
}
