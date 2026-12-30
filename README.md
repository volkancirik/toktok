<h1><picture><source media="(prefers-color-scheme: dark)" srcset="docs/logo-on-dark.svg"><img src="docs/logo-on-light.svg" alt="TokTok" height="56"></picture></h1>

**One feed for all your coding agents. The agent that needs you comes first.**

[![TokTok on a phone, next to four real coding agents](docs/toktok.gif)](https://volkancirik.com/toktok/)

[Watch the video](https://volkancirik.com/toktok/) (52 seconds)

You run many coding agents at the same time. One waits for your approval. One failed. One is done. TokTok shows you which one, and you answer with one tap. Your answer goes into the real terminal.

- Works with Claude Code, Codex, Cursor CLI, OpenCode, Antigravity CLI and Grok Build.
- Works on your computer and on your phone, and shows the agents of your other computers too.
- Free, with no account. Your data stays on your computer.

## Start

You need:

- a Mac with [iTerm2](https://iterm2.com), or a Mac or Linux computer with [tmux](https://github.com/tmux/tmux)
- [Node](https://nodejs.org) 22.13 or newer, and [git](https://git-scm.com)

**1. Install TokTok.**

```sh
npm install -g github:volkancirik/toktok
```

**2. Start it.**

```sh
toktok
```

The page opens in your browser. It shows the agents that are open now. You do not have to change how you start your agents.

No agent is open? Try it with made-up agents:

```sh
toktok --demo
```

## Use it on your phone

### From any place

Your computer can stay at home while you are in a different city. The connection is encrypted.

1. Install [Tailscale](https://tailscale.com) on your computer and on your phone. Use the same account on both, and turn it on.
2. Run `toktok phone`. A code appears in the terminal.
3. Point the camera of your phone at the code. Tap the link.

Keep the computer on and its lid open. TokTok keeps a Mac awake while a phone has access.

### Get a message when an agent needs you

1. Run `toktok phone --notify`. It tells you what leaves your computer, and asks you if this is okay.
2. Scan the code. On an iPhone, tap Share, then "Add to Home Screen", and open TokTok from there.
3. Tap **Turn on**.

On Android, you can tap **Approve** or **Refuse** in the message. Approve is not there for a step that deletes or overwrites files or lines. This needs Tailscale. Read [how notifications work](docs/guide.md#notifications).

### In the same Wi-Fi, without Tailscale

1. Connect your phone to the same Wi-Fi as your computer.
2. Run `toktok phone`, and scan the code.

> **Use only a Wi-Fi that you trust, such as your home.** This connection is not encrypted. TokTok closes phone access when your computer joins a different network.

To keep TokTok on your phone, tap Share, then "Add to Home Screen". There is no TokTok app to install.

## What you can do

Each card is one agent. Scroll to see the next agent.

| To do this | Do this |
| --- | --- |
| Answer an agent | Tap a choice |
| Send a message | Tap the comment button |
| Give one task to more than one agent | Tap **+**, then **More than one agent**. Later, tap **Compare** |
| See all changed files | Tap **Changes** on the card. Tap a line to write about it |
| Get the changes explained, or a pull request | Tap **Changes**, then **Explain them to me** or **Open a pull request** |
| Read the files of the project | Tap **Share**, then **Files** |
| Take the files back to an earlier state | Tap **Share**, then **Go back** |
| Open the app that the agent runs | Tap **Share**, then **Running app** |
| Search in old chats | Tap the search sign, then **Search in old chats** |
| Plan a message or a new agent | In Chat, tap **Send later**. Under **+**, tap **Start later** |
| Start from a GitHub issue | Tap **+**, then **From a GitHub issue** |
| See the agents of your other computers | Run `toktok computer` on the other one. [More](docs/guide.md#several-computers) |
| See the tokens and the price | Settings, then **Limits** |
| See the pull request and its checks | Turn it on in Settings, then tap the branch on the card |
| See your limits | Settings, then **Limits** |
| Go on after a limit | Tap **Continue by itself then** on the card |
| Send a picture or a file | Tap the comment button, then **+**. Tap the pencil to draw on a picture |
| Hear an answer | In Chat, tap the speaker next to the answer |
| Send a saved reply | Tap the comment button, then the reply. You can change them |
| Use a command or a skill, such as `/usage` | Tap the comment button, then `/`. The answer shows in the chat |
| Stop an agent | Tap **Stop** two times |
| See the real terminal | Tap **Full terminal** |
| Hide an agent for 30 minutes | Tap **Snooze** |
| Give the last answer to a different agent | Tap **Share** |
| Say "good work" | Tap the heart. This is not an approval |
| Start a new agent | Tap **+** at the bottom |

When no agent needs you, the feed ends and says "You are all caught up".

## Commands

| Command | Result |
| --- | --- |
| `toktok` | Starts TokTok and opens the page. You can then close the terminal |
| `toktok phone` | Connects your phone |
| `toktok phone --notify` | Also sends a message to your phone when an agent needs you |
| `toktok phone off` | Closes phone access |
| `toktok computer` | Opens this computer for your other computer, and shows a link. [Then that one shows the agents of this one](docs/guide.md#several-computers) |
| `toktok status` | Tells you if TokTok runs, and which phones have access |
| `toktok stop` | Stops TokTok |
| `toktok --demo` | Shows made-up agents |
| `toktok install-skill` | Lets you type `/toktok` in your agents |

To update TokTok, run the install command again, then `toktok`.

## Is it safe?

TokTok can type into your terminals. For this reason, it has strict rules:

- Only your computer can open it, until you connect a phone or another computer.
- Each phone and each computer has its own key. You can remove it at any time.
- It reads the screen of the agent again before it types. If the menu changed, it types nothing.
- It sends nothing to the internet, and it has no AI of its own. There are two exceptions, and both are off until you turn them on: notifications on your phone, which are encrypted, and questions to GitHub about your pull requests and issues.
- It does not change the settings of your agents.

Read [all safety rules](docs/guide.md#safety). To report a safety problem, see [SECURITY.md](SECURITY.md).

## If something does not work

| Problem | What to do |
| --- | --- |
| An agent does not show | Make sure that it runs in iTerm2 or in tmux |
| macOS asks if TokTok can control iTerm | Tap **Allow**. If you said no: open System Settings, Privacy & Security, Automation, and turn on iTerm |
| The phone does not connect over Tailscale | Turn on Tailscale on both. Make sure that the computer is on and its lid is open |
| The phone does not connect over Wi-Fi | Make sure that both use the same Wi-Fi, not a guest network. Turn off the VPN on the phone |
| The phone asks for access to the local network | Tap **Allow** |
| The command `toktok` does not exist | Close the terminal, open a new one, and try again |

If the problem stays, [open an issue](https://github.com/volkancirik/toktok/issues).

## More

- [Guide](docs/guide.md): the order of the cards, keys, all settings, all agents, all safety rules
- [CONTRIBUTING.md](CONTRIBUTING.md): how to add an agent

## License

[MIT](LICENSE). TokTok is not connected with TikTok, or with the companies that make these agents. The logos belong to their owners and come from [lobe-icons](https://github.com/lobehub/lobe-icons) (MIT). The type is [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), under the [SIL Open Font License](public/fonts/OFL.txt). Twelve of the 14 themes take their colors from [Solarized](https://ethanschoonover.com/solarized/), [Nord](https://www.nordtheme.com/), [Gruvbox](https://github.com/morhetz/gruvbox), [Tokyo Night](https://github.com/enkia/tokyo-night-vscode-theme), [Catppuccin](https://catppuccin.com/), [Dracula](https://draculatheme.com/), [Rosé Pine](https://rosepinetheme.com/), [One Light](https://github.com/atom/one-light-syntax) and [GitHub](https://primer.style/).
