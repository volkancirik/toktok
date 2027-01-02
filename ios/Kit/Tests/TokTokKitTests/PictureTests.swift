import CoreGraphics
import Foundation
import ImageIO
import Testing
import UniformTypeIdentifiers

@testable import TokTokKit

/// A picture of one color, with the facts that a camera writes: the place, the time and how the camera stood.
func cameraFile(_ width: Int, _ height: Int, type: UTType = .jpeg, clear: Bool = false, orientation: Int = 1) -> Data {
  let c = CGContext.rgb(width, height)!
  c.setFillColor(CGColor(red: 0, green: 0.5, blue: 0, alpha: clear ? 0 : 1))
  c.fill(CGRect(x: 0, y: 0, width: width, height: height))
  let data = NSMutableData()
  let d = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil)!
  let facts: [CFString: Any] = [
    kCGImagePropertyOrientation: orientation,
    kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSLatitude: 38.42, kCGImagePropertyGPSLatitudeRef: "N"],
    kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2026:12:31 23:59:00"],
  ]
  CGImageDestinationAddImage(d, c.makeImage()!, facts as CFDictionary)
  #expect(CGImageDestinationFinalize(d))
  return data as Data
}

func facts(_ data: Data) -> [CFString: Any] {
  let s = CGImageSourceCreateWithData(data as CFData, nil)!
  return CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as? [CFString: Any] ?? [:]
}

func size(_ data: Data) -> [Int] {
  let f = facts(data)
  return [f[kCGImagePropertyPixelWidth] as? Int ?? 0, f[kCGImagePropertyPixelHeight] as? Int ?? 0]
}

/// The color of one pixel, from the top left corner, as 0…255.
func pixel(_ image: CGImage, _ x: Int, _ y: Int) -> [Int] {
  let c = CGContext.rgb(image.width, image.height)!
  c.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
  let p = c.data!.assumingMemoryBound(to: UInt8.self)
  let at = y * c.bytesPerRow + x * 4
  return [Int(p[at]), Int(p[at + 1]), Int(p[at + 2])]
}

@Suite struct PictureTests {
  @Test func aLargePictureBecomesASmallJpegWithoutTheFactsOfTheCamera() throws {
    let before = cameraFile(3000, 1500)
    #expect(facts(before)[kCGImagePropertyGPSDictionary] != nil)
    let after = try #require(Picture.jpeg(before))
    #expect(after.prefix(3) == Data([0xFF, 0xD8, 0xFF]))
    #expect(size(after) == [2000, 1000])
    #expect(after.count < Picture.most)
    let f = facts(after)
    #expect(f[kCGImagePropertyGPSDictionary] == nil)
    #expect((f[kCGImagePropertyExifDictionary] as? [CFString: Any])?[kCGImagePropertyExifDateTimeOriginal] == nil)
  }

  @Test func aSmallPictureKeepsItsSize() throws {
    let small = try #require(Picture.jpeg(cameraFile(300, 200, type: .png)))
    #expect(size(small) == [300, 200])
  }

  @Test func thePictureStandsAsTheCameraSaid() throws {
    // 6: the camera stood on its side, so the picture turns by 90 degrees.
    let turned = try #require(Picture.jpeg(cameraFile(300, 100, orientation: 6)))
    #expect(size(turned) == [100, 300])
  }

  @Test func transparentPartsBecomeWhite() throws {
    let jpeg = try #require(Picture.jpeg(cameraFile(40, 40, type: .png, clear: true)))
    let image = try #require(Picture.image(jpeg))
    #expect(pixel(image, 20, 20).allSatisfy { $0 > 245 })
  }

  @Test func aPictureOfTheComputerMustBeOfAPlainKind() throws {
    // A TIFF is fine from your own files, but the app reads only JPEG, PNG, GIF and WebP from the computer.
    let tiff = cameraFile(50, 50, type: .tiff)
    #expect(Picture.image(tiff) != nil)
    #expect(Picture.image(tiff, strict: true) == nil)
    #expect(Picture.image(cameraFile(50, 50, type: .png), strict: true) != nil)
    #expect(Picture.image(cameraFile(50, 50), strict: true) != nil)
  }

  @Test func aPictureFileBecomesAJpeg() throws {
    let url = FileManager.default.temporaryDirectory.appending(path: "toktok-picture-\(UUID().uuidString).png")
    try cameraFile(2400, 1200, type: .png).write(to: url)
    defer { try? FileManager.default.removeItem(at: url) }
    let jpeg = try #require(Picture.jpeg(file: url))
    #expect(size(jpeg) == [2000, 1000])
    #expect(Picture.jpeg(file: url.appending(path: "missing")) == nil)
  }

  @Test func dataThatIsNoPictureGivesNothing() {
    #expect(Picture.jpeg(Data("not a picture".utf8)) == nil)
    #expect(Picture.jpeg(Data()) == nil)
  }

  @Test func theLinesOfASketchGoOnThePicture() throws {
    let image = try #require(Picture.image(cameraFile(400, 200)))
    var s = Sketch(width: 400, height: 200)
    #expect(s.thick == 4)
    #expect(Sketch(width: 2000, height: 1000).thick == 2000.0 / 130)
    // A red line from the left to the right, near the top, and a blue dot at the bottom right.
    s.begin(x: -50, y: 20, pen: 0)
    s.add(x: 200, y: 20)
    s.add(x: 900, y: 20)
    s.begin(x: 380, y: 180, pen: 2)
    #expect(s.lines.count == 2)
    #expect(s.lines[0].x == [0, 200, 400])
    let done = try #require(s.render(image))
    let red = pixel(done, 100, 20)
    let blue = pixel(done, 380, 180)
    let green = pixel(done, 100, 100)
    #expect(red[0] > 200 && red[1] < 100 && red[2] < 100)
    #expect(blue[2] > 200 && blue[0] < 50)
    #expect(green[1] > 100 && green[0] < 30)
    s.takeBack()
    #expect(s.lines.count == 1)
    let again = try #require(s.render(image))
    #expect(pixel(again, 380, 180)[2] < 50)
  }

  @Test func aSketchTakesOnlyItsOwnPens() {
    var s = Sketch(width: 10, height: 10)
    s.begin(x: 1, y: 1, pen: 99)
    s.add(x: .nan, y: 1)
    #expect(s.lines == [Sketch.Line(pen: 0, x: [1], y: [1])])
    #expect(Sketch.pens.map(\.name) == ["Red", "Yellow", "Blue", "White", "Black"])
  }
}
