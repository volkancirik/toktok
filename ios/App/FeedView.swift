import SwiftUI
import TokTokKit

/// The feed: one agent on the screen at a time, in the order of need. Swipe up for the next one.
struct FeedView: View {
  @Environment(Computer.self) private var computer
  @Environment(\.scenePhase) private var phase
  /// The card on the screen, and the cards that you saw. They keep their places when the order of need changes.
  @State private var current: String?
  @State private var seen: [String] = []
  @State private var own: Own?
  @State private var chat: ChatOf?
  @State private var full: Full?
  /// A screen of the TokTok page, inside the app.
  @State private var web: Web?
  /// The agent that you tapped in the page. A snoozed one comes back to the feed a moment after the wake.
  @State private var want: String?

  /// All of the text of an approval. The sheet opens from the feed, not from the card, so its letters have the size of the phone.
  struct Full: Identifiable {
    let id: String
    let menu: Agent.Menu
  }

  /// The option "Type something else" of a menu: your own words go into the field of the menu.
  struct Own: Identifiable {
    let agent: Agent
    let index: Int
    var id: String { "\(agent.key) \(index)" }
  }

  /// The chat of one agent. The sheet reads the agent again at each event, so it shows the new messages.
  struct ChatOf: Identifiable { let id: String }

  var shown: [Agent] { Feed.order(seen: seen, computer.agents) }
  var snoozed: [Agent] { computer.agents.filter(\.snoozed) }

  var body: some View {
    VStack(spacing: 0) {
      // The bar takes room from each card, so its letters stop at the size of the cards.
      bar.dynamicTypeSize(...DynamicTypeSize.xxLarge)
      if shown.isEmpty {
        empty
      } else {
        // A page is as high as the whole scroll view, down to the bottom of the screen. Else the next card shows under the last one.
        // Each card keeps out of the strip of the home bar.
        GeometryReader { outer in
          let bottom = outer.safeAreaInsets.bottom
          ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
              ForEach(shown) { a in
                CardView(
                  agent: a, buttons: computer.settings.buttons, choose: { choose(a, $0) }, reply: { r in Task { await computer.reply(a, r) } },
                  chat: { chat = ChatOf(id: a.key) }, showAll: { full = Full(id: a.key, menu: $0) }, open: { web = computer.web($0, a) }
                )
                .padding(.bottom, bottom)
                .containerRelativeFrame([.horizontal, .vertical])
              }
            }
            .scrollTargetLayout()
          }
          .scrollTargetBehavior(.paging)
          .scrollIndicators(.hidden)
          .scrollPosition(id: $current)
          .ignoresSafeArea(.container, edges: .bottom)
          .onChange(of: current, initial: true) { see(current) }
          .onChange(of: shown.first?.key, initial: true) { if current == nil { see(shown.first?.key) } }
          // A card that stays on the screen for a moment is seen, as on the web page. A quick swipe past it is not.
          .task(id: phase == .active ? current ?? shown.first?.key : nil) {
            guard phase == .active, let key = current ?? shown.first?.key else { return }
            try? await Task.sleep(for: .milliseconds(1500))
            if !Task.isCancelled, phase == .active, let a = computer.agents.first(where: { $0.key == key }) { await computer.seen(a) }
          }
        }
      }
    }
    .overlay(alignment: .bottom) { note }
    .sheet(item: $own) { o in OwnAnswer(own: o) }
    .sheet(item: $chat) { c in ChatView(key: c.id) }
    .sheet(item: $full) { f in FullApproval(menu: f.menu) }
    .sheet(item: $web) { w in
      WebScreen(web: w, show: show)
    }
    .onChange(of: shown.map(\.key)) {
      if let want, shown.contains(where: { $0.key == want }) {
        current = want
        self.want = nil
      }
    }
  }

  /// A tap on an agent in the page shows its card here, as the page does: it wakes a snoozed agent. False for an agent that the app
  /// does not know.
  func show(_ key: String) -> Bool {
    guard let a = computer.agents.first(where: { $0.key == key }) else { return false }
    if shown.contains(where: { $0.key == key }) {
      current = key
    } else {
      want = key
      if a.snoozed { Task { await computer.wake(a) } }
    }
    return true
  }

  func see(_ key: String?) {
    guard let key, !seen.contains(key) else { return }
    seen.append(key)
  }

  func choose(_ a: Agent, _ index: Int) {
    if a.menu?.options[index].free == true {
      own = Own(agent: a, index: index)
    } else {
      Task { _ = await computer.answer(a, index) }
    }
  }

  var bar: some View {
    HStack {
      Text("TokTok").font(.headline)
      Spacer()
      Text(state).font(.footnote).foregroundStyle(.secondary).lineLimit(2).accessibilityIdentifier("line")
      Menu {
        if !snoozed.isEmpty {
          Section("Snoozed") {
            ForEach(snoozed) { a in
              Button("Wake \(a.label) · \(a.folder)", systemImage: "alarm") { Task { await computer.wake(a) } }
            }
          }
        }
        if computer.hasPage {
          Section {
            ForEach(Pairing.Screen.allCases.filter { !$0.ofAgent }, id: \.self) { s in
              Button(s.title, systemImage: s.icon) { web = computer.web(s) }
            }
          }
        }
        Button(computer.demo ? "Leave the demo" : "Forget this computer", role: .destructive) { computer.forget() }
      } label: {
        Image(systemName: "ellipsis.circle").imageScale(.large).padding(.leading, 8)
      }
      .accessibilityLabel("More")
      .accessibilityIdentifier("more")
    }
    .padding(.horizontal)
    .padding(.vertical, 8)
  }

  var state: String {
    switch computer.line {
    case .connecting: "Connecting…"
    case .live: computer.demo ? "Demo" : "Live"
    case .away(let words), .stopped(let words): words
    }
  }

  @ViewBuilder var empty: some View {
    Spacer()
    if case .stopped = computer.line {
      Button("Pair again") { computer.forget() }.buttonStyle(.borderedProminent)
    } else if !snoozed.isEmpty {
      Text(snoozed.count == 1 ? "Your only card is snoozed" : "All your cards are snoozed").font(.title3)
      Text("The ⋯ menu above can wake them.").foregroundStyle(.secondary)
    } else {
      Text(computer.loading ? "Looks for your agents" : "No agents are open").font(.title3)
      if !computer.loading { Text("Start one in your terminal.").foregroundStyle(.secondary) }
    }
    Spacer()
  }

  @ViewBuilder var note: some View {
    if let text = computer.note {
      Text(text)
        .font(.callout)
        .padding(12)
        .background(.regularMaterial, in: .rect(cornerRadius: 14))
        .padding()
        .accessibilityIdentifier("note")
        .task(id: text) {
          try? await Task.sleep(for: .seconds(max(3, Double(text.count) / 18)))
          if computer.note == text { computer.note = nil }
        }
    }
  }
}

/// One agent: why it is here, what it did or asks, the buttons, and who it is.
struct CardView: View {
  let agent: Agent
  let buttons: Settings.Buttons
  let choose: (Int) -> Void
  let reply: (Agent.Reply) -> Void
  let chat: () -> Void
  /// Opens all of the text of the approval.
  let showAll: (Agent.Menu) -> Void
  /// Opens a screen of the TokTok page for this agent.
  let open: (Pairing.Screen) -> Void
  @Environment(Computer.self) private var computer
  @Environment(\.colorScheme) private var scheme
  @State private var stopping = false
  /// The large heart of a double tap.
  @State private var burst = false

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      HStack(alignment: .firstTextBaseline) {
        Text(agent.why).font(.subheadline).foregroundStyle(.secondary)
        Spacer(minLength: 8)
        if agent.group == .working {
          Button("Stop", systemImage: "stop.circle", role: .destructive) { stopping = true }
            .font(.footnote)
            .buttonStyle(.bordered)
            .accessibilityIdentifier("\(agent.key) stop")
        }
      }
      HStack(alignment: .bottom, spacing: 12) {
        // The middle takes only the room that the other parts leave, so the card is never taller than the screen.
        middle
          .frame(maxWidth: .infinity, minHeight: 0, maxHeight: .infinity, alignment: .topLeading)
          .clipped()
          .contentShape(.rect)
          // A double tap is a heart, or what the settings of the computer say. The buttons inside still take one tap.
          .onTapGesture(count: 2) { double() }
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("\(agent.key) scene")
        // The buttons at the side set the least height of this row, so their letters stay small. VoiceOver reads them as usual.
        rail.dynamicTypeSize(...DynamicTypeSize.large)
      }
      choices
      VStack(alignment: .leading, spacing: 4) {
        HStack(alignment: .firstTextBaseline) {
          Text(agent.label).font(.headline)
          Text(agent.folder).foregroundStyle(.secondary)
        }
        if !agent.title.isEmpty { Text(agent.title).font(.subheadline).lineLimit(2) }
        Text([agent.branch, agent.facts, agent.computer ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
          .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
      }
    }
    .fontDesign(.monospaced)
    // A card is one screen and does not scroll. Above this size the letters stay the same, and the chat and "Show all" show the text
    // at the size of the phone.
    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .overlay {
      // The color of the agent draws only the frame. Its width is the state: wide when it needs you, thin while it works, none when it is done.
      RoundedRectangle(cornerRadius: 36).strokeBorder(Palette.agent(agent.label, scheme), lineWidth: frame).padding(4)
    }
    .overlay {
      if burst {
        Image(systemName: "heart.fill").font(.system(size: 96)).foregroundStyle(.pink).transition(.scale.combined(with: .opacity))
          .allowsHitTesting(false)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("card \(agent.key)")
    .confirmationDialog("Stop \(agent.label)?", isPresented: $stopping, titleVisibility: .visible) {
      Button("Stop \(agent.label)", role: .destructive) { Task { await computer.stop(agent) } }
    } message: {
      Text("TokTok presses Esc in its terminal. The agent stays open.")
    }
  }

  /// The question or the approval, or else the last steps of the session.
  @ViewBuilder var middle: some View {
    if let menu = agent.menu {
      VStack(alignment: .leading, spacing: 14) {
        Text(menu.title).font(.title3.weight(.semibold))
        ApprovalView(menu: menu, folder: agent.folder, place: agent.place) { showAll(menu) }
      }
    } else {
      VStack(alignment: .leading, spacing: 12) {
        if let error = agent.error, agent.group == .trouble { Text(error).foregroundStyle(Palette.removed).lineLimit(4) }
        Spacer(minLength: 0)
        ForEach(Array(agent.steps.suffix(4).enumerated()), id: \.offset) { _, s in StepView(step: s) }
      }
      .frame(maxHeight: .infinity, alignment: .bottomLeading)
    }
  }

  /// The options of the menu, or the short replies.
  @ViewBuilder var choices: some View {
    if let menu = agent.menu {
      ForEach(Array(menu.options.enumerated()), id: \.offset) { i, o in
        Button {
          choose(i)
        } label: {
          OptionRow(number: i + 1, option: o)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("\(agent.key) option \(i)")
      }
    } else {
      ForEach(agent.replies, id: \.label) { r in
        Button {
          reply(r)
        } label: {
          OptionRow(number: nil, option: nil, text: r.label)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("\(agent.key) reply \(r.label)")
      }
    }
  }

  /// The buttons at the side, as on the web page: heart, comment, bookmark and share. The settings of the computer can give each one another action.
  var rail: some View {
    VStack(spacing: 18) {
      slot("heart", buttons.heart)
      slot("comment", buttons.comment)
      slot("save", buttons.save)
      slot("share", buttons.share)
    }
  }

  @ViewBuilder func slot(_ name: String, _ action: Settings.Action) -> some View {
    let (icon, text, words) = look(action)
    let label = VStack(spacing: 2) {
      Image(systemName: icon).font(.title2)
      Text(text).font(.caption2)
    }
    .frame(minWidth: 44, minHeight: 44)
    if action == .share {
      Menu {
        more
      } label: {
        label
      }
      .accessibilityLabel(words)
      .accessibilityIdentifier("\(agent.key) \(name)")
    } else {
      Button {
        Task { await perform(action) }
      } label: {
        label
      }
      .buttonStyle(.plain)
      .accessibilityLabel(words)
      .accessibilityIdentifier("\(agent.key) \(name)")
    }
  }

  /// The icon, the short text under it, and the words for VoiceOver.
  func look(_ action: Settings.Action) -> (String, String, String) {
    switch action {
    case .thumbs, .none: ("heart.fill", "\(agent.hearts)", "Heart")
    case .continue: ("forward.fill", "\(agent.hearts)", "Continue")
    case .chat: ("bubble.right.fill", "\(agent.chats)", "Chat")
    case .snooze: ("moon.zzz.fill", "Snooze", "Snooze")
    case .pin: (agent.pinned ? "pin.fill" : "pin", agent.pinned ? "Pinned" : "Pin", agent.pinned ? "Remove pin" : "Pin")
    case .share: ("ellipsis", "More", "More")
    }
  }

  func perform(_ action: Settings.Action, double: Bool = false) async {
    switch action {
    case .thumbs, .none, .continue: await computer.heart(agent, double: double)
    case .chat: chat()
    case .snooze: await computer.snooze(agent)
    case .pin: await computer.pin(agent)
    case .share: break
    }
  }

  /// The menu of the share button.
  @ViewBuilder var more: some View {
    Button(agent.pinned ? "Remove pin" : "Pin", systemImage: "pin") { Task { await computer.pin(agent) } }
    // The items stay the same while the agent works: a menu that changes while it is open can lose your tap.
    Button("Copy last answer", systemImage: "doc.on.doc") {
      UIPasteboard.general.string = agent.lastAnswer
      computer.note = "Copied"
    }
    .disabled(agent.lastAnswer == nil)
    Button("Snooze", systemImage: "moon.zzz") { Task { await computer.snooze(agent) } }
    Button("Stop", systemImage: "stop.circle", role: .destructive) { stopping = true }.disabled(agent.group != .working)
    // The demo, and a link without encryption, have no page.
    if computer.hasPage {
      Section {
        ForEach(Pairing.Screen.allCases.filter(\.ofAgent), id: \.self) { s in Button(s.title, systemImage: s.icon) { open(s) } }
      }
    }
  }

  func double() {
    let action = buttons.doubleTap == .share ? Settings.Action.thumbs : buttons.doubleTap
    if [.thumbs, .continue, .none].contains(action) {
      withAnimation(.spring(duration: 0.3)) { burst = true }
      Task {
        try? await Task.sleep(for: .milliseconds(700))
        withAnimation { burst = false }
      }
    }
    Task { await perform(action, double: true) }
  }

  var frame: CGFloat {
    switch agent.group {
    case .waiting, .trouble: 4
    case .working: 1.5
    case .done, .idle: 0
    }
  }
}

/// What an approval allows, before you answer, as `approvalScene` in `public/clip.js`: the command and the files that it deletes, the change
/// of a file, or the folder that the agent may work in.
struct ApprovalView: View {
  let menu: Agent.Menu
  let folder: String
  /// The folder where it works, with ~ for the home folder.
  let place: String
  /// Opens the sheet with all of the text, for a text that the card cuts.
  let all: () -> Void

  var body: some View {
    Group {
      if menu.kind == "trust" {
        VStack(alignment: .leading, spacing: 6) {
          Text("May it work in this folder?").font(.subheadline).foregroundStyle(.secondary)
          Text(folder).font(.title.weight(.semibold)).lineLimit(2)
          if !place.isEmpty { Text(place).font(.footnote).foregroundStyle(.secondary).lineLimit(3) }
        }
      } else if let change = menu.edit {
        // The first one that fits the card: a small iPhone or large letters get fewer lines.
        ViewThatFits(in: .vertical) {
          ChangeView(change: change, room: 10, all: all)
          ChangeView(change: change, room: 6, all: all)
          ChangeView(change: change, room: 3, all: all)
          ChangeView(change: change, room: 0, all: all)
        }
      } else if let command = menu.command {
        ViewThatFits(in: .vertical) {
          run(command, lines: 12, files: 5)
          run(command, lines: 6, files: 3)
          run(command, lines: 3, files: 1)
          run(command, lines: 1, files: 0, label: false)
        }
      } else if !menu.context.isEmpty {
        ViewThatFits(in: .vertical) {
          context(12)
          context(6)
          context(3)
        }
      }
    }
  }

  func run(_ command: String, lines: Int, files: Int, label: Bool = true) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      // With `part`, the start of the command is not in the menu at all: the agent shows only the end of it.
      if label || menu.part {
        Text(menu.part ? "Wants to run. Its start is above the screen of the agent: read it in the terminal on your computer" : "Wants to run")
          .font(.subheadline).foregroundStyle(.secondary).lineLimit(label ? nil : 1)
      }
      // A long command gets smaller letters, as on the web page.
      Text(command).font(command.count <= 34 ? .title2 : command.count <= 130 ? .title3 : .footnote).fontWeight(.semibold).lineLimit(lines)
      if let loss = menu.loss { LossView(loss: loss, room: files).padding(.top, files > 0 ? 8 : 0) }
      if Self.long(command, lines) || (menu.loss?.files.count ?? 0) > files { more }
    }
  }

  func context(_ lines: Int) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Wants your approval").font(.subheadline).foregroundStyle(.secondary)
      Text(menu.context.joined(separator: "\n")).font(.footnote).lineLimit(lines)
      if Self.long(menu.context.joined(separator: "\n"), lines) { more }
    }
  }

  var more: some View { ShowAll(all: all) }

  /// The card can cut this text: it has more lines, or more letters than these lines hold on a small iPhone.
  static func long(_ text: String, _ lines: Int) -> Bool { text.split(separator: "\n").count > lines || text.count > lines * 22 }
}

/// The button that opens all of the text of an approval.
struct ShowAll: View {
  let all: () -> Void

  var body: some View {
    Button("Show all", action: all).font(.footnote.weight(.semibold)).accessibilityIdentifier("show all")
  }
}

/// All of the text of an approval, in a sheet that scrolls: the card has no room for a long command or change.
struct FullApproval: View {
  let menu: Agent.Menu
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          if let change = menu.edit {
            ChangeView(change: change, room: change.add.count + change.del.count, cut: false)
          } else if let command = menu.command {
            Text(command).font(.footnote.weight(.semibold)).textSelection(.enabled)
            if let loss = menu.loss { LossView(loss: loss, room: loss.files.count) }
          } else {
            Text(menu.context.joined(separator: "\n")).font(.footnote).textSelection(.enabled)
          }
        }
        .fontDesign(.monospaced)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
      }
      .navigationTitle(menu.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.accessibilityIdentifier("show all done") }
      }
    }
  }
}

/// The change of a file that the agent wants to make: its name, how many lines come and go, and the first of them.
struct ChangeView: View {
  let change: Agent.Change
  /// How many lines of the change the card has room for: up to 6 that go, and the rest for the lines that come.
  let room: Int
  var all: () -> Void = {}
  /// On the card, one line of text for each line of the file. In the sheet, the full lines.
  var cut = true

  var body: some View {
    let gone = Array(change.del.prefix(cut ? min(6, room) : room))
    let come = Array(change.add.prefix(max(0, room - gone.count)))
    let rest = change.plus + change.minus - gone.count - come.count
    VStack(alignment: .leading, spacing: 6) {
      Text(change.words).font(.subheadline).foregroundStyle(.secondary)
      Text(change.name).font(.title2.weight(.semibold)).lineLimit(cut ? 1 : nil).truncationMode(.middle)
      Text(change.lines).font(.subheadline).foregroundStyle(.secondary)
      VStack(alignment: .leading, spacing: 2) {
        ForEach(Array(gone.enumerated()), id: \.offset) { _, line in Sign(sign: "−", color: Palette.removed, text: line, gone: true) }
        ForEach(Array(come.enumerated()), id: \.offset) { _, line in Sign(sign: "+", color: Palette.added, text: line) }
      }
      .font(.footnote).lineLimit(cut ? 1 : nil)
      if rest > 0 { Text("and \(Agent.Loss.count(rest, "more line"))").font(.footnote).foregroundStyle(.secondary) }
      // The sheet shows each line that TokTok sent, in full.
      if cut && (change.add.count + change.del.count > gone.count + come.count || (gone + come).contains { $0.count > 30 }) { ShowAll(all: all) }
    }
  }
}

/// One line of a change. The sign has the color, and the line has the color of the text, so that it is easy to read, also without the color.
struct Sign: View {
  let sign: String
  let color: Color
  let text: String
  var gone = false

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 0) {
      Text("\(sign) ").foregroundStyle(color).fontWeight(.bold)
      Text(text).strikethrough(gone, color: color)
    }
  }
}

/// The files that a command deletes, with a bar for the lines of each, as on the web page.
struct LossView: View {
  let loss: Agent.Loss
  /// How many files the card has room for.
  let room: Int

  var body: some View {
    let files = Array(loss.files.prefix(room))
    let most = max(1, files.compactMap(\.lines).max() ?? 0)
    let shared = loss.shared
    VStack(alignment: .leading, spacing: 8) {
      Text(loss.words).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.removed).lineLimit(room > 0 ? nil : 1)
      if !files.isEmpty {
        Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 4) {
          // The same file can come two times, as in `rm a.txt a.txt`: the place in the list is the name of the row.
          ForEach(Array(files.enumerated()), id: \.offset) { _, f in
            GridRow {
              Text(String(f.file.dropFirst(shared.count))).lineLimit(1).truncationMode(.head)
              Capsule().fill(Palette.removed.opacity(0.7)).frame(width: 84 * CGFloat(f.lines ?? 0) / CGFloat(most), height: 6)
              Text(f.lines.map { $0.formatted(.number.locale(Locale(identifier: "en_US"))) } ?? "\((f.bytes + 1023) / 1024) KB")
                .monospacedDigit().gridColumnAlignment(.trailing)
            }
          }
        }
        .font(.footnote)
      }
      // Without rows, the words above already give the number of files.
      if !files.isEmpty && loss.count > files.count {
        Text(loss.more ? "and more files" : "and \(Agent.Loss.count(loss.count - files.count, "more file"))").font(.footnote).foregroundStyle(.secondary)
      }
    }
  }
}

/// One step of the session on the card: your message, an answer, a command or an edit.
struct StepView: View {
  let step: Agent.Step

  var body: some View {
    switch step.kind {
    case "user":
      Text("You: \(step.text ?? "")").foregroundStyle(.secondary).lineLimit(3)
    case "say":
      Text(Self.markdown(step.text ?? "")).lineLimit(8)
    case "run":
      VStack(alignment: .leading, spacing: 2) {
        Label {
          Text(step.cmd ?? "").lineLimit(2)
        } icon: {
          Image(systemName: step.ok == true ? "checkmark.circle.fill" : step.ok == false ? "xmark.circle.fill" : "chevron.right.circle")
            .foregroundStyle(step.ok == true ? .green : step.ok == false ? .red : .secondary)
            .accessibilityLabel(step.ok == true ? "Passed" : step.ok == false ? "Failed" : "Ran")
        }
        if let last = step.out.last { Text(last).font(.footnote).foregroundStyle(.secondary).lineLimit(1) }
      }
    case "edit":
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 8) {
          Text(step.file ?? "").lineLimit(1)
          Text("+\(step.plus)").foregroundStyle(Palette.added)
          Text("−\(step.minus)").foregroundStyle(Palette.removed)
        }
        ForEach(Array(step.add.prefix(2).enumerated()), id: \.offset) { _, line in
          Sign(sign: "+", color: Palette.added, text: line).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
        }
      }
    case "screen":
      Text(step.cmd ?? step.text ?? "").lineLimit(4)
    default:
      EmptyView()
    }
  }

  /// Bold, code and links of the answer. Each line stays a line.
  static func markdown(_ text: String) -> AttributedString {
    (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(text)
  }
}

/// A choice: its number, its label and its note.
struct OptionRow: View {
  let number: Int?
  let option: Agent.Option?
  var text: String?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      if let number { Text("\(number)").foregroundStyle(.secondary) }
      VStack(alignment: .leading, spacing: 2) {
        Text(option?.label ?? text ?? "")
        if let note = option?.note { Text(note).font(.footnote).foregroundStyle(.secondary) }
      }
      Spacer(minLength: 0)
    }
    .padding(14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(.quaternary.opacity(0.6), in: .rect(cornerRadius: 14))
    .contentShape(.rect)
  }
}

/// Your own answer to a question: TokTok types it into the field of the menu, and then presses Enter.
struct OwnAnswer: View {
  let own: FeedView.Own
  @Environment(Computer.self) private var computer
  @Environment(\.dismiss) private var dismiss
  @State private var words = ""
  @State private var busy = false
  @FocusState private var focused: Bool

  var body: some View {
    NavigationStack {
      Form {
        TextField("Your answer", text: $words, axis: .vertical)
          .focused($focused)
          .accessibilityIdentifier("own")
        // Why the answer did not go out. The sheet covers the note of the feed.
        if let note = computer.note { Text(note).foregroundStyle(.secondary).accessibilityIdentifier("own note") }
      }
      .navigationTitle(own.agent.menu?.title ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Send") { Task { await send() } }
            .disabled(busy || words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            .accessibilityIdentifier("send")
        }
      }
    }
    .presentationDetents([.medium])
    .onAppear { focused = true }
  }

  func send() async {
    busy = true
    if await computer.answer(own.agent, own.index, words: words.trimmingCharacters(in: .whitespacesAndNewlines)) { dismiss() }
    busy = false
  }
}

/// The colors of the agents, from `public/themes.css` of the brand: one for a dark screen, one for a light screen.
enum Palette {
  static let colors: [String: (dark: UInt32, light: UInt32)] = [
    "claude-code": (0xd97757, 0xc15f3c), "codex": (0xabca8c, 0x40552a), "cursor": (0x8677ce, 0x956ed2),
    "antigravity": (0x7aabfc, 0x1957bb), "grok": (0xbd8eac, 0x97297b), "opencode": (0x82dfeb, 0x2e918c),
  ]
  static let edge: (dark: UInt32, light: UInt32) = (0x666769, 0x878581)
  /// Lines that come and go, and what you would lose, from `public/themes.css`. In light mode they are dark enough for small text.
  static let added = dynamic(0x8fbf92, 0x39703f)
  static let removed = dynamic(0xdc938a, 0xa8443a)

  static func rgb(_ v: UInt32) -> UIColor {
    UIColor(red: CGFloat(v >> 16 & 0xff) / 255, green: CGFloat(v >> 8 & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
  }

  static func dynamic(_ dark: UInt32, _ light: UInt32) -> Color {
    Color(UIColor { $0.userInterfaceStyle == .dark ? rgb(dark) : rgb(light) })
  }

  static func agent(_ label: String, _ scheme: ColorScheme) -> Color {
    let c = colors[label] ?? edge
    let rgb = scheme == .dark ? c.dark : c.light
    return Color(red: Double(rgb >> 16 & 0xff) / 255, green: Double(rgb >> 8 & 0xff) / 255, blue: Double(rgb & 0xff) / 255)
  }
}
