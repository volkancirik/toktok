import AVFoundation
import Speech
import SwiftUI
import TokTokKit

/// What hears you: speech to text on the phone, or in a test build the words of the launch argument `speech`.
@MainActor protocol Ears: AnyObject {
  /// Starts to listen. `heard` gets all the words so far, again and again. `done` comes one time: nil when all went well, else the words of the problem.
  func start(heard: @escaping @MainActor (String) -> Void, done: @escaping @MainActor (String?) -> Void) async
  /// Stops to listen. The last words still come, then `done`.
  func stop()
}

/// The mic button of the chat. Speech to text runs on the phone only: no sound and no words go to Apple or to another place.
@MainActor @Observable final class Dictation {
  private(set) var listening = false
  /// The words of the last problem, until the next start.
  private(set) var problem: String?
  @ObservationIgnored private let ears: any Ears
  @ObservationIgnored private var limit: Task<Void, Never>?

  init(ears: (any Ears)? = nil) { self.ears = ears ?? Self.defaultEars() }

  static func defaultEars() -> any Ears {
    #if DEBUG
      if let words = UserDefaults.standard.string(forKey: "speech"), !words.isEmpty { return TestEars(words) }
    #endif
    return PhoneEars.shared
  }

  func start(_ heard: @escaping @MainActor (String) -> Void) {
    guard !listening else { return }
    listening = true
    problem = nil
    // The phone stops one request after about a minute. TokTok stops it first, with the words so far.
    limit = Task { [weak self] in
      try? await Task.sleep(for: Spoken.most)
      if !Task.isCancelled { self?.stop() }
    }
    Task {
      await ears.start(heard: heard) { [weak self] p in
        self?.listening = false
        self?.problem = p
        self?.limit?.cancel()
      }
    }
  }

  func stop() { if listening { ears.stop() } }
}

/// Speech to text of iOS, only on the phone (`requiresOnDeviceRecognition`).
/// The app has one, because it has one audio session: a late end of the last chat cannot stop the mic of the next one.
@MainActor final class PhoneEars: Ears {
  static let shared = PhoneEars()
  private var recognizer: SFSpeechRecognizer?
  private var engine: AVAudioEngine?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var job: SFSpeechRecognitionTask?
  private var calls: (any NSObjectProtocol)?
  private var done: (@MainActor (String?) -> Void)?
  private var stopped = false
  private var heardSome = false
  /// Each start has its own number. What comes late from the last one does nothing to this one.
  private var run = 0

  func start(heard: @escaping @MainActor (String) -> Void, done: @escaping @MainActor (String?) -> Void) async {
    finish(nil)
    run += 1
    let mine = run
    stopped = false
    heardSome = false
    self.done = done
    let allowed = await Self.allowed()
    // While iOS asked you, the mic can have stopped, or a new start came.
    guard run == mine, self.done != nil else { return }
    guard allowed else { return finish("TokTok may not use the mic or speech to text. Turn them on in Settings, under TokTok.") }
    guard let recognizer = SFSpeechRecognizer() else {
      return finish("Speech to text on this phone does not know your language. Use the mic of the keyboard.")
    }
    guard recognizer.isAvailable else {
      return finish("Speech to text does not work on this phone now. Check that Dictation is on: Settings, General, Keyboard.")
    }
    guard recognizer.supportsOnDeviceRecognition else {
      return finish(
        "Speech to text on this phone needs the internet for your language, and TokTok sends no sound away. Use the mic of the keyboard.")
    }
    if stopped { return finish(nil) }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    let engine = AVAudioEngine()
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.record, mode: .measurement, options: .duckOthers)
      try session.setActive(true, options: .notifyOthersOnDeactivation)
      let input = engine.inputNode
      let format = input.outputFormat(forBus: 0)
      // Without a mic (another app has it) the format is empty, and a tap with it stops the app.
      guard format.sampleRate > 0, format.channelCount > 0 else { return finish("The mic does not work now. Try again.") }
      // The mic gives its sound on its own thread, so this closure must not belong to the main actor. The request takes the sound there.
      nonisolated(unsafe) let sound = request
      input.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in sound.append(buffer) }
      engine.prepare()
      try engine.start()
    } catch {
      return finish("The mic does not work now. Try again.")
    }
    (self.recognizer, self.engine, self.request) = (recognizer, engine, request)
    // A call or Siri takes the mic. Then TokTok stops, with the words so far.
    calls = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) {
      [weak self] _ in Task { @MainActor in if self?.run == mine { self?.stop() } }
    }
    job = recognizer.recognitionTask(with: request) { @Sendable [weak self] result, error in
      let text = result?.bestTranscription.formattedString
      let last = (result?.isFinal ?? false) || error != nil
      Task { @MainActor in
        guard let self, self.run == mine, self.done != nil else { return }
        if let text, !text.isEmpty {
          self.heardSome = true
          heard(text)
        }
        if last { self.finish(self.heardSome || self.stopped ? nil : "TokTok heard no words. Tap the mic and speak again.") }
      }
    }
  }

  func stop() {
    guard done != nil else { return }
    stopped = true
    engine?.stop()
    engine?.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    // The last words come soon after the end of the sound. If they do not come, the mic still closes.
    let mine = run
    Task { [weak self] in
      try? await Task.sleep(for: .seconds(3))
      if self?.run == mine { self?.finish(nil) }
    }
  }

  private func finish(_ problem: String?) {
    if let calls { NotificationCenter.default.removeObserver(calls) }
    let open = engine != nil
    engine?.stop()
    engine?.inputNode.removeTap(onBus: 0)
    request?.endAudio()
    job?.cancel()
    (recognizer, engine, request, job, calls) = (nil, nil, nil, nil, nil)
    if open { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    guard let done else { return }
    self.done = nil
    done(problem)
  }

  static func allowed() async -> Bool {
    // iOS can answer on another thread, so these closures must not belong to the main actor.
    let speech = await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { @Sendable s in c.resume(returning: s) } }
    guard speech == .authorized else { return false }
    return await AVAudioApplication.requestRecordPermission()
  }
}

#if DEBUG
  /// The words of the launch argument `speech`, in two parts, as the phone gives them while you speak. Only in a test build.
  /// As on the phone, the words stay until you tap Stop.
  @MainActor final class TestEars: Ears {
    let words: String
    private var done: (@MainActor (String?) -> Void)?
    init(_ words: String) { self.words = words }

    func start(heard: @escaping @MainActor (String) -> Void, done: @escaping @MainActor (String?) -> Void) async {
      self.done = done
      try? await Task.sleep(for: .milliseconds(400))
      heard(String(words.prefix(words.count / 2)))
      try? await Task.sleep(for: .milliseconds(400))
      heard(words)
    }

    func stop() {
      let end = done
      done = nil
      end?(nil)
    }
  }
#endif
