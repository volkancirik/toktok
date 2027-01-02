# TokTok for Android

This is the Android app, in `android/`. It is not in Google Play yet: this first build is for the closed test of Google Play. It pairs with the link of `toktok phone`, when you paste it or type it. It talks to the computer with TLS in the Wi-Fi, and over Tailscale. It shows the feed in the order of need. Before you approve, a card shows what the command deletes, or the lines of the change. It sends your answers, also your own words for "Type something else". "Try the demo" shows made-up agents that react to your taps, with no computer.

The app uses the same API as the iPhone app. [docs/ios.md](ios.md) tells how the pairing, the signed requests and the live events work.

Next: the scan of the QR code, the search for the computer in the Wi-Fi (Bonjour), the buttons of a card (heart, snooze, stop, pin, share), the chat, photos and files, the screens of the page, and the notifications.

## The parts

- `android/kit` is the code that does not need Android, in plain Kotlin: the link of `toktok phone`, the signatures, the requests and the live events, the feed, and the demo. Its tests run the cases of `test/vectors`, as the tests of the server and of the iPhone app do. They need Java 17, and no Android SDK.
- `android/app` is the app, with Jetpack Compose, for Android 10 (API 29) or later.
- `android/maestro` has the [Maestro](https://maestro.dev) flows of the app. `android/maestro/large` runs with the letters of the phone at 1.5 times their size.

## The link and the network

- The app keeps the link in a file that a key of the Android Keystore encrypts (AES-GCM). The key never leaves the phone. Android makes no backup of the file and does not copy it to a new phone: pair the new phone with its own code.
- The app asks only for the permission to use the network.
- The app talks only to your computer: an address in your own network, in Tailscale, or `localhost`. It refuses each other address before a request goes out. It uses no proxy and follows no redirect.
- With the fingerprint of the link (`tls=`), the app uses TLS, and trusts only the certificate with that fingerprint. It sends nothing to another one.
- With an `https` address of Tailscale, the app trusts the certificates of the system, never ones that a user added.
- Plain `http` is only for a link without the fingerprint: a `100.x` address of Tailscale, where Tailscale encrypts the traffic, or an old link.

## Build and test

```sh
cd android
./gradlew :kit:test            # the shared code. It needs Java 17 or later
./gradlew :app:assembleDebug   # the app. It needs the Android SDK (ANDROID_HOME)
```

`npm run test:android-app` runs the whole check: the tests of the shared code, Android Lint, the build, and the Maestro flows on an Android emulator. The flows test the build that ships, after R8 made it small, with the debug key (the build type `check`). The app pairs with a demo computer of the check, and the check then asks that computer what it got.
