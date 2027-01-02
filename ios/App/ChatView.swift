import AVFoundation
import PhotosUI
import SwiftUI
import TokTokKit
import UniformTypeIdentifiers

/// The chat of one agent: your messages, its answers and its windows, as on the web page. Your message goes to its terminal.
struct ChatView: View {
  let key: String
  @Environment(Computer.self) private var computer
  @Environment(\.dismiss) private var dismiss
  @State private var words = ""
  /// Your last message, until it shows in the session.
  @State private var pending: Pending?
  /// The photo or the file for your next message.
  @State private var held: Held?
  /// The phone makes a picture smaller, or loads the picture of the agent.
  @State private var making = false
  @State private var picking = false
  @State private var pick: PhotosPickerItem?
  @State private var shooting = false
  @State private var filing = false
  @State private var drawing: Drawing?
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
    .photosPicker(isPresented: $picking, selection: $pick, matching: .images)
    .onChange(of: pick) { _, item in
      guard let item else { return }
      pick = nil
      Task { await take(item) }
    }
    .fullScreenCover(isPresented: $shooting) {
      CameraView { shot in
        shooting = false
        if let shot { Task { await hold(shot: shot) } }
      }
      .ignoresSafeArea()
    }
    .fileImporter(isPresented: $filing, allowedContentTypes: [.item]) { result in
      if case .success(let url) = result { Task { await hold(file: url) } }
    }
    .fullScreenCover(item: $drawing) { d in
      DrawView(image: d.image) { jpeg in held = Held(extra: .photo(jpeg), preview: UIImage(data: jpeg), name: nil) }
    }
  }

  func list(_ a: Agent) -> some View {
    ScrollViewReader { reader in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 14) {
          // Each step keeps its number, also when the oldest ones leave the list.
          ForEach(a.talk, id: \.n) { s in
            // A photo loads after the list moved to its end, and it pushes the words of the last message down.
            Bubble(step: s, key: a.key, label: a.label) { if s.n == a.talk.last?.n { reader.scrollTo("end") } }
          }
          if let p = waiting(a) { Bubble(step: nil, key: a.key, label: a.label, text: p.text, preview: p.preview, file: p.file).opacity(0.5) }
          Color.clear.frame(height: 1).id("end")
        }
        .padding()
      }
      .onAppear { reader.scrollTo("end") }
      .onChange(of: a.talk.count) { withAnimation { reader.scrollTo("end") } }
      // The session shows your message now, so the copy goes away for good.
      .onChange(of: a.steps.last?.n) { if pending != nil && waiting(a) == nil { pending = nil } }
      .onChange(of: pending) { reader.scrollTo("end") }
      .safeAreaInset(edge: .bottom) { composer(a) }
    }
  }

  /// Your message, while the session does not show it yet: until a new message of yours comes after the steps that were there when you
  /// sent it. Each agent writes a message with a photo in its own way, so the words need not be the same. A `/` command comes back as a
  /// window, with the command as its cmd.
  func waiting(_ a: Agent) -> Pending? {
    guard let p = pending else { return nil }
    return a.talk.contains { $0.n > p.after && ($0.kind == "user" || $0.cmd == p.text) } ? nil : p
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
      if matches.isEmpty && (!computer.settings.savedReplies.isEmpty || a.lastPicture != nil) {
        ScrollView(.horizontal) {
          HStack(spacing: 8) {
            // The last picture of the agent, for example a screenshot: you draw on it, and it goes back with your message.
            if let shot = a.lastPicture {
              Button("Draw on its picture") { Task { await drawOn(a, shot) } }
                .buttonStyle(.bordered)
                .font(.footnote)
                .accessibilityIdentifier("chat draw its picture")
            }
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
        .disabled(busy || a.menu != nil || dictation.listening || making)
      }
      if making {
        Label("The phone makes the picture ready…", systemImage: "hourglass").font(.footnote).foregroundStyle(.secondary)
      } else if let h = held {
        heldRow(h)
      }
      HStack(alignment: .bottom, spacing: 10) {
        Menu {
          Button("Photo library", systemImage: "photo.on.rectangle") { picking = true }
          // The same test as the scan: the simulator says that the picker has a camera, but it has no camera device.
          if UIImagePickerController.isSourceTypeAvailable(.camera) && AVCaptureDevice.default(for: .video) != nil {
            Button("Take a photo", systemImage: "camera") { shooting = true }
          }
          Button("File", systemImage: "doc") { filing = true }
        } label: {
          Image(systemName: "plus.circle").font(.title)
        }
        .disabled(busy || a.menu != nil || dictation.listening || making)
        .accessibilityLabel("Add a picture or a file")
        .accessibilityIdentifier("chat add")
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
        .disabled(busy || dictation.listening || a.menu != nil || making || (held == nil && words.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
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

  /// The photo or the file for your next message, with a button to draw on a photo and one to remove it.
  func heldRow(_ h: Held) -> some View {
    HStack(spacing: 12) {
      if let p = h.preview {
        Image(uiImage: p).resizable().scaledToFill().frame(width: 56, height: 56).clipShape(.rect(cornerRadius: 8))
          .accessibilityLabel("Your picture")
          .accessibilityIdentifier("chat held")
        Button {
          if case .photo(let data) = h.extra {
            Task {
              if let image = await Task.detached(priority: .userInitiated, operation: { Picture.image(data) }).value { drawing = Drawing(image: image) }
            }
          }
        } label: {
          Label("Draw", systemImage: "pencil.tip.crop.circle")
        }
        .accessibilityLabel("Draw on the picture")
        .accessibilityIdentifier("chat draw")
      } else {
        Label(h.name ?? "File", systemImage: "doc").font(.footnote).lineLimit(1).accessibilityIdentifier("chat held")
      }
      Spacer()
      Button {
        held = nil
      } label: {
        Image(systemName: "xmark.circle.fill").font(.title2).foregroundStyle(.secondary)
      }
      .accessibilityLabel(h.preview == nil ? "Remove the file" : "Remove the picture")
      .accessibilityIdentifier("chat remove")
    }
    .disabled(busy)
  }

  /// A photo of the library.
  func take(_ item: PhotosPickerItem) async {
    making = true
    let data = try? await item.loadTransferable(type: Data.self)
    making = false
    if let data { await hold(photo: data) } else { computer.note = "The phone cannot read this picture." }
  }

  /// Makes the picture smaller, as the web page does, and keeps it for the next message.
  func hold(photo data: Data) async {
    await keep { Picture.jpeg(data) }
  }

  /// A photo of the camera. UIKit gives it as a picture, and it becomes a JPEG away from the screen.
  func hold(shot: UIImage) async {
    await keep { shot.jpegData(compressionQuality: 0.95).flatMap { Picture.jpeg($0) } }
  }

  /// Makes the JPEG away from the screen, and keeps it for the next message.
  func keep(_ make: @escaping @Sendable () -> Data?) async {
    making = true
    let jpeg = await Task.detached(priority: .userInitiated, operation: make).value
    making = false
    guard let jpeg else {
      computer.note = "This is not a picture that TokTok can send."
      return
    }
    held = Held(extra: .photo(jpeg), preview: UIImage(data: jpeg), name: nil)
  }

  /// What a file of the Files app becomes: a smaller picture, or the file as it is, as on the web page.
  enum Taken: Sendable {
    case photo(Data)
    case file(Data)
    case tooLarge
  }

  /// A file of the Files app. A picture of any size becomes smaller. Any other file goes out as it is, with up to 10 MB.
  func hold(file url: URL) async {
    making = true
    let taken = await Task.detached(priority: .userInitiated) { () -> Taken in
      let own = url.startAccessingSecurityScopedResource()
      defer { if own { url.stopAccessingSecurityScopedResource() } }
      if UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true, let jpeg = Picture.jpeg(file: url) { return .photo(jpeg) }
      let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
      guard size <= TokTokKit.Link.Extra.mostFile, let data = try? Data(contentsOf: url), !data.isEmpty, data.count <= TokTokKit.Link.Extra.mostFile
      else { return .tooLarge }
      return .file(data)
    }.value
    making = false
    switch taken {
    case .photo(let jpeg): held = Held(extra: .photo(jpeg), preview: UIImage(data: jpeg), name: nil)
    case .file(let data): held = Held(extra: .file(name: url.lastPathComponent, data: data), preview: nil, name: url.lastPathComponent)
    case .tooLarge: computer.note = "TokTok can send a file with up to 10 MB, and not an empty one."
    }
  }

  /// Loads the picture of the agent, keeps it for your message, and opens it to draw on.
  func drawOn(_ a: Agent, _ shot: Agent.Step) async {
    making = true
    let jpeg = await computer.pictureToDraw(a.key, shot)
    let image = await Task.detached(priority: .userInitiated) { jpeg.flatMap { Picture.image($0) } }.value
    making = false
    guard let jpeg, let image else {
      computer.note = "TokTok cannot load this picture now."
      return
    }
    held = Held(extra: .photo(jpeg), preview: UIImage(data: jpeg), name: nil)
    drawing = Drawing(image: image)
  }

  /// Sends your words, or a saved reply, with the photo or the file, as on the web page. What did not go out comes back. A saved reply
  /// does not go into the field: a tap sends it again.
  func send(_ a: Agent, _ words: String, saved: Bool) async {
    let text = words.trimmingCharacters(in: .whitespacesAndNewlines)
    let extra = held
    guard !text.isEmpty || extra != nil, !busy else { return }
    busy = true
    // The words that TokTok types when there are none, as on the web page.
    let shown = !text.isEmpty ? text : extra?.preview == nil ? "Look at this file." : "Look at this picture."
    pending = Pending(text: shown, preview: extra?.preview, file: extra?.name, after: a.steps.map(\.n).max() ?? -1)
    if !saved { self.words = "" }
    held = nil
    if !(await computer.say(a, text, with: extra?.extra)) {
      pending = nil
      if !saved { self.words = text }
      held = extra
    }
    busy = false
  }
}

/// A photo or a file for your next message.
struct Held: Equatable {
  var extra: TokTokKit.Link.Extra
  /// A small copy of the photo, or nil for a file.
  var preview: UIImage?
  var name: String?
}

/// Your last message, until it shows in the session. after: the last step before it.
struct Pending: Equatable {
  var text: String
  var preview: UIImage?
  var file: String?
  var after: Int
}

/// One message of the chat.
struct Bubble: View {
  let step: Agent.Step?
  let key: String
  let label: String
  var text: String?
  /// Your photo or the name of your file, while it goes out.
  var preview: UIImage?
  var file: String?
  /// After the photo of the step loaded.
  var loaded: () -> Void = {}

  var mine: Bool { step == nil || step?.kind == "user" }

  /// A file that you sent, in the words that TokTok typed: its name says enough, as on the web page (`FILE` in `public/app.js`).
  static let sentFile = /\n*^File: \/.*\/?files\/\d+-[\da-f]{8}\/([^\/\n]+)$/.anchorsMatchLineEndings()

  var body: some View {
    let words = text ?? step?.text ?? ""
    let sent = words.firstMatch(of: Self.sentFile)
    VStack(alignment: .leading, spacing: 4) {
      Text(mine ? "You" : label).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
      if let preview {
        Shown(image: preview, id: "chat sending")
      } else if let step, step.kind == "user", step.photo {
        // Only your own photos, as on the web page. The agent's pictures are in Draw on its picture.
        StepPicture(key: key, step: step, loaded: loaded)
      }
      if step?.kind == "screen" {
        if let cmd = step?.cmd { Text(cmd) }
        if let t = step?.text, !t.isEmpty {
          Text(t).font(.system(.footnote, design: .monospaced)).padding(8).frame(maxWidth: .infinity, alignment: .leading)
            .background(.quaternary, in: .rect(cornerRadius: 8))
        }
      } else {
        let rest = sent.map { words.replacingCharacters(in: $0.range, with: "").trimmingCharacters(in: .whitespacesAndNewlines) } ?? words
        if !rest.isEmpty { Text(StepView.markdown(rest)).textSelection(.enabled) }
        if let name = file ?? sent.map({ String($0.output.1) }) {
          Label(name, systemImage: "doc").font(.footnote).padding(8).background(.quaternary, in: .rect(cornerRadius: 8))
            .accessibilityIdentifier("chat file")
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(12)
    .background(mine ? Color.accentColor.opacity(0.12) : Color.secondary.opacity(0.08), in: .rect(cornerRadius: 14))
  }
}

/// Your photo in a step, which the app loads from the computer.
struct StepPicture: View {
  let key: String
  let step: Agent.Step
  let loaded: () -> Void
  @Environment(Computer.self) private var computer
  @State private var image: UIImage?
  @State private var tried = false

  var body: some View {
    Group {
      if let image {
        Shown(image: image, id: "chat picture")
      } else if tried {
        Label("TokTok cannot load this picture now.", systemImage: "photo").font(.footnote).foregroundStyle(.secondary)
      } else {
        ProgressView().frame(height: 60)
      }
    }
    .task(id: "\(key) \(step.n) \(step.t ?? 0)") {
      tried = false
      let small = await computer.picture(key, step)
      // The row left the screen. It loads again when it comes back.
      if Task.isCancelled { return }
      image = small
      tried = true
      // The list knows the new height only after the next layout.
      try? await Task.sleep(for: .milliseconds(50))
      // A row that left the screen does not move the list: you read further up.
      if image != nil && !Task.isCancelled { loaded() }
    }
  }
}

/// Your photo in the chat. id: "chat sending" while it goes out, "chat picture" when it came back from the computer.
struct Shown: View {
  let image: UIImage
  let id: String

  var body: some View {
    Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 240).clipShape(.rect(cornerRadius: 10))
      .accessibilityLabel("Your picture")
      .accessibilityIdentifier(id)
  }
}
