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
  /// The folder where the agent works: a copy of the project can be in another place than its home.
  public var cwd: String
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
    /// Only the end of the command is on the screen: its start is above it. Then the full terminal shows all of it.
    public var part: Bool
    /// The lines of the screen above the menu, when the approval has no command and no edit.
    public var context: [String]
    /// The change of a file that the agent wants to make, for an approval.
    public var edit: Change?
    /// What the command deletes, for an approval: TokTok reads it from the files before you answer.
    public var loss: Loss?
    /// The mark of this menu. An answer with an old mark does nothing, because the menu changed.
    public var sig: String
    public var options: [Option]

    enum CodingKeys: String, CodingKey { case kind, title, command, part, context, edit, loss, sig, options }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
      title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
      command = try c.decodeIfPresent(String.self, forKey: .command)
      part = (try? c.decodeIfPresent(Bool.self, forKey: .part)) ?? false
      context = (try? c.decodeIfPresent([String].self, forKey: .context)) ?? []
      // A part that the app cannot read does not hide the menu: then the card shows less.
      edit = try? c.decodeIfPresent(Change.self, forKey: .edit)
      loss = try? c.decodeIfPresent(Loss.self, forKey: .loss)
      sig = try c.decode(String.self, forKey: .sig)
      options = try c.decodeIfPresent([Option].self, forKey: .options) ?? []
    }
  }

  /// A change of one file: the lines that go and the lines that come, as `edit` in `src/facts.js`.
  public struct Change: Decodable, Equatable, Sendable {
    /// The file, from the folder of the agent.
    public var file: String
    /// The first lines that come (up to 40) and that go (up to 14).
    public var add: [String]
    public var del: [String]
    /// The number of lines that come and go.
    public var plus: Int
    public var minus: Int
    /// The file goes away.
    public var gone: Bool
    /// The change is a part of the file. Without it, the agent can write the whole file new.
    public var patch: Bool

    enum CodingKeys: String, CodingKey { case file, add, del, plus, minus, gone, patch }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      file = try c.decode(String.self, forKey: .file)
      add = (try? c.decodeIfPresent([String].self, forKey: .add)) ?? []
      del = (try? c.decodeIfPresent([String].self, forKey: .del)) ?? []
      plus = (try? c.decodeIfPresent(Int.self, forKey: .plus)) ?? 0
      minus = (try? c.decodeIfPresent(Int.self, forKey: .minus)) ?? 0
      gone = (try? c.decodeIfPresent(Bool.self, forKey: .gone)) ?? false
      patch = (try? c.decodeIfPresent(Bool.self, forKey: .patch)) ?? false
    }

    /// The name of the file, and its folder with a slash at the end, or "".
    public var name: String { file.split(separator: "/").last.map(String.init) ?? file }
    public var folder: String { String(file.dropLast(name.count)) }
    /// The first words, as on the web page (`editScene` in `public/clip.js`): "Edits in src/".
    public var words: String { (gone ? "Deletes" : minus > 0 ? "Edits" : "Writes") + (folder.isEmpty ? "" : " in \(folder)") }
    /// "Lines: 3 added, 1 removed".
    public var lines: String {
      let counts =
        gone
        ? "\(Loss.count(minus, "line")) removed"
        : [plus > 0 ? "\(plus) added" : nil, minus > 0 ? "\(minus) removed" : nil].compactMap { $0 }.joined(separator: ", ")
      return "Lines: \(counts.isEmpty ? "none" : counts)"
    }
  }

  /// The files that a command deletes, as `loss` in `src/facts.js`.
  public struct Loss: Decodable, Equatable, Sendable {
    /// All files, and all their lines. With `more`, TokTok stopped to count, and there are more.
    public var count: Int
    public var lines: Int
    public var more: Bool
    /// Up to 7 files, the longest first.
    public var files: [File]

    public struct File: Decodable, Equatable, Sendable {
      public var file: String
      /// Nil for a file that is not text, or too large to read. Then the size tells how much goes.
      public var lines: Int?
      public var bytes: Int
    }

    enum CodingKeys: String, CodingKey { case count, lines, more, files }
    public init(from decoder: any Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      count = try c.decode(Int.self, forKey: .count)
      lines = (try? c.decodeIfPresent(Int.self, forKey: .lines)) ?? 0
      more = (try? c.decodeIfPresent(Bool.self, forKey: .more)) ?? false
      files = try c.decode([File].self, forKey: .files)
    }

    /// The words above the files, as on the web page.
    public var words: String {
      let up = more ? "more than " : ""
      return "This deletes \(up)\(Self.count(count, "file")), \(up)\(Self.count(lines, "line"))"
    }

    /// The folder that all files share, to leave out of each name.
    public var shared: String {
      guard let first = files.first, let slash = first.file.lastIndex(of: "/") else { return "" }
      let dir = String(first.file[...slash])
      return files.allSatisfy { $0.file.hasPrefix(dir) } ? dir : ""
    }

    /// A number with a comma in each thousand, and the word in the plural when it is not 1: "1,284 lines".
    public static func count(_ n: Int, _ word: String) -> String {
      "\(n.formatted(.number.locale(Locale(identifier: "en_US")))) \(word)\(n == 1 ? "" : "s")"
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
    /// The step has a picture, which `Link.image` gives: your photo (photo is true then), or a picture of the agent.
    public var image: Bool
    public var photo: Bool
    /// The picture file of a run, for example a screenshot that a test made.
    public var pic: String?

    /// The step has a picture that the chat shows.
    public var hasPicture: Bool { image || photo || pic != nil }

    enum CodingKeys: String, CodingKey { case n, kind, t, text, cmd, out, ok, file, plus, minus, add, del, image, photo, pic }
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
      image = (try? c.decodeIfPresent(Bool.self, forKey: .image)) ?? false
      photo = (try? c.decodeIfPresent(Bool.self, forKey: .photo)) ?? false
      pic = try? c.decodeIfPresent(String.self, forKey: .pic)
    }
  }

  /// The messages of the chat: yours, the answers and the windows. The web page shows the same (`drawChat` in `public/app.js`).
  public var talk: [Step] { steps.filter { ["say", "user", "screen"].contains($0.kind) } }

  /// The last answer of the agent, for "Copy last answer".
  public var lastAnswer: String? { steps.last { $0.kind == "say" }?.text }

  /// The last picture of the agent, for example a screenshot, so that you can draw on it and send it back. As `onIt` in `public/app.js`.
  public var lastPicture: Step? { steps.last { ($0.image && $0.kind == "image") || $0.pic != nil } }

  /// The folder where the agent works, with ~ for the home folder, as on the web page.
  public var place: String { cwd.replacing(#/^/(Users|home)/[^/]+/#, with: "~") }

  struct Place: Decodable { let name: String? }

  enum CodingKeys: String, CodingKey {
    case key, kind, label, title, folder, cwd, group, why, facts, branch, error, menu, replies, pinned, snoozed, computer, state, steps, hearts, chats
  }

  public init(from decoder: any Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try c.decode(String.self, forKey: .key)
    kind = try c.decodeIfPresent(String.self, forKey: .kind) ?? ""
    label = try c.decodeIfPresent(String.self, forKey: .label) ?? kind
    title = try c.decodeIfPresent(String.self, forKey: .title) ?? ""
    folder = try c.decodeIfPresent(String.self, forKey: .folder) ?? ""
    cwd = (try? c.decodeIfPresent(String.self, forKey: .cwd)) ?? ""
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
