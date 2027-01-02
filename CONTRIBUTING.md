# How to help

Thank you. Bug reports, fixes and new agents are welcome.

## Report a bug

[Open an issue](https://github.com/volkancirik/toktok/issues). Tell us:

- which agent and which version
- which terminal: iTerm2 or tmux
- what you did, what you saw, and what you wanted to see

Remove private text before you post a screen.

## Change the code

```sh
git clone https://github.com/volkancirik/toktok
cd toktok
npm test
node bin/toktok.js --demo
```

TokTok uses no packages when it runs. Please keep it that way. Only the linter is a package, and users do not get it.

Send your change as a pull request. Nobody can push to `main` directly. GitHub runs these checks, and you can run them first:

| Command | What it checks |
| --- | --- |
| `npm install && npm run lint` | unknown names, unused code |
| `npm test` | the rules of TokTok, with a real tmux |
| `npm run test:cover` | the tests, and how much of the code they reach. Less than 88% of the lines fails |
| `npm run test:package` | installs TokTok in a new folder, and runs the command |
| `npm run test:page` | uses the page in Chrome, as a computer and as a phone |
| `npm run test:ios-app` | the iPhone app: the format of the Swift code, the tests of the shared code, and the app on an iPhone simulator with the [Maestro](https://maestro.dev) flows of `ios/maestro`, and of `ios/maestro/large` with the largest letters of the phone. The app pairs with a demo computer of the check, and the check then asks that computer what it got. It needs a Mac with Xcode, `xcodegen` and Maestro. GitHub does not run it, so run it before you push a change in `ios/` |
| `npm run test:android-app` | the Android app: the tests of the shared code, Android Lint, the build, and the app on an Android emulator with the [Maestro](https://maestro.dev) flows of `android/maestro`, and of `android/maestro/large` with large letters. As in the check of the iPhone app, the app pairs with a demo computer, and the check then asks that computer what it got. It needs Java 17 or later, the Android SDK with an emulator, and Maestro. Set `TOKTOK_AVD` to the name of the emulator (the default is `toktok-check`). `-- --kit` runs only the tests of the shared code, which need no Android SDK. GitHub does not run it, so run it before you push a change in `android/` |
| `npm run test:android` | the page in Chrome on an Android emulator, with the [Maestro](https://maestro.dev) flows of `ci/android`. Part 1: turn on the notifications, then Approve and Refuse in a notification. Part 2, by touch and with the keyboard of the phone: type in the full terminal, also in a turned phone, give your own answer to a question, and write in the chat. Between the flows, it makes sure that the keyboard does not cover the text box. It needs the Android SDK with an emulator, and Maestro. Set `TOKTOK_AVD` to the name of the emulator (the default is `toktok-check`), and `ONLY=notifications` or `ONLY=touch` to run one part. It clears Chrome on that emulator and turns it, so use one for tests only. GitHub does not run it, so run it before you push a change in `public/sw.js`, in the buttons of a notification, or in the phone page |

GitHub also looks for keys and private text in all commits, and for unsafe code (CodeQL). The repo is public, so these checks cost nothing. The Mac job runs only for a pull request, because each account gets only 5 macOS runners at a time.

Chrome is not an iPhone. If you change how the page works on a phone, also run `npm run test:iphone` on a Mac with Xcode and `xcodegen` (`brew install xcodegen`). It opens the demo in Safari on an iPhone simulator, named `toktok-check`. It taps, types with the keyboard of the phone, and turns the phone. It keeps pictures of the screen, and a test that fails also leaves a picture of the moment it failed (`failed-<test>.png`). The check says where the pictures are. GitHub does not run this check, because it needs a Mac for 5 minutes.

| Folder | What is in it |
| --- | --- |
| `bin/` | the `toktok` command |
| `src/` | finds the agents, reads their logs and screens, types the answers |
| `public/` | the page |
| `test/` | the tests. A test makes a temp folder with `temp()` of `ci/temp.js`, which removes it when the test file ends |
| `ci/` | the checks that need an installed package, a browser or a phone. `node ci/prices.js` gets the new list prices of the models |
| `ios/` | the iPhone app. `ios/Kit` is the code that the app and its extensions share |
| `android/` | the Android app. `android/kit` is the code that does not need Android |
| `test/vectors/` | cases that the server and each app must agree on, such as the signature of a request |

### The iPhone app

The app is in SwiftUI, for iOS 18 or later. Git keeps `ios/project.yml`, not the Xcode project. To work in Xcode:

```sh
brew install xcodegen
xcodegen --spec ios/project.yml
open ios/TokTok.xcodeproj
```

The simulator needs no Apple account: the check signs the app ad-hoc on this Mac, because iOS keeps the key in the keychain only for an app with a signature. A real iPhone needs your team ID in `ios/Local.xcconfig` (see [The Apple account](#the-apple-account)).

### The Android app

The app is in Kotlin and Jetpack Compose, for Android 10 (API 29) or later. Open the folder `android/` in Android Studio, or build it with `./gradlew` in that folder. [docs/android.md](docs/android.md) tells what it does, and how it keeps the link.

The files of the build are in the repo: the Gradle wrapper, with the checksum of Gradle, and the versions of all libraries. A file with keys, such as `google-services.json` or a keystore, stays out of git (`android/.gitignore`).

## The iPhone app

The plan for the iPhone app, and version 1 of the API that it uses, are in [docs/ios.md](docs/ios.md). An address under `/api/v1/` keeps its fields and what it does. If you change one of them, keep the old way too, or make version 2.

"Try the demo" in the apps uses the agents of `src/demo.js`, from the files `ios/Kit/Sources/TokTokKit/DemoAgents.swift` and `android/kit/src/main/resources/toktok/demo-agents.json`. After a change of `src/demo.js`, run `node ci/app-demo.js` to make both files again. A test fails until you do.

## Add an agent

1. Add one entry in `src/kinds.js`.
2. If the agent writes a log, add a reader in `src/logs/`.
3. Copy a real screen of its menu into `test/screen.test.js`, and add a test for it.

If an agent changes its menu, add the new screen to the tests first. The windows of commands such as `/usage` are in `test/windows.json`.

If an agent gets a new command, add it to `src/commands.json`.

## Words

Write short sentences and simple words in the page and in the docs. We follow [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org).

## Keep private data out

The repo is public. A commit stays in it, also after you remove the line later. Turn on the git hooks one time:

```sh
npm run hooks
```

| Hook | What it checks |
| --- | --- |
| `pre-commit` | the new lines and files: keys, home folders, email addresses, names of machines, IDs of the Apple account. Also lint errors |
| `commit-msg` | the message: private text, and plain words |
| `pre-push` | the branch name, and the authors, messages and new lines of each new commit |

The hooks use the rules in `.gitleaks.toml`, which GitHub uses too. Put the words that only you know, such as the names of your other projects, in `~/.config/toktok/private-words`: one regex on each line. That file is never in the repo. If [gitleaks](https://github.com/gitleaks/gitleaks) is on your computer, the hooks also run all of its rules.

Check the text of a pull request before you send it: `node ci/private.js pr.md`.

### The Apple account

The iPhone app needs an Apple developer account. No data of that account goes into the repo:

| What | Where it lives |
| --- | --- |
| team ID | `ios/Local.xcconfig`, which git ignores. In the files of the repo, write `$(DEVELOPMENT_TEAM)` and `$(AppIdentifierPrefix)` |
| signing certificates and profiles | the keychain of the Mac. Xcode makes them |
| App Store Connect key (`.p8`), its key ID and issuer ID | `~/.appstoreconnect/private_keys/` and the keychain |
| push key of Apple (`.p8`) | a secret of the relay, set with `wrangler secret put` |
| Cloudflare account ID | the `CLOUDFLARE_ACCOUNT_ID` variable |
| Apple ID, phone number, address | App Store Connect only |
| pictures for the App Store | the demo only (`--demo`), never your own agents |
