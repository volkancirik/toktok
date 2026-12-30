import UIKit

/// Sends a picture or a file from another app to an agent. That comes in a later step. For now it closes at once.
final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    extensionContext?.completeRequest(returningItems: nil)
  }
}
