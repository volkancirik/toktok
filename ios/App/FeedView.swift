import SwiftUI
import TokTokKit

/// The feed: one agent on the screen at a time, in the order of need. Swipe up for the next one.
struct FeedView: View {
  @Environment(Computer.self) private var computer
  /// The card on the screen, and the cards that you saw. They keep their places when the order of need changes.
  @State private var current: String?
  @State private var seen: [String] = []
  @State private var own: Own?

  /// The option "Type something else" of a menu: your own words go into the field of the menu.
  struct Own: Identifiable {
    let agent: Agent
    let index: Int
    var id: String { "\(agent.key) \(index)" }
  }

  var body: some View {
    VStack(spacing: 0) {
      bar
      if computer.agents.isEmpty {
        empty
      } else {
        // A page is as high as the whole scroll view, down to the bottom of the screen. Else the next card shows under the last one.
        // Each card keeps out of the strip of the home bar.
        GeometryReader { outer in
          let bottom = outer.safeAreaInsets.bottom
          ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
              ForEach(Feed.order(seen: seen, computer.agents)) { a in
                CardView(agent: a, choose: { choose(a, $0) }, reply: { r in Task { await computer.reply(a, r) } })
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
          .onChange(of: computer.agents.first?.key, initial: true) { if current == nil { see(computer.agents.first?.key) } }
        }
      }
    }
    .overlay(alignment: .bottom) { note }
    .sheet(item: $own) { o in OwnAnswer(own: o) }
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
        Button("Forget this computer", role: .destructive) { computer.forget() }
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
    case .live: "Live"
    case .away(let words), .stopped(let words): words
    }
  }

  @ViewBuilder var empty: some View {
    Spacer()
    if case .stopped = computer.line {
      Button("Pair again") { computer.forget() }.buttonStyle(.borderedProminent)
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

/// One agent: why it is here, what it asks, and who it is.
struct CardView: View {
  let agent: Agent
  let choose: (Int) -> Void
  let reply: (Agent.Reply) -> Void
  @Environment(\.colorScheme) private var scheme

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      Text(agent.why).font(.subheadline).foregroundStyle(.secondary)
      if let menu = agent.menu {
        Text(menu.title).font(.title3.weight(.semibold))
        if let command = menu.command {
          Text(command).font(.system(.title2, design: .monospaced).weight(.semibold)).textSelection(.enabled)
        }
        Spacer(minLength: 0)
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
        Text(agent.title).font(.title2.weight(.semibold))
        if let error = agent.error { Text(error).foregroundStyle(.red) }
        Spacer(minLength: 0)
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
      VStack(alignment: .leading, spacing: 4) {
        HStack(alignment: .firstTextBaseline) {
          Text(agent.label).font(.headline)
          Text(agent.folder).foregroundStyle(.secondary)
        }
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
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("card \(agent.key)")
  }

  var frame: CGFloat {
    switch agent.group {
    case .waiting, .trouble: 4
    case .working: 1.5
    case .done: 0
    }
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
