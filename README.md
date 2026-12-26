# TokTok

A vertical video feed for your coding agents. The one that needs you comes first.

You run many agents at the same time. One waits for approval, one failed, one finished ten minutes ago, and you do not know which. TokTok shows them as a feed on a phone screen. You scroll, you tap, and the answer goes into the real terminal.

[![TokTok next to four real agents](docs/toktok.png)](docs/toktok.mp4)

The picture opens a video of 84 seconds: four real agents, nothing drawn by hand.

## Start

You need Node 22.13 or newer, and your agents in iTerm2 (macOS) or tmux. On Linux you also need `lsof`. TokTok has no dependencies.

```sh
npx toktok-agents
```

To start it from inside an agent with `/toktok`:

```sh
npm install -g toktok-agents
toktok install-skill
```

You do not have to start your agents in a special way. TokTok finds the ones that are open now.

TokTok runs in the background, so you can close the terminal. `toktok` opens the page again.

| Command | What it does |
| --- | --- |
| `toktok` | starts TokTok and opens the page |
| `toktok phone` | shows a code that opens TokTok on your phone |
| `toktok phone off` | closes phone access |
| `toktok status` | tells if it runs, and which phones have access |
| `toktok stop` | stops it |
| `toktok --demo` | shows made-up agents, to try TokTok without any agent |

## On your phone

1. Connect the phone to the same Wi-Fi as your computer.
2. Run `toktok phone`, or tap "Use TokTok on my phone" on the Settings page.
3. Point the camera of the phone at the code, and tap the link.

There is no app and no account. To keep it, tap Share, then "Add to Home Screen". The code is for one phone and works for 10 minutes. The phone keeps access until you remove it in Settings.

To use it away from home, install [Tailscale](https://tailscale.com) on both, and run `toktok phone --tailscale`.

If the phone does not connect: a guest network, a VPN on the phone, or the firewall of the computer can block it. If the browser on the phone asks for access to your local network, allow it.

## What you see

Each card is one agent. The clip replays its real last steps: the edits, the commands, one dot for each test, and the pictures it made. If an agent wants to delete files, the card shows which files and how many lines you would lose.

The bars at the bottom are the session. One bar is one step, and a taller bar is a larger step. Drag over them to go back. Yellow has one meaning: an agent needs you.

| You do | The agent gets |
| --- | --- |
| Tap a choice | that answer |
| Tap two times, or tap the heart | 👍 as a message, with the words that it is not an approval. If the agent asks you something, TokTok sends no heart |
| Comment | your message |
| Snooze | nothing. The card goes away for 30 minutes, or until it needs you |
| Share | nothing. You send its last answer to another agent |
| Stop, two taps | the key that stops its work. The agent stays open |
| Full terminal | nothing. The phone turns, and you see the real screen and can type into it |
| + on the picture | nothing. You pin it to Following |
| + at the bottom | a new agent starts in a new tab |

Keys: `↑` `↓` scroll, `1` to `9` answer, `l` heart, `c` comment, `t` terminal, `s` snooze, `x` stop, `space` pause, `esc` back.

## The order

1. Agents that wait for you, longest wait first
2. Failed or stuck (no news for 10 minutes)
3. Finished, and you did not see it yet
4. Working
5. Idle

The card you watch never moves. If another agent needs you, a banner tells you. When nobody needs you, the feed says "You are all caught up" and ends.

You can change the order, the times, and what each button does on the Settings page.

## Agents

| Agent | Clips from its log | Answers, messages, terminal |
| --- | --- | --- |
| Claude Code | yes | yes |
| Codex | yes | yes |
| Cursor CLI | yes | yes |
| OpenCode | yes | yes |
| Antigravity CLI | yes | yes |
| Grok Build | yes | yes |
| Gemini CLI | written from its source code, not tested | not tested |
| Copilot, Goose, Amp, Qwen Code, Aider, Droid, Crush | no, TokTok shows their screen | not tested |

To add an agent, add one entry in `src/kinds.js`. If it writes a log, add a reader in `src/logs/`.

## Safety

TokTok can type into your terminals, so it is strict.

- It listens on `127.0.0.1` only, until you turn on phone access. Pages from other sites get no access.
- Each request carries a signature made with a secret key. The key itself is never sent, and a recorded request does not work a second time.
- Each phone has its own key. You can remove one phone, or make a new key that ends all access. A phone cannot give access to others.
- It reads the screen again just before it types. If the menu changed or is gone, it types nothing.
- A message or a heart is refused while a menu is open, because the text could pick a choice.
- It sends nothing if the input line of the agent already holds text that you did not send.
- It does not read the screen of an agent in a hidden folder.
- It does not show the choices "Run Everything" (Cursor) and "don't ask again for anything" (Grok), so that no tap can allow everything. You can still pick them in the terminal.
- It sends nothing to the internet. It has no account, no tracking and no AI of its own. All captions come from the logs of your agents.
- It does not change the settings of your agents.

**Phone access in your Wi-Fi is not encrypted.** Other people in the same Wi-Fi can read the text of your agents. A person who can change the traffic of that Wi-Fi could also take control. So use it only in a Wi-Fi that you trust, such as your home. TokTok remembers the network where you turned it on, and closes phone access in each other network. Tailscale encrypts everything.

## Settings

`~/.toktok/config.json`. The Settings page changes most of them.

| Name | Default | Meaning |
| --- | --- | --- |
| `buttons` | see Settings | what heart, double tap, comment, bookmark, share and picture do |
| `thumbsText`, `continueText` | `👍 (just a like, not an approval)`, `Looks good, continue.` | what those buttons send |
| `order`, `waitingFirst` | as above, `oldest` | the order of the feed |
| `stuckMinutes`, `snoozeMinutes` | 10, 30 | times |
| `snoozeWakes` | on | a snoozed agent comes back when it needs you |
| `questionsInText` | on | a last message that ends with a question counts as waiting |
| `banner`, `sound`, `why`, `caughtUp` | on | show or hide them |
| `notify`, `notifyDone` | on, off | Mac notifications when an agent needs you, and when one finishes. The browser asks you once |
| `phone` | `off` | `wifi` or `tailscale`. Change it with `toktok phone` |
| `onlyFolders`, `hideFolders` | empty | which projects TokTok shows |
| `unsetEnv` | empty | names of variables to remove when TokTok starts an agent, for example an API key |
| `port` | 4747 | the port |

## Development

```sh
npm test
```

The screens in `test/screen.test.js` come from real sessions of each agent. If an agent changes its menu, add the new screen there first.

## License

MIT. TokTok is not affiliated with TikTok, or with any company whose agent it shows. The logos belong to their owners and come from [lobe-icons](https://github.com/lobehub/lobe-icons) (MIT).
