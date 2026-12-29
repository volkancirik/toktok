import CryptoKit
import Foundation

/// Signs each request in the same way as the page (`public/link.js`), so the server (`src/auth.js`) accepts it.
/// The key itself never goes out.
public enum Signer {
  /// The HMAC-SHA256 of the session, the number, the method, the path with its query, and the body, with a line break between them.
  ///
  /// The key of the HMAC is the key text as UTF-8 bytes: the 32 characters, not the 16 bytes that they stand for.
  /// The body is the exact text that goes out. It is empty for a GET.
  public static func sign(key: String, session: String, n: Int, method: String, path: String, body: String) -> String {
    let text = [session, String(n), method, path, body].joined(separator: "\n")
    let code = HMAC<SHA256>.authenticationCode(for: Data(text.utf8), using: SymmetricKey(data: Data(key.utf8)))
    return code.map { String(format: "%02x", $0) }.joined()
  }

  /// The value of the `x-toktok` header: the id of the key, the session, the number and the signature.
  public static func header(id: String, key: String, session: String, n: Int, method: String, path: String, body: String) -> String {
    let sig = sign(key: key, session: session, n: n, method: method, path: path, body: body)
    return "\(id):\(session):\(n):\(sig)"
  }
}
