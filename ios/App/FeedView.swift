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
      bar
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
                  chat: { chat = ChatOf(id: a.key) }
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
        middle
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
          .contentShape(.rect)
          // A double tap is a heart, or what the settings of the computer say. The buttons inside still take one tap.
          .onTapGesture(count: 2) { double() }
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("\(agent.key) scene")
        rail
      }
      choices
      VStack(alignment: .leading, spacing: 4) {
        HStack(alignment: .firstTextBaseline) {
          Text(agent.label).font(.headline)
          Text(agent.folder).foregroundStyle(.secondary)
        }
        if !agent.title.isEmpty { Text(agent.title).font(.subheadline).lineLimit(2) }
        Text([agent.branch, agent.facts, agent.computer ?? ""].filter { !$0.isEmpty }.joined(separator: " · "))
          .font(.footnote).foregroundStyle(.secondary)
      }
    }
    .fontDesign(.monospaced)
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
        if let command = menu.command {
          Text(command).font(.system(.title2, design: .monospaced).weight(.semibold)).textSelection(.enabled)
        }
      }
    } else {
      VStack(alignment: .leading, spacing: 12) {
        if let error = agent.error, agent.group == .trouble { Text(error).foregroundStyle(.red).lineLimit(4) }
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
    if let last = agent.lastAnswer {
      Button("Copy last answer", systemImage: "doc.on.doc") {
        UIPasteboard.general.string = last
        computer.note = "Copied"
      }
    }
    Button("Snooze", systemImage: "moon.zzz") { Task { await computer.snooze(agent) } }
    if agent.group == .working { Button("Stop", systemImage: "stop.circle", role: .destructive) { stopping = true } }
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
          Text("+\(step.plus)").foregroundStyle(.green)
          Text("−\(step.minus)").foregroundStyle(.red)
        }
        ForEach(Array(step.add.prefix(2).enumerated()), id: \.offset) { _, line in
          Text("+ \(line)").font(.footnote).foregroundStyle(.green).lineLimit(1)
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

  static func agent(_ label: String, _ scheme: ColorScheme) -> Color {
    let c = colors[label] ?? edge
    let rgb = scheme == .dark ? c.dark : c.light
    return Color(red: Double(rgb >> 16 & 0xff) / 255, green: Double(rgb >> 8 & 0xff) / 255, blue: Double(rgb & 0xff) / 255)
  }
}
