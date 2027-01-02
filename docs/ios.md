# TokTok for iPhone: the design

This is the plan for an iPhone app in the App Store. The server part of this plan (version 1 of the API) is in TokTok now. The app is not in the App Store yet. Today it pairs with a scan of the QR code of `toktok phone`, or with its link, talks to the computer with TLS also in the Wi-Fi, finds the computer again in the Wi-Fi after the router gave it a new address, and shows the feed with the last steps of each agent. Before you approve, a card shows what the command deletes, or the lines of the change. It sends answers, hearts, snoozes, pins and stops, and it has the chat with the `/` commands, the saved replies of the computer, and a mic button. The mic makes your words text on the phone only (`requiresOnDeviceRecognition`): no sound goes to Apple. If the phone cannot do this for your language, the app says so, and the mic of the keyboard still works. The **+** button of the chat sends a photo of the library or of the camera, or any file up to 10 MB. As the page does, the app makes a photo small (at most 2000 pixels on its longest side) and makes a new JPEG, so the place and the time that the camera wrote do not go with it. You can draw on the photo, or on the last picture of the agent with **Draw on its picture**. The **More** menu of a card opens the screens of the TokTok page for that agent: full terminal, all changes, files, running app, go back and when it finishes. The menu of the top bar opens limits, settings, search and projects. The app shows the page in a web view that keeps no data after you close it and trusts only the certificate of the link. An old link for plain `http` in the Wi-Fi has no certificate, so the app does not show these screens with it. Pair again with the code of `toktok phone`. A tap on an agent in the page shows its card in the app.

## The parts

```
TokTok on your computer ──── signed requests and live events, with TLS (Wi-Fi or Tailscale) ────▶ the app
        │
        └── encrypted message (Web Push) ──▶ relay ──▶ Apple (APNs) ──▶ notification extension on the iPhone
```

- **TokTok on your computer** keeps all the data. Nothing changes for the page.
- **The app** is one more client, like the page on a phone. It is made with SwiftUI, for iOS 18 or later.
  - Native screens: the feed, the answers, the chat with photos and `/` commands, and the notifications.
  - Other screens (changes, files, the terminal, limits, cost, search, the settings of the computer) open the TokTok page inside the app, with the same key.
- **The notification extension** opens each encrypted message on the iPhone.
- **The relay** is a small server that sends the messages to Apple. It cannot read them.
- No account, no analytics. The app sends no data to us.

## Pairing

1. `toktok phone` shows a QR code. It holds `http://<address>:<port>/#k=<id>.<key>&tls=<fingerprint>`, or an `https` address without `tls` when Tailscale gives certificates.
   - `id`: 8 hex characters. `key`: 32 hex characters.
   - `tls`: the SHA-256 of the own certificate of TokTok, 64 hex characters. A browser does not use it.
2. The app scans the code with its own camera view. It keeps the address, the id and the key in the keychain, in a group that the notification extension can also read while the phone is locked.
3. The first signed request makes the key work for good. A code that nobody uses ends after 10 minutes.
4. The phone shows in the Settings of TokTok, under "Phones with access". Remove it there and its key stops at once. "New key" stops all phones.

How the app reaches the computer:

- **The same Wi-Fi:** TLS to the local address and port of the link. The port of the page speaks both: plain `http` for a browser, and TLS for the app. The app trusts only the certificate with the fingerprint of the link, and sends nothing to another one. So other people in the Wi-Fi cannot read or change what goes between the app and the computer. The app needs `NSAllowsLocalNetworking` and `NSLocalNetworkUsageDescription` in `Info.plist`. iOS asks you one time.
- **A new address in the Wi-Fi:** the router can give your computer another number, for example after a restart. While phone access is on in a Wi-Fi, TokTok announces itself there with Bonjour: the type `_toktok._tcp`, the address and the port where it listens, and the first 16 characters of the fingerprint. On a Mac, `dns-sd` does this, only on the interface of that Wi-Fi. On Linux, `avahi-publish` does it, if it is there, in each network where avahi runs. The announcement ends with TokTok, also after Ctrl+C or a crash. When your computer does not answer at its address, or another machine answers there, the app looks for the announcement for 5 seconds, at most one time in 30 seconds. It tries at most 3 of the addresses that it finds. It moves to one only after the computer there showed the certificate of the link and the proof of the key, and keeps the new address in the keychain. So a false announcement gets nothing. Before the app says "Pair the phone again" because another machine answers at the address, it looks one time. A link without a fingerprint and a Tailscale address do not use the search: over Tailscale the address stays the same, and TokTok announces nothing there. The app needs `NSBonjourServices` with `_toktok._tcp` in `Info.plist`.
- **Tailscale:** the Tailscale app on the iPhone. With "HTTPS Certificates" on in Tailscale, the address is `https://<name>.<tailnet>.ts.net:<port>`, with the certificate of Tailscale. Else it is the `100.x` address, with TLS and the fingerprint as in the Wi-Fi.
- **The certificate:** TokTok makes it one time, with a P-256 key, and keeps it in `tls.json` in its home folder (`~/.toktok`), which only you can read. It is good for 20 years. When the file is gone or broken, TokTok makes a new one, and each app must pair again: it shows "The computer at this address has another certificate".

## Signed requests

The app signs each request the same way as the page (`public/link.js`, `src/auth.js`). The key itself never goes out.

1. `POST /api/v1/hello` with the body `{ "id": "<id>", "ask": "<question>" }`. The answer is `{ session, now, build, api, proof }`.
   - `ask`: 32 random hex characters, new for each hello.
   - `session`: 24 hex characters.
   - `now`: the clock of the computer, in milliseconds.
   - `api`: the highest version of the API that this TokTok knows. The app needs 1 or more.
   - `proof`: the HMAC-SHA256 (with the key, as below) of `answer`, `ask`, `session` and `now`, with a line break between them. TokTok gives it only for an id that it knows.
   - The app sends no signed request before it checked the proof. So a stranger who answers at the address of your computer gets nothing from the app. The cases in `test/vectors/proof.json` show the rule.
2. Each other request has the header `x-toktok: <id>:<session>:<n>:<sig>`.
   - `n`: a number that goes up by one for each request in this session. Each number works one time. A number more than 200 below the highest one gets a refusal.
   - `sig`: HMAC-SHA256 as 64 lowercase hex characters.
     - The key of the HMAC is the key text as UTF-8 bytes (the 32 characters, not the 16 bytes that they stand for).
     - The text is `session`, `n`, the method, the path and the body, with a line break (`\n`) between them.
     - The path is the full path with its query, as sent: for example `/api/v1/answer?until=1798450000000`.
     - The body is the exact body text. It is empty for a `GET`.
   - In Swift: `HMAC<SHA256>.authenticationCode(for: Data(text.utf8), using: SymmetricKey(data: Data(key.utf8)))`.
3. A request that types into a terminal adds `until=<time>` to the query: the last moment, on the clock of the computer, when TokTok may still do it. Use `now` from hello to find the difference between the two clocks. A request that comes later does nothing.
4. Answers:
   - `401` with `code: "session"`: say hello again, then send the request one more time.
   - `401` with `code: "late"`: the request came too late. Tell the user, and do not send it again by yourself.
   - `403`: the key does not work any more. Pair again.
   - `409`: TokTok did not do it. Show the text of `error`.
5. Put `iPhone` or `iPad` in the `User-Agent`, for example `TokTok/1.0 (iPhone; iOS 18.2)`. TokTok uses it as the name of the phone.
6. Send no `Origin` header. The `Host` must be the name in the QR code.

## Version 1 of the API

The app uses only these addresses. Under `/api/v1/`, any other address gets `404`.

| Address | What it does | Body or query |
| --- | --- | --- |
| `POST /api/v1/hello` | starts a session, and gives the proof | `id`, `ask` |
| `GET /api/v1/stream` | live events (see below) | `parts=1` |
| `GET /api/v1/config` | the name of the computer, its settings, the kinds of agents | none |
| `GET /api/v1/image` | the picture of one step | `key`, `n` |
| `GET /api/v1/picture` | a picture file of the agent | `key`, `name` |
| `GET /api/v1/commands` | the `/` commands of the agent | `key` |
| `POST /api/v1/answer` | picks an option of the menu | `key`, `sig`, `index`, and `text` for "Type something else" |
| `POST /api/v1/say` | types a message, with a photo (JPEG as base64) or a file | `key`, `text`, `photo`, `file: { name, data }` |
| `POST /api/v1/continue` | types the text for "go on" | `key` |
| `POST /api/v1/heart` | a heart, or a double tap | `key`, `double` |
| `POST /api/v1/later` | goes on by itself when the limit ends, or now | `key`, `on`, `now` |
| `POST /api/v1/snooze` | hides the card for a time, or shows it again | `key`, `off` |
| `POST /api/v1/seen` | marks the card as seen | `key` |
| `POST /api/v1/pin` | pins the card, or removes the pin | `key` |
| `POST /api/v1/stop` | stops the agent (Esc) | `key` |
| `GET /api/v1/push` | the state of notifications for this phone, and the public key of the computer | none |
| `POST /api/v1/push` | turns notifications on or off, or sends a test | `sub`, `done`, `off`, `test` |
| `POST /api/v1/here` | the app shows TokTok now. Send it each 25 seconds while the app is open, so that the phone gets no notification | none |

The rules of version 1:

- The addresses, their fields and what they do stay the same. New fields can come. The app must not fail on a field that it does not know.
- A change that breaks the app makes version 2. TokTok keeps version 1 while an app in the App Store uses it.
- The tests check that each address exists, and that this table and the code have the same addresses.

## Live events

`GET /api/v1/stream?parts=1` keeps the line open and sends server-sent events.

- Each event is one line `data: <JSON>` and an empty line. Each 20 seconds the line also gets `: beat`. If nothing comes for 45 seconds, the line is dead: connect again.
- Each event holds the full state: `agents`, `errors`, `limits`, `computers`, `copies`, `jobs`, and `loading: true` while TokTok looks for the first time.
- An agent that did not change since the last event comes as `{ "key": "...", "same": true }`. Keep the last copy of that agent.
- The fields of an agent that the app uses: `key`, `kind`, `label`, `model`, `title`, `folder`, `cwd`, `group` (`waiting`, `trouble`, `working`, `done`, `idle`: done and seen), `state`, `since`, `why`, `facts`, `branch`, `menu` (`kind`, `title`, `command`, `part`, `context`, `edit`, `loss`, `sig`, `options[].label`), `replies`, `pinned`, `snoozed`, `hearts`, `chats`, `steps`, `limit`, `error`, `pull` and `computer`.
- `menu.loss` tells what a command deletes: `count` and `lines` of all files, `more` when TokTok stopped to count, and up to 7 `files` (`file`, `lines`, or null when TokTok did not read the file: not text, too large, or a link; `bytes`), the longest first. `menu.edit` is the change of a file: `file`, the first lines that come (`add`) and go (`del`), their numbers (`plus`, `minus`), `gone` when the file goes away, and `patch` when the change is only a part of the file.
- iOS stops the line soon after the app goes to the background. Then only notifications reach the phone. The app connects again when it opens.
- In Swift, `URLSession.bytes(for:)` reads the lines.

## Notifications through the relay

Apple sends a notification to an App Store app only from a key of the maker of the app. That key cannot be inside an open-source app, or on the computer of each user. So a small relay holds it.

For TokTok on your computer, the app is one more phone with Web Push. TokTok sends Web Push now (`src/push.js`, RFC 8291 and RFC 8292). The relay is the message server of the app.

1. The app gets a device token from iOS.
2. The app gets the public VAPID key of the computer from `GET /api/v1/push`.
3. The app sends the token, the VAPID key and the type of build (sandbox or production) to the relay. The relay answers with an address: `https://<relay>/v1/p/<sealed>`.
   - `sealed` holds the token, the type of build and the VAPID key, encrypted with AES-256-GCM. Only the relay has the key for it.
   - The relay keeps nothing. It has no database.
4. The app makes a P-256 key pair and a secret of 16 bytes, and keeps them in the keychain of the group. It sends `{ sub: { endpoint, keys: { p256dh, auth } } }` to `POST /api/v1/push`, as a browser does.
5. When an agent needs you, TokTok encrypts the message for this phone (`aes128gcm`) and signs a VAPID token, as it does now. It sends them to the address.
6. The relay opens `sealed`. It checks that the VAPID token has a correct signature from the same VAPID key, that it is for the relay, and that it did not end. Then it sends to Apple:
   - a fixed text, "An agent needs you", and `mutable-content: 1`
   - the encrypted bytes as base64url
   - `apns-collapse-id` from `Topic`, `apns-expiration` from `TTL`, and priority 10 for `Urgency: high`
7. The notification extension decrypts the message with the private key, and shows the title and the text. If it cannot, iOS shows the fixed text.
8. If Apple says that the token does not work any more (410), the relay answers 410. TokTok then removes the notifications of that phone. It does this for Web Push now.

What each one sees:

| Who | Sees | Does not see |
| --- | --- | --- |
| The relay | the internet address of your computer, the time and the size of each message, the device token (inside `sealed`), the public VAPID key of your computer | the names of agents and folders, the questions, the answers, any text |
| Apple | the device token, the app, the time, the fixed text, the encrypted bytes | the text of the message |

Other rules:

- Nobody can send to a phone without the private VAPID key of its computer. That key stays on the computer.
- Apple takes 4 KB at most. A message of TokTok is about 0.5 KB, so the relay refuses a body larger than 3 KB.
- The relay has a limit of messages for each address and each internet address.
- For Approve and Refuse in the notification, the message also gets the `sig` of the menu and the labels of up to 3 options. A tap sends `POST /api/v1/answer` when the phone reaches the computer. For Approve, iOS first asks for Face ID or the code of the phone.
- TokTok adds the name of the relay to the list of message servers in `src/push.js`.

**The host.** Cloudflare Workers, on the Free plan: 100,000 requests each day and 10 ms of CPU for each request. Time that the Worker waits for Apple does not count. The first step is a test message from a Worker to the sandbox of Apple, because Apple needs HTTP/2. If the Worker cannot do it, the work on the relay stops until there is a new plan. The code of the relay goes in `relay/` in this repo. The push key of Apple is a secret of the host, and never goes into the repo.

## Decisions

- iOS 18 or later.
- Version 1.0 has all parts of this plan: the native feed, answers, chat, notifications, speech, pictures and drawing, a computer in the same Wi-Fi that the app finds by itself, the Live Activity, widgets, Siri and the share sheet. The other screens open the TokTok page inside the app, as above.
- A demo mode in the app, with the agents of `toktok --demo`, so that App Review can see all screens without a computer.
- The Apple Watch comes after the first release.
- The App Store privacy answer: no data collected.
- The app is in `ios/`. Git keeps `ios/project.yml`, and `xcodegen` makes the Xcode project from it.
- `npm run test:ios-app` builds and tests the app on a Mac, with the [Maestro](https://maestro.dev) flows of `ios/maestro` (and `ios/maestro/large`, with large letters), not on paid GitHub runners.
- `test/vectors/` holds the cases that the server and the app must read the same way, such as the signature of a request and the link of `toktok phone`.
