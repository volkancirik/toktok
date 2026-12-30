import UserNotifications

/// Opens the encrypted message of an agent on the phone. That comes with the push relay. For now, iOS shows the message as it comes.
final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(_ request: UNNotificationRequest, withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    contentHandler(request.content)
  }
}
