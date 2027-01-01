import Foundation

/// The settings of TokTok on the computer that the app uses (`GET /api/v1/config`). You change them on the computer, in Settings.
public struct Settings: Decodable, Equatable, Sendable {
  /// The name of the computer.
  public var name: String
  /// How long a snooze hides a card.
  public var snoozeMinutes: Int
  /// A snoozed card comes back early when its agent needs you.
  public var snoozeWakes: Bool
  /// What each button of a card does.
  public var buttons: Buttons
  /// Words that one tap in the chat sends, such as "Run the tests". You write them on the computer, in Settings.
  public var savedReplies: [String]

  /// The buttons of a card. The names are those of the web page: heart, double tap, comment, bookmark (save) and share.
  public struct Buttons: Decodable, Equatable, Sendable {
    public var heart: Action = .thumbs
    public var doubleTap: Action = .thumbs
    public var comment: Action = .chat
    public var save: Action = .snooze
    public var share: Action = .share

    public init() {}
    enum CodingKeys: String, CodingKey { case heart, doubleTap, comment, save, share }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      // An action that the app does not have keeps the usual one of that button.
      func take(_ k: CodingKeys, _ usual: Action) -> Action { (try? c.decodeIfPresent(Action.self, forKey: k)) ?? usual }
      heart = take(.heart, .thumbs)
      doubleTap = take(.doubleTap, .thumbs)
      comment = take(.comment, .chat)
      save = take(.save, .snooze)
      share = take(.share, .share)
    }
  }

  /// What a button does. The web page has more: the full terminal, the tab on the computer and the project. The app does not have them yet.
  public enum Action: String, Decodable, Sendable {
    /// A heart. TokTok types a thumbs up, but not when the agent asks something.
    case thumbs
    /// TokTok types the text for "go on".
    case `continue`
    case chat, snooze, pin, share
    /// The button is a heart that only counts.
    case none
  }

  public init(name: String = "", snoozeMinutes: Int = 30, snoozeWakes: Bool = true, buttons: Buttons = Buttons(), savedReplies: [String] = []) {
    self.name = name
    self.snoozeMinutes = snoozeMinutes
    self.snoozeWakes = snoozeWakes
    self.buttons = buttons
    self.savedReplies = savedReplies
  }

  struct Inner: Decodable {
    let snoozeMinutes: Int?
    let snoozeWakes: Bool?
    let buttons: Buttons?
    let savedReplies: [String]?
  }
  enum CodingKeys: String, CodingKey { case name, config }
  public init(from decoder: any Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    let inner = try? c.decodeIfPresent(Inner.self, forKey: .config)
    self.init(
      name: (try? c.decodeIfPresent(String.self, forKey: .name)) ?? "", snoozeMinutes: inner?.snoozeMinutes ?? 30,
      snoozeWakes: inner?.snoozeWakes ?? true, buttons: inner?.buttons ?? Buttons(),
      // Empty words make no button.
      savedReplies: (inner?.savedReplies ?? []).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty })
  }

  /// The words after a snooze, as the web page says them.
  public var snoozeWords: String { "Snoozed for \(snoozeMinutes) min\(snoozeWakes ? ", or until it needs you" : "")" }
}

/// A `/` command or a skill of an agent, for the list under the text field of the chat.
public struct Command: Decodable, Equatable, Sendable {
  public var name: String
  /// What it does.
  public var text: String
}

extension Link {
  struct Hearts: Decodable { let hearts: Int? }
  struct Pinned: Decodable { let pinned: Bool? }
  struct Commands: Decodable { let commands: [Command]? }

  /// The text of a query value: a key can hold signs that a query cannot. Only ASCII letters, numbers and -._~ stay as they are.
  static func query(_ value: String) -> String {
    let safe = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
    return value.addingPercentEncoding(withAllowedCharacters: safe) ?? ""
  }

  static func read<T: Decodable>(_ type: T.Type, _ data: Data) throws(Problem) -> T {
    guard let v = try? JSONDecoder().decode(T.self, from: data) else {
      throw .refused("TokTok sent an answer that this app cannot read. Update the app or TokTok.")
    }
    return v
  }

  /// The settings of the computer.
  public func settings() async throws(Problem) -> Settings {
    try Self.read(Settings.self, try await call("GET", "/api/v1/config"))
  }

  /// The `/` commands and the skills of the agent.
  public func commands(_ agent: String) async throws(Problem) -> [Command] {
    try Self.read(Commands.self, try await call("GET", "/api/v1/commands?key=\(Self.query(agent))")).commands ?? []
  }

  /// A heart, or a double tap. The button settings of the computer say what TokTok types. Gives the number of hearts.
  @discardableResult
  public func heart(_ agent: String, double: Bool = false) async throws(Problem) -> Int {
    struct Body: Encodable { let key: String, double: Bool }
    return try Self.read(Hearts.self, try await call("POST", "/api/v1/heart", body: Self.json(Body(key: agent, double: double)), typing: true)).hearts ?? 0
  }

  /// Types the text for "go on".
  public func goOn(_ agent: String) async throws(Problem) {
    struct Body: Encodable { let key: String }
    try await call("POST", "/api/v1/continue", body: Self.json(Body(key: agent)), typing: true)
  }

  /// Hides the card for the snooze time of the computer, or shows it again with off.
  public func snooze(_ agent: String, off: Bool = false) async throws(Problem) {
    struct Body: Encodable { let key: String, off: Bool? }
    try await call("POST", "/api/v1/snooze", body: Self.json(Body(key: agent, off: off ? true : nil)))
  }

  /// Pins the card, or removes the pin. Gives true when the card is pinned now.
  public func pin(_ agent: String) async throws(Problem) -> Bool {
    struct Body: Encodable { let key: String }
    return try Self.read(Pinned.self, try await call("POST", "/api/v1/pin", body: Self.json(Body(key: agent)))).pinned ?? false
  }

  /// Stops the work of the agent, as Esc in its terminal. The agent stays open.
  public func stop(_ agent: String) async throws(Problem) {
    struct Body: Encodable { let key: String }
    try await call("POST", "/api/v1/stop", body: Self.json(Body(key: agent)))
  }

  /// Marks the card as seen.
  public func seen(_ agent: String) async throws(Problem) {
    struct Body: Encodable { let key: String }
    try await call("POST", "/api/v1/seen", body: Self.json(Body(key: agent)))
  }
}
