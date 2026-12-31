import Foundation

/// One agent, as the live events of TokTok give it (`GET /api/v1/stream`).
///
/// Only the fields that the app uses. A field that the app does not know stays out, and a field that is missing gets an empty value.
/// So a newer TokTok on the computer does not break the app.
public struct Agent: Decodable, Equatable, Identifiable, Sendable {
  public var key: String
  /// The program: claude, codex, grok and more.
  public var kind: String
  /// The name to show for the program, for example "claude-code".
  public var label: String
  public var title: String
  public var folder: String
  public var group: Group
  /// Why the card is here, for example "Waits for approval, 6 min".
  public var why: String
  /// What the agent did, for example "Edited 1 file, 41 tests pass".
  public var facts: String
  public var branch: String
  /// The error of the agent, or of its model.
  public var error: String?
  /// The menu that is open in the terminal of the agent: a question or an approval.
  public var menu: Menu?
  /// Short answers for an agent that asks something in plain text.
  public var replies: [Reply]
  public var pinned: Bool
  /// A snoozed card stays out of the feed until its time ends, or until the agent needs you.
  public var snoozed: Bool
  /// What the agent does now, in more detail than the group: for example "approval", "asks", "limit" or "done".
  public var state: String
  /// What happened in the session, the oldest first: your messages, the answers, the commands and the edits.
  public var steps: [Step]
  public var hearts: Int
  /// The number of messages in the chat.
  public var chats: Int
  /// The other computer of the agent, when it is not this one.
  public var computer: String?

  public var id: String { key }

  /// The order of need: waiting first, then trouble, then working, then done. TokTok sends the agents in this order.
  /// idle: the agent is open, but nobody gave it work.
  public enum Group: String, Decodable, Sendable {
    case waiting, trouble, working, done, idle

    /// A group that a newer TokTok adds is shown as working: the app has no words for it.
    public init(from decoder: any Decoder) throws {
      self = Group(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .working
    }
  }

  public struct Menu: Decodable, Equatable, Sendable {
    /// "question" or "approval". Other kinds can come.
    public var kind: String
    public var title: String
    /// The command that the agent wants to run, for an approval.
    public var command: String?
    /// The mark of this menu. An answer with an old mark does nothing, because the menu changed.
    public var sig: String
    public var options: [Option]

    enum CodingKeys: String, CodingKey { case kind, title, command, sig, options }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
      title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
      command = try c.decodeIfPresent(String.self, forKey: .command)
      sig = try c.decode(String.self, forKey: .sig)
      options = try c.decodeIfPresent([Option].self, forKey: .options) ?? []
    }
  }

  public struct Option: Decodable, Equatable, Sendable {
    public var label: String
    /// A short note under the label.
    public var note: String?
    /// "Type something else": the answer needs your own words.
    public var free: Bool

    enum CodingKeys: String, CodingKey { case label, note, free }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      label = try c.decode(String.self, forKey: .label)
      note = try c.decodeIfPresent(String.self, forKey: .note)
      free = try c.decodeIfPresent(Bool.self, forKey: .free) ?? false
    }
  }

  public struct Reply: Decodable, Equatable, Sendable {
    public var label: String
    /// The text that goes to the agent.
    public var say: String
  }

  /// One step of the session. Each kind has its own fields, and the others are empty.
  public struct Step: Decodable, Equatable, Sendable {
    /// The number of the step in the session.
    public var n: Int
    /// "user" (your message), "say" (an answer), "run" (a command), "edit" (a change of a file), "screen" (a window of the agent), and more.
    public var kind: String
    /// The time, in milliseconds since 1970.
    public var t: Int64?
    /// The words of a message or an answer, or the text of a window.
    public var text: String?
    /// The command of a run, or of a window.
    public var cmd: String?
    /// The last lines of the output of a run.
    public var out: [String]
    /// The run worked.
    public var ok: Bool?
    /// The file of an edit, and its lines.
    public var file: String?
    public var plus: Int
    public var minus: Int
    public var add: [String]
    public var del: [String]

    enum CodingKeys: String, CodingKey { case n, kind, t, text, cmd, out, ok, file, plus, minus, add, del }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      n = try c.decodeIfPresent(Int.self, forKey: .n) ?? 0
      kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
      t = try? c.decodeIfPresent(Int64.self, forKey: .t)
      text = try? c.decodeIfPresent(String.self, forKey: .text)
      cmd = try? c.decodeIfPresent(String.self, forKey: .cmd)
      out = (try? c.decodeIfPresent([String].self, forKey: .out)) ?? []
      ok = try? c.decodeIfPresent(Bool.self, forKey: .ok)
      file = try? c.decodeIfPresent(String.self, forKey: .file)
      plus = (try? c.decodeIfPresent(Int.self, forKey: .plus)) ?? 0
      minus = (try? c.decodeIfPresent(Int.self, forKey: .minus)) ?? 0
      add = (try? c.decodeIfPresent([String].self, forKey: .add)) ?? []
      del = (try? c.decodeIfPresent([String].self, forKey: .del)) ?? []
    }
  }

  /// The messages of the chat: yours, the answers and the windows. The web page shows the same (`drawChat` in `public/app.js`).
  public var talk: [Step] { steps.filter { ["say", "user", "screen"].contains($0.kind) } }

  /// The last answer of the agent, for "Copy last answer".
  public var lastAnswer: String? { steps.last { $0.kind == "say" }?.text }

  struct Place: Decodable { let name: String? }

  enum CodingKeys: String, CodingKey {
    case key, kind, label, title, folder, group, why, facts, branch, error, menu, replies, pinned, snoozed, computer, state, steps, hearts, chats
  }

  public init(from decoder: any Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try c.decode(String.self, forKey: .key)
    kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
    label = try c.decodeIfPresent(String.self, forKey: .label) ?? kind
    title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    folder = try c.decodeIfPresent(String.self, forKey: .folder) ?? ""
    group = try c.decodeIfPresent(Group.self, forKey: .group) ?? .working
    why = try c.decodeIfPresent(String.self, forKey: .why) ?? ""
    facts = try c.decodeIfPresent(String.self, forKey: .facts) ?? ""
    branch = try c.decodeIfPresent(String.self, forKey: .branch) ?? ""
    error = try c.decodeIfPresent(String.self, forKey: .error)
    menu = try c.decodeIfPresent(Menu.self, forKey: .menu)
    replies = try c.decodeIfPresent([Reply].self, forKey: .replies) ?? []
    pinned = try c.decodeIfPresent(Bool.self, forKey: .pinned) ?? false
    snoozed = try c.decodeIfPresent(Bool.self, forKey: .snoozed) ?? false
    computer = try c.decodeIfPresent(Place.self, forKey: .computer)?.name
    state = (try? c.decodeIfPresent(String.self, forKey: .state)) ?? ""
    // One step that the app cannot read stays out; the others stay.
    steps = ((try? c.decodeIfPresent([Lenient<Step>].self, forKey: .steps)) ?? []).compactMap(\.value)
    hearts = (try? c.decodeIfPresent(Int.self, forKey: .hearts)) ?? 0
    chats = (try? c.decodeIfPresent(Int.self, forKey: .chats)) ?? 0
  }
}

/// A value that is nil when it cannot be read, so one bad entry does not break the list.
struct Lenient<T: Decodable>: Decodable {
  let value: T?
  init(from decoder: any Decoder) throws { value = try? T(from: decoder) }
}

/// The agents of the last event. Each event holds the full list, but an agent that did not change comes as `{ "key": "…", "same": true }`.
public struct Feed: Equatable, Sendable {
  public private(set) var agents: [Agent] = []
  /// True while TokTok looks for the agents the first time.
  public private(set) var loading = true

  public init() {}

  /// An agent, or the mark that it did not change. One entry that the app cannot read stays out; the others stay.
  enum Entry: Decodable {
    case agent(Agent)
    case same(String)
    case bad

    enum CodingKeys: String, CodingKey { case key, same }
    init(from decoder: any Decoder) throws {
      guard let c = try? decoder.container(keyedBy: CodingKeys.self) else {
        self = .bad
        return
      }
      if (try? c.decodeIfPresent(Bool.self, forKey: .same)) == true, let key = try? c.decode(String.self, forKey: .key) {
        self = .same(key)
      } else if let a = try? Agent(from: decoder) {
        self = .agent(a)
      } else {
        self = .bad
      }
    }
  }

  struct Event: Decodable {
    let agents: [Entry]?
    let loading: Bool?
  }

  public enum Problem: Error, Equatable, Sendable {
    /// The event is not JSON with a list of agents.
    case notAnEvent
    /// The event says that an agent did not change, but the app has no copy of it. Connect again for a full list.
    case unknownAgent(String)
  }

  /// Takes the text after `data: ` of one event.
  public mutating func take(_ json: String) throws(Problem) {
    guard let event = try? JSONDecoder().decode(Event.self, from: Data(json.utf8)), let entries = event.agents else { throw .notAnEvent }
    let old = Dictionary(agents.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
    var next: [Agent] = []
    for entry in entries {
      switch entry {
      case .agent(let a): next.append(a)
      case .same(let key):
        guard let a = old[key] else { throw .unknownAgent(key) }
        next.append(a)
      case .bad: continue
      }
    }
    agents = next
    loading = event.loading ?? false
  }
}

extension Feed {
  /// The order on the screen. The cards that you saw keep their places, in the order that you saw them, and the others follow in the order of need.
  /// So an answer does not move the card under your finger, and the next swipe shows the next agent that needs you.
  /// The page does the same (`plan` in `public/app.js`). A card of an agent that closed goes away, and so does a snoozed one.
  public static func order(seen: [String], _ agents: [Agent]) -> [Agent] {
    let agents = agents.filter { !$0.snoozed }
    let byKey = Dictionary(agents.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
    var kept: [Agent] = []
    var done = Set<String>()
    for key in seen where !done.contains(key) {
      guard let a = byKey[key] else { continue }
      kept.append(a)
      done.insert(key)
    }
    return kept + agents.filter { !done.contains($0.key) }
  }
}
