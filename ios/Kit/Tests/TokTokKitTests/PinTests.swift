import Foundation
import Security
import Testing

@testable import TokTokKit

/// A place that gives the certificate of the test, as a computer in the Wi-Fi gives its own.
final class Space: URLProtectionSpace, @unchecked Sendable {
  let trust: SecTrust?
  init(_ trust: SecTrust?, method: String = NSURLAuthenticationMethodServerTrust) {
    self.trust = trust
    super.init(host: "192.168.1.20", port: 4747, protocol: "https", realm: nil, authenticationMethod: method)
  }
  required init?(coder: NSCoder) { nil }
  override var serverTrust: SecTrust? { trust }
}

final class Nobody: NSObject, URLAuthenticationChallengeSender {
  func use(_ credential: URLCredential, for challenge: URLAuthenticationChallenge) {}
  func continueWithoutCredential(for challenge: URLAuthenticationChallenge) {}
  func cancel(_ challenge: URLAuthenticationChallenge) {}
}

struct PinTests {
  /// A certificate that src/tls.js made for this test. It has no secret: the key is not here.
  static let der = Data(
    base64Encoded:
      "MIIBVTCB+6ADAgECAhBod1R3DRkIq6vkWJtw+B24MAoGCCqGSM49BAMCMBExDzANBgNVBAMMBlRva1RvazAeFw0yNzAxMDIwMDAwMDBaFw00NzAxMDIwMDAwMDBaMBExDzANBgNVBAMMBlRva1RvazBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABH4iUbuV/CIvITEyk4MR7OqLXi1co5UvQvTldim9rV7eKjBCbe7NPazxrHWwsF1OfHNLvKsA5oATxTMOVa9vP6qjNTAzMAwGA1UdEwEB/wQCMAAwDgYDVR0PAQH/BAQDAgeAMBMGA1UdJQQMMAoGCCsGAQUFBwMBMAoGCCqGSM49BAMCA0kAMEYCIQCozS4iieCDKLxbMDSnJBbRA8/SGvJv+wKsObjb5mnKRQIhAJZiMGwnKapPdAR/V6hdrdYKRIMT+dQ0OzttP5kHSa0W"
  )!
  static let sha256 = "740e59d20862154c8c3de508d635cdf20e57ddae9792049f4bc69dd0530ecf3d"

  static func challenge(_ method: String = NSURLAuthenticationMethodServerTrust) -> URLAuthenticationChallenge {
    let cert = SecCertificateCreateWithData(nil, der as CFData)!
    var trust: SecTrust?
    SecTrustCreateWithCertificates(cert, SecPolicyCreateSSL(true, nil), &trust)
    return URLAuthenticationChallenge(
      protectionSpace: Space(trust, method: method), proposedCredential: nil, previousFailureCount: 0, failureResponse: nil, error: nil,
      sender: Nobody())
  }

  @Test func theFingerprintIsTheOneOfTheServer() {
    #expect(Pin.hex(Self.der) == Self.sha256)
  }

  @Test func theAppTrustsOnlyTheCertificateOfItsLink() async {
    let good = Pin(Self.sha256)
    let (yes, credential) = await good.urlSession(URLSession.shared, didReceive: Self.challenge())
    #expect(yes == .useCredential && credential != nil && !good.refused)

    let other = Pin(String(repeating: "ab", count: 32))
    let (no, none) = await other.urlSession(URLSession.shared, didReceive: Self.challenge())
    #expect(no == .cancelAuthenticationChallenge && none == nil && other.refused)
    // Only a refused certificate gives these words. Another problem stays a problem of the network.
    #expect(WebTransport(pin: Self.sha256).problem(URLError(.cancelled)) is URLError)
    let refused = WebTransport(pin: String(repeating: "ab", count: 32))
    _ = await refused.pin!.urlSession(URLSession.shared, didReceive: Self.challenge())
    #expect(refused.problem(URLError(.cancelled)) as? Link.Problem == .otherCertificate)
    #expect(refused.problem(URLError(.timedOut)) is URLError)
  }

  @Test func theWebViewOfTheAppTrustsTheSameCertificate() {
    let (yes, same) = Certificate.decide(Self.challenge(), sha256: Self.sha256)
    #expect(yes.0 == .useCredential && yes.1 != nil && same == true)
    let (no, other) = Certificate.decide(Self.challenge(), sha256: String(repeating: "ab", count: 32))
    #expect(no.0 == .cancelAuthenticationChallenge && no.1 == nil && other == false)
    let (password, none) = Certificate.decide(Self.challenge(NSURLAuthenticationMethodHTTPBasic), sha256: Self.sha256)
    #expect(password.0 == .performDefaultHandling && none == nil)
  }

  @Test func aQuestionForAPasswordIsNotForThePin() async {
    let (what, _) = await Pin(Self.sha256).urlSession(URLSession.shared, didReceive: Self.challenge(NSURLAuthenticationMethodHTTPBasic))
    #expect(what == .performDefaultHandling)
  }

  @Test func withAFingerprintTheRequestsGoWithTLSToTheSamePort() async throws {
    let p = try Pairing.parse("http://192.168.1.20:4747/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef&tls=\(Self.sha256)")
    #expect(await Link(p, userAgent: "t").request("GET", "/api/v1/config").url?.absoluteString == "https://192.168.1.20:4747/api/v1/config")
    let plain = try Pairing.parse("http://192.168.1.20:4747/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef")
    #expect(await Link(plain, userAgent: "t").request("GET", "/api/v1/config").url?.absoluteString == "http://192.168.1.20:4747/api/v1/config")
    #expect(Link.problem(Link.Problem.otherCertificate) == .otherCertificate && Link.problem(URLError(.timedOut)) == .unreachable)
  }
}
