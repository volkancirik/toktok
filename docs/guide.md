# TokTok guide

The [README](../README.md) tells you how to start. This page has the details.

## What a card shows

Each card is one agent. The clip plays its real last steps again: the edits, the commands, one dot for each test, and the pictures that it made. If an agent wants to delete files, the card shows which files, and how many lines you would lose.

The bars at the bottom are the session. One bar is one step. A taller bar is a larger step. Drag over the bars to go back.

Yellow has one meaning: an agent needs you.

## The order

1. Agents that wait for you. The longest wait comes first.
2. Agents that failed, or that gave no news for 10 minutes.
3. Agents that finished, if you did not see it yet.
4. Agents that work.
5. Other agents.

The card that you watch does not move. If a different agent needs you, a banner tells you. You can change the order in Settings.

## What each button sends

| You do | The agent gets |
| --- | --- |
| Tap a choice | that answer |
| Tap two times, or tap the heart | 👍 as a message, with the words that it is not an approval. If the agent asks you something, TokTok sends no heart |
| Comment | your message |
| Snooze | nothing. The card goes away for 30 minutes, or until it needs you |
| Share | nothing. You send its last answer to a different agent |
| Stop, two taps | the key that stops its work. The agent stays open |
| Full terminal | nothing. You see the real screen, and you can type into it |
| + on the picture | nothing. You pin the agent to Following |
| + at the bottom | a new agent starts in a new tab |

## Commands and skills

Type `/` in the chat, or tap the `/` button. TokTok shows the commands of this agent and your skills. Type more letters to find one, then tap it. On a keyboard, use `↑` `↓` and `tab`. A command that TokTok knows gets a color. TokTok also sends commands that it does not know.

In Codex, a skill starts with `$`.

Some commands, such as `/usage`, `/status` and `/help`, open a window in the terminal. TokTok shows this window in the chat. The buttons below it change the tab, move up and down, and close it. Other commands, such as `/context` or `/mcp`, print text. TokTok shows this text too.

A window blocks the next message. For this reason, TokTok closes the window before it sends your message. If the window can ask something, and you opened it in the terminal, TokTok does not close it. It tells you.

Suggestions work for Claude Code, Codex, Cursor CLI, OpenCode, Antigravity CLI and Grok Build. TokTok reads the skills from their folders on your computer.

## Keys

| Key | Result |
| --- | --- |
| `↑` `↓` | scroll |
| `1` to `9` | answer |
| `l` | heart |
| `c` | comment |
| `t` | terminal |
| `u` | limits |
| `d` | all changes |
| `s` | snooze |
| `x` | stop (press two times) |
| `space` | pause |
| `esc` | back |

## Agents

| Agent | Clips from its log | Answers, messages, terminal |
| --- | --- | --- |
| Claude Code | yes | yes |
| Codex | yes | yes |
| Cursor CLI | yes | yes |
| OpenCode | yes | yes |
| Antigravity CLI | yes | yes |
| Grok Build | yes | yes |
| Gemini CLI | made from its source code, not tested | not tested |
| Copilot, Goose, Amp, Qwen Code, Aider, Droid, Crush | no, TokTok shows their screen | not tested |

## All changes

Tap **Changes** on a card, or **All changes** under Share. TokTok lists each file that is different in the folder of the agent:

- all commits since the branch left the main branch. If the agent works on the main branch itself, all commits that are not pushed
- all changes without a commit, and new files. TokTok does not show files that git ignores

Tap a file to read its lines. Tap a line to write to the agent about it: the message starts with the file and the line number. **Ask an agent to review** sends the task to another open agent, or to a new one. You can change the text first.

The list is for the folder, not for one agent. If two agents work in one folder, it has the changes of both, and your own. TokTok only reads: it never changes a file, a commit or the state of git, and it loads nothing from the server. It also starts no program that the repository names, so a file of Git LFS can show as changed if only its time changed, or if git wrote it a moment ago. It cannot do this in a folder without git.

## One task for more than one agent

Tap **+**, turn on **More than one agent**, and choose the agents. All get the same task. Each one works in its own copy of the folder, so their changes do not mix.

- A copy is a git worktree in `~/.toktok/copies`, with its own branch. The name of the branch starts with `toktok/`.
- It starts from your last commit. Your changes without a commit stay only in your folder. Files that git ignores, such as `.env` or `node_modules`, are not in it. The folders of submodules are empty.
- An agent that does not trust the folder yet asks for it on its card. Your answer counts for the original folder too.
- No hook of git runs when TokTok makes a copy.
- The rules for hidden folders also count for the copies of a folder.

**Compare** on the card shows the results side by side: changed files, tests, and the last answer. **Use this one** shows the command for the merge. TokTok never merges by itself. If you have changes without a commit in the same files, git refuses the merge. Commit them first.

**Remove copy** is there after you close the agent. If the copy has files without a commit, or files that git ignores, TokTok names them, and you must tap again. Commits never get lost: a branch with commits stays, and commits without a branch get one. TokTok does not remove a copy while an agent runs in it, if another git repository or a submodule with files is inside, or if a rebase or a merge waits in it with saved changes. You find copies without an agent under **Projects**.

You can also give one agent its own copy: turn on **Own copy of the folder**.

## Limits

**Settings > Limits** (key `u`) shows how much of each plan is used, and when it starts again.

| Agent | Where the numbers come from |
|---|---|
| Claude Code, Cursor CLI, Antigravity CLI, Grok Build | their window `/usage`: when you open it, or when you tap **Check now** |
| Codex | its log, after each answer |
| OpenCode | it shows no limits |

**Check now** opens `/usage` in an agent that does nothing at that moment, reads the bars, and closes the window. TokTok never does this by itself.

If an agent stops at a limit, its card says until when. Tap **Continue by itself then**, and TokTok sends one message to the agent one minute after the limit ends: `limitText`. This is for one limit. To do it for all agents and all limits, turn on `continueAfterLimit`. This does not count for an old session that you open after its limit ended.

- Claude Code can wait and continue by itself, if the limit ends in less than 24 hours. Then its card says so, and TokTok sends nothing. If it opens a menu, answer the menu on the card.
- Cursor CLI writes no limit into its log, so its card cannot say it.

- TokTok sends it only if the agent still stands at that limit. If a menu or a window is open, it waits. If the input line holds a text, it sends nothing, and the card says why. The message then stands behind your text.
- It sends one message for each limit, also if you start TokTok again. After 24 hours it is too late, and TokTok sends nothing.
- TokTok must run at that time. In the last 12 hours before it, TokTok keeps a Mac awake, if `awake` is on.

## Pull requests and checks

Each card shows the branch of its folder. Turn on **Settings > Pull requests and checks**, and the card also shows the pull request of this branch and its checks. TokTok asks GitHub with your own program `gh`, so install it and log in first: `gh auth login`. It asks one time each minute for each branch, or two times while checks run, and only while a page is open or a phone waits for notifications.

If a check fails and the agent does nothing, its card comes back to the front. TokTok first waits for the checks that still run, but not longer than 15 minutes. A question of the agent comes first, and so does a new answer that you did not see yet:

- **Ask ... to repair it** opens a message with the names of the failed checks. You can change it first. It tells the agent not to push before you say so
- **Not now** hides the failure until the next commit, or until another check fails

TokTok never merges, never pushes and never writes to GitHub.

## Pictures

In Chat, tap **+** to send a picture or to use the camera. On a computer, you can also paste one.

- Works with Claude Code, Codex, Cursor CLI, OpenCode, Antigravity CLI and Grok Build. The model must be able to see pictures.
- The page makes the picture smaller before it sends it. This also removes the place and the time that a camera writes into a photo.
- TokTok keeps the picture in `~/.toktok/photos` for a week, and gives the agent its path. The agent sends it to its model, as it does with your text.

## Notifications

A notification tells you when an agent needs you. A tap on it opens the card of that agent. They are off until you turn them on.

### On your computer

Turn them on in Settings. Your browser asks you once. Keep the page open in a tab.

### On your phone

Your phone gets a message also when it is locked and TokTok is closed.

1. Run `toktok phone --notify`, or open Settings on your computer: "Use TokTok on my phone", then "Get notifications on your phone".
2. Scan the code with your phone.
3. On an iPhone, tap Share, then "Add to Home Screen", and open TokTok from there. An iPhone needs iOS 16.4 or newer. On Android, Chrome is enough.
4. Tap **Turn on**. You get a test message.

- You get a message when an agent waits for more than 10 seconds. So you get none if you answer at your computer at once.
- If TokTok is open on the phone, the message waits. It comes if you close TokTok, or if the phone loses its line, and the agent still waits.
- A snoozed agent sends no message.
- "Also when an agent finishes" is a switch in Settings on the phone.
- It works only over Tailscale, because phones allow notifications only from an encrypted web address, and Tailscale can give you one. Your Tailscale network needs "HTTPS Certificates". You turn this on at [login.tailscale.com/admin/dns](https://login.tailscale.com/admin/dns).

Two things leave your computer when you turn this on:

- **The name of your computer in Tailscale**, such as `my-mac.example.ts.net`. An encrypted web address needs a certificate, and the names in all certificates are public. This stays so, also if you turn it off later. If the name tells too much, change it in Tailscale first.
- **The messages.** Each one has the name of the project and the question of the agent. It goes through the server of Apple, Google or Mozilla. It is encrypted for your phone, so they cannot read it.

## Phone

- `toktok phone` uses Tailscale if your own phone is in your Tailscale network. If not, it uses the Wi-Fi. To choose, use `toktok phone --tailscale` or `toktok phone --wifi`.
- TokTok uses one way at a time. If you change it, the address of TokTok changes, so scan a new code with each phone.
- The code is for one phone, and it works for 10 minutes. The phone keeps access until you remove it in Settings.
- You can also connect a phone from the page: Settings, "Use TokTok on my phone".
- "New key" in Settings ends the access of all phones.

### From any place, with Tailscale

- Tailscale must be on, on both devices. On an iPhone, "VPN On Demand" in the Tailscale app can turn it on by itself.
- TokTok keeps a Mac awake while a phone has access, because a Mac that sleeps does not answer. The screen can go off, but keep the lid open. Without the power cable, this stops at 20% battery. You can turn it off in Settings.
- On Linux, TokTok does not change how your computer sleeps. Turn off automatic sleep yourself.
- If Tailscale stops for some time, phone access opens again by itself when it is back.
- Tailscale asks you to sign in again on each device after 180 days. Do this before a long trip, or [turn it off for your computer](https://tailscale.com/docs/features/access-control/key-expiry).
- After a restart of the computer, run `toktok` again.

## Safety

TokTok can type into your terminals, so it is strict.

- It listens on `127.0.0.1` only, until you turn on phone access. Pages from other sites get no access.
- Each request carries a signature made with a secret key. TokTok does not send the key itself, and a recorded request does not work a second time.
- Each phone has its own key. You can remove one phone, or make a new key that ends all access. A phone cannot give access to others.
- It reads the screen again just before it types. If the menu changed or is gone, it types nothing.
- It does not send a message or a heart while a menu is open, because the text could pick a choice.
- It sends nothing if the input line of the agent already holds text that you did not send.
- It does not read the screen of an agent in a hidden folder.
- It does not show the choices "Run Everything" (Cursor) and "don't ask again for anything" (Grok), so no tap can allow everything. You can still pick them in the terminal.
- It sends nothing to the internet, except [notifications on your phone](#on-your-phone) and [questions to GitHub about your pull requests](#pull-requests-and-checks), after you turn them on. It has no account, no tracking and no AI of its own. All text on the cards comes from the logs and the screens of your agents.
- It does not change the settings of your agents.

**Phone access in your Wi-Fi is not encrypted.** Other people in the same Wi-Fi can read the text of your agents. A person who can change the traffic of that Wi-Fi could also take control. Use it only in a Wi-Fi that you trust, such as your home. TokTok remembers the network where you turned it on, and closes phone access in each other network. Tailscale encrypts the connection.

Over Tailscale, TokTok answers only on the Tailscale address of your computer. Other devices in your Tailscale network can open the empty page, but they see no agents without a key.

## Settings

The Settings page changes most of them. The file is `~/.toktok/config.json`. Change the file only while TokTok is stopped.

| Name | Default | Meaning |
| --- | --- | --- |
| `buttons` | see Settings | what heart, double tap, comment, bookmark, share and picture do |
| `thumbsText`, `continueText` | `👍 (just a like, not an approval)`, `Looks good, continue.` | what those buttons send |
| `savedReplies` | `Continue`, `Run the tests`, `Explain it shorter` | short messages in Chat. One tap sends one |
| `continueAfterLimit`, `limitText` | off, `The usage limit is over. Continue where you stopped.` | send this message to each agent when its limit ends |
| `order`, `waitingFirst` | as above, `oldest` | the order of the cards |
| `stuckMinutes`, `snoozeMinutes` | 10, 30 | times |
| `snoozeWakes` | on | a snoozed agent comes back when it needs you |
| `questionsInText` | on | a last message that ends with a question counts as waiting |
| `banner`, `sound`, `why`, `caughtUp` | on | show or hide them |
| `notify`, `notifyDone` | on, off | notifications when an agent needs you, and when one finishes |
| `phone` | `off` | `wifi` or `tailscale`. Change it with `toktok phone` |
| `phoneSecure` | off | an encrypted web address for phones over Tailscale. Notifications need it. Change it with `toktok phone --notify` |
| `pullRequests` | off | ask GitHub for the pull request and the checks of each branch, with your program `gh` |
| `awake` | on | a Mac stays awake while a phone has access, or while an agent waits to continue after a limit |
| `onlyFolders`, `hideFolders` | empty | which projects TokTok shows |
| `unsetEnv` | empty | names of variables to remove when TokTok starts an agent, for example an API key |
| `port` | 4747 | the port |

More options for one run: `toktok --only <folder>`, `toktok --port <number>`, `toktok --no-open`. See `toktok --help`.
