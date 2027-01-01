import SwiftUI
import TokTokKit

/// The chat of one agent: your messages, its answers and its windows, as on the web page. Your message goes to its terminal.
struct ChatView: View {
  let key: String
  @Environment(Computer.self) private var computer
  @Environment(\.dismiss) private var dismiss
  @State private var words = ""
  /// Your last message, until it shows in the session.
  @State private var pending: String?
  @State private var busy = false
  @State private var commands: [Command] = []
  @State private var dictation = Dictation()
  /// The words in the field when you tapped the mic. What you say goes after them.
  @State private var before = ""

  var agent: Agent? { computer.agents.first { $0.key == key } }

  var body: some View {
    NavigationStack {
      Group {
        if let a = agent {
          list(a)
        } else {
          ContentUnavailableView("This agent closed", systemImage: "xmark.circle")
        }
      }
      .navigationTitle(agent.map { $0.chats == 1 ? "1 message" : "\($0.chats) messages" } ?? "")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() }.accessibilityIdentifier("chat done") }
      }
    }
    .task { if let a = agent { commands = await computer.commands(a) } }
    // The mic closes with the chat, and when the agent closes.
    .onDisappear { dictation.stop() }
    .onChange(of: agent == nil) { _, gone in if gone { dictation.stop() } }
  }

  func list(_ a: Agent) -> some View {
    ScrollViewReader { reader in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 14) {
          ForEach(Array(a.talk.enumerated()), id: \.offset) { _, s in Bubble(step: s, label: a.label) }
          if let p = waiting(a) { Bubble(step: nil, label: a.label, text: p).opacity(0.5) }
          Color.clear.frame(height: 1).id("end")
        }
        .padding()
      }
      .onAppear { reader.scrollTo("end") }
      .onChange(of: a.talk.count) { withAnimation { reader.scrollTo("end") } }
      .onChange(of: pending) { reader.scrollTo("end") }
      .safeAreaInset(edge: .bottom) { composer(a) }
    }
  }

  /// Your message, while the session does not show it yet.
  func waiting(_ a: Agent) -> String? {
    // A `/` command comes back as a window, with the command as its cmd.
    guard let p = pending, !a.talk.suffix(4).contains(where: { ($0.kind == "user" && $0.text == p) || $0.cmd == p }) else { return nil }
    return p
  }

  func composer(_ a: Agent) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      if a.menu != nil {
        Text("A menu is open. Pick an answer on the card first.").font(.footnote).foregroundStyle(.secondary)
      } else if a.group == .working {
        Text("\(a.label) works now. It reads your comment when it can.").font(.footnote).foregroundStyle(.secondary)
      }
      // Why the message did not go out. The sheet covers the note of the feed.
      if let note = computer.note { Text(note).font(.footnote).accessibilityIdentifier("chat note") }
      ForEach(matches.prefix(5), id: \.name) { c in
        Button {
          words = c.name + " "
        } label: {
          HStack(alignment: .firstTextBaseline) {
            Text(c.name).bold()
            Text(c.text).foregroundStyle(.secondary).lineLimit(1)
          }
          .font(.footnote)
          .frame(maxWidth: .infinity, alignment: .leading)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("command \(c.name)")
      }
      // The saved replies of the computer: one tap sends one, as on the web page. The words in the field stay.
      if matches.isEmpty && !computer.settings.savedReplies.isEmpty {
        ScrollView(.horizontal) {
          HStack(spacing: 8) {
            // The same words can be in the list two times, so the place in the list is the name of the button.
            ForEach(Array(computer.settings.savedReplies.enumerated()), id: \.offset) { _, text in
              Button(text) { Task { await send(a, text, saved: true) } }
                .buttonStyle(.bordered)
                .font(.footnote)
                .accessibilityIdentifier("saved \(text)")
            }
          }
        }
        .scrollIndicators(.hidden)
        .disabled(busy || a.menu != nil || dictation.listening)
      }
      HStack(alignment: .bottom, spacing: 10) {
        TextField("Add a comment…", text: $words, axis: .vertical)
          .lineLimit(1...5)
          .textFieldStyle(.roundedBorder)
          .disabled(a.menu != nil || dictation.listening)
          .accessibilityIdentifier("chat field")
        Button {
          if dictation.listening {
            dictation.stop()
          } else {
            before = words
            dictation.start { heard in words = Spoken.join(before, heard) }
          }
        } label: {
          Image(systemName: dictation.listening ? "stop.circle.fill" : "mic.circle").font(.title)
            .foregroundStyle(dictation.listening ? Color.red : Color.accentColor)
        }
        // Stop works always, also when a menu opens while you speak.
        .disabled(!dictation.listening && (busy || a.menu != nil))
        .accessibilityLabel(dictation.listening ? "Stop" : "Speak")
        .accessibilityIdentifier("chat mic")
        Button {
          Task { await send(a, words, saved: false) }
        } label: {
          Image(systemName: "arrow.up.circle.fill").font(.title)
        }
        .disabled(busy || dictation.listening || a.menu != nil || words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        .accessibilityLabel("Send")
        .accessibilityIdentifier("chat send")
      }
      if let problem = dictation.problem {
        Text(problem).font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity, alignment: .leading)
          .accessibilityIdentifier("chat mic problem")
      }
    }
    .padding()
    .background(.bar)
  }

  /// The commands for the text after a "/", before the first space.
  var matches: [Command] {
    guard words.hasPrefix("/"), !words.contains(" ") else { return [] }
    return commands.filter { $0.name.lowercased().hasPrefix(words.lowercased()) }
  }

  /// Sends your words, or a saved reply. Your words come back into the field when they did not go out. A saved reply does not go into
  /// the field: a tap sends it again.
  func send(_ a: Agent, _ words: String, saved: Bool) async {
    let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, !busy else { return }
    busy = true
    pending = text
    if !saved { self.words = "" }
    if !(await computer.say(a, text)) {
      pending = nil
      if !saved { self.words = text }
    }
    busy = false
  }
}

/// One message of the chat.
struct Bubble: View {
  let step: Agent.Step?
  let label: String
  var text: String?

  var mine: Bool { step == nil || step?.kind == "user" }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(mine ? "You" : label).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
      if step?.kind == "screen" {
        if let cmd = step?.cmd { Text(cmd) }
        if let t = step?.text, !t.isEmpty {
          Text(t).font(.system(.footnote, design: .monospaced)).padding(8).frame(maxWidth: .infinity, alignment: .leading)
            .background(.quaternary, in: .rect(cornerRadius: 8))
        }
      } else {
        Text(StepView.markdown(text ?? step?.text ?? "")).textSelection(.enabled)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(12)
    .background(mine ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.08), in: .rect(cornerRadius: 14))
  }
}
