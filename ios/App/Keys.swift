import Foundation
import Security
import TokTokKit

/// The link to the computer, in the keychain of the phone: the address, the id and the key.
///
/// It stays on this phone only: it goes into no backup for another phone.
/// The keychain keeps it also after you delete the app, so the first start after an install removes an old one.
enum Keys {
  static let service = "com.volkancirik.toktok.link"

  static var query: [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "computer"]
  }

  static func load() -> Pairing? {
    var q = query
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var found: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
    // The link goes through the same rules again, so an old or broken entry is no link.
    return try? Pairing.parse(String(decoding: data, as: UTF8.self))
  }

  @discardableResult
  static func save(_ p: Pairing) -> Bool {
    // The demo never goes into the keychain, and never takes the place of a real link there.
    guard p != DemoComputer.pairing else { return false }
    let entry: [String: Any] = [kSecValueData as String: Data(p.link.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
    // A change in place: when it does not work, the old link stays.
    switch SecItemUpdate(query as CFDictionary, entry as CFDictionary) {
    case errSecSuccess: return true
    case errSecItemNotFound: return SecItemAdd(query.merging(entry) { $1 } as CFDictionary, nil) == errSecSuccess
    default: return false
    }
  }

  static func forget() { SecItemDelete(query as CFDictionary) }

  /// The first start after an install: an old link from before stays out.
  static func freshInstall() {
    let mark = "installed"
    guard !UserDefaults.standard.bool(forKey: mark) else { return }
    forget()
    UserDefaults.standard.set(true, forKey: mark)
  }
}
