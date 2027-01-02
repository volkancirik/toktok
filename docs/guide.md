# TokTok guide

The [README](../README.md) tells you how to start. This page has the details.

## What a card shows

Each card is one agent. The clip plays its real last steps again: the edits, the commands, one dot for each test, and the pictures that it made. If an agent wants to delete files, the card shows which files, and how many lines you would lose.

The bars at the bottom are the session. One bar is one step. A taller bar is a larger step. Drag over the bars to go back.

The frame of a card has the color of its agent. The width of the frame is the state: a thick frame needs you, a thin frame works, and a finished agent has no frame. No other part of the page has a color of its own.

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
| Tap "Type something else", then write | your own words in the field of the menu, then Enter. TokTok presses Enter only after the screen of the agent shows your words |
| Tap two times, or tap the heart | 👍 as a message, with the words that it is not an approval. If the agent asks you something, TokTok sends no heart |
| Comment | your message |
| Snooze | nothing. The card goes away for 30 minutes, or until it needs you |
| Share | nothing. You send its last answer to a different agent |
| Stop, two taps | the key that stops its work. The agent stays open |
| Full terminal | nothing. You see the real screen, and you can type into it. On a phone, turn the phone for bigger text. While you type in a turned phone, the keys are in the row of the text box, and the Return key is Enter |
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

Two more buttons send a task to the agent. You can change the text first:

- **Explain them to me**: the agent puts the changes into at most 7 steps, in the order in which you can understand them best. A tap on a file name in its answer opens the file at that line.
- **Open a pull request**: the agent commits its work, pushes the branch, and opens the pull request with `gh`. It does not merge it.

The list is for the folder, not for one agent. If two agents work in one folder, it has the changes of both, and your own. TokTok only reads: it never changes a file, a commit or the state of git, and it loads nothing from the server. It also starts no program that the repository names, so a file of Git LFS can show as changed if only its time changed, or if git wrote it a moment ago. It cannot do this in a folder without git.

## Earlier states

If an agent did the wrong thing, you can take the files back. Tap **Share > Go back**. The list shows the state before each message and after each answer. Tap one, and TokTok shows each file that would change. It changes nothing before you say yes.

- TokTok saves the present state first. So you can take this step back too.
- Your commits, your branches, and what is ready to commit stay as they are. Files that git ignores also stay.
- A state does not hold files that git ignored at that time, files with more than 10 MB, files that TokTok cannot read, files in a folder that you hide, and files in a submodule or another git folder. If such a file is there now, it stays as it is, and TokTok says so.
- If you or a program changes a file while TokTok goes back, TokTok stops and changes nothing. Then try again.
- If a file is in the way that is in no saved state, TokTok changes nothing.
- It needs a folder with git. The states are on your computer, in `~/.toktok/points`, with their own copy of each file, so a cleanup of your repository does not touch them. The first state of a folder needs about the space of its files, and each later one only what changed. They stay for a week, and at most 40 for each folder. The states from before you went back do not count, and stay for the whole week. A folder with more than 30,000 files or 300 MB gets no states.
- For a message that you type in the terminal, TokTok saves the state when it sees the message. If the agent changed something before that, there is no state for this message.
- While an agent works in this folder, you cannot go back. Stop it first.
- An agent does not know that you went back. TokTok writes a message for it, and you can send it.

## Files

Tap **Files** under Share. TokTok shows the folder of the agent, up to the top of its repository. Tap a file to read it, or to see a picture. Tap a line to write to the agent about it. In Chat, a tap on a file name in an answer, such as `src/app.js:12`, opens the file at that line.

- TokTok only reads files, and it never leaves the folder. A link that leads out of the folder does not work.
- It shows the names of files that can hold keys or passwords, such as `.env`, `id_rsa`, `*.pem` or a copy such as `server.key.bak`, but not what is in them.
- Folders that you hide stay hidden, also through a link to them. So do `.git`, and the folders with a dot in your home folder, such as `.ssh`.
- A text file can have up to 2 MB, and a picture up to 12 MB.

## The running app

If an agent started the app of the project, tap **Share > Running app**. TokTok finds the web pages that programs in the folder of the agent serve on this computer, up to 10. If no app runs, one button asks the agent to start it.

On your computer, the app opens in a new tab. On your phone, it opens too, but only [over Tailscale](#from-any-place-with-tailscale), because Wi-Fi is not encrypted:

- The app gets its own port on the Tailscale address of your computer. Only your phone can open it, with a link that works one time.
- TokTok looks again and again that the port still belongs to a program in this folder. If another program takes the port, the phone does not see it.
- It closes when you do not use it for an hour, when you turn off phone access, or when you remove the phone. If the app runs on another computer, that computer closes it too, when it can reach it.
- Quick updates of the page (hot reload) work. If the page asks a second server at `localhost`, that part does not work on the phone.

## Search

Tap the search sign at the top. It looks at the open agents while you type. **Search in old chats** also looks into the chats of agents that are closed, the newest first. Tap a result to see the messages that fit, and to open the chat again.

- All your words must be in the chat, in any order. Big and small letters are the same.
- It works for Claude Code, Codex, Cursor CLI, OpenCode, Antigravity CLI and Grok Build. The search reads their logs on your computer. If you added [other computers](#several-computers), each one looks into its own logs, and the results come to this one.
- It stops after 9 seconds or 30 chats, and says so.
- It never shows a chat from a folder that you hide.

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

**Run this first in each copy** is a command that runs in the new copy before the agent starts, for example `npm install`. TokTok remembers it for this repository. `$TOKTOK_FROM` is the original folder, so `cp "$TOKTOK_FROM/.env" .` copies your keys. If the command does not work, the terminal says so, and the agent starts.

## Planned jobs

An agent can start later, also while you sleep:

- **Send later** in Chat plans the message that you typed.
- **Start later** under **+** plans a new agent.
- **When it finishes** under Share plans what comes next. The next message can go to the same agent, to another one, or to a new one. It can take the answer with it. So one agent can write the code, and the next one can review it.

Choose a time, or an agent that must finish first. A job at a time can repeat: each day, Monday to Friday, or each week. **Inbox > Planned** shows all jobs. You can remove them there.

- If the agent works, asks you something, or waits at a limit, TokTok waits until it is free. After 12 hours, it leaves the job out.
- An agent that stops with a question did not finish. The next job waits until it did.
- If a job does not work, the Inbox says why. Tap **Try now** to try it again. A job that repeats keeps its day and its hour.
- A planned message can have up to 20,000 characters.
- TokTok must run at that time. In the last 12 hours before it, TokTok keeps a Mac awake, if `awake` is on. Keep the lid open.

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

**What the open agents used** is below the limits: the tokens of each open agent, and what they would cost at list prices. TokTok counts them in the logs on your computer while you look at this page, and it asks nobody. The prices are part of TokTok, with their date. They come from [models.dev](https://models.dev).

- With a plan, you pay for the plan, and not this price. It still shows you which agent uses much.
- Grok and OpenCode write their own price, and TokTok takes that one. If OpenCode writes 0, because you have a plan, TokTok takes the list price.
- If you fork a chat of Claude Code and both are open, the part before the fork counts in both.
- The helpers of Claude Code and OpenCode count too, but not the helpers of Codex. Cursor does not say its tokens.
- For a model that TokTok does not know, it shows only the tokens.

## Pull requests and checks

Each card shows the branch of its folder. Turn on **Settings > Pull requests and checks**, and the card also shows the pull request of this branch and its checks. TokTok asks GitHub with your own program `gh`, so install it and log in first: `gh auth login`. It asks one time each minute for each branch, or two times while checks run, and only while a page is open or a phone waits for notifications.

If a check fails and the agent does nothing, its card comes back to the front. TokTok first waits for the checks that still run, but not longer than 15 minutes. A question of the agent comes first, and so does a new answer that you did not see yet:

- **Ask ... to repair it** opens a message with the names of the failed checks. You can change it first. It tells the agent not to push before you say so
- **Not now** hides the failure until the next commit, or until another check fails

**A new agent from an issue:** tap **+**, then **From a GitHub issue**. TokTok shows the open issues of the repository of this folder. Tap one, and its text goes into the first message. Read it before you start: each person on GitHub can write an issue, and the agent gets this text. TokTok removes signs that nobody can see.

If all checks passed, or if there are none, a tap on the pull request also offers **Ask ... to merge it**. The message tells the agent to look at the checks again, and to stop if something is in the way.

TokTok itself never merges, never pushes and never writes to GitHub. An agent does this only after you send it such a message.

## Pictures and files

In Chat, tap **+** to send a picture or another file, or to use the camera. On a computer, you can also paste one.

Tap the pencil on the picture to draw on it, for example a red circle around the problem. If the agent showed a picture, **Draw on its picture** takes that one.

- Works with Claude Code, Codex, Cursor CLI, OpenCode, Antigravity CLI and Grok Build. The model must be able to see pictures.
- The page makes the picture smaller before it sends it. This also removes the place and the time that a camera writes into a photo.
- TokTok keeps the picture in `~/.toktok/photos` for a week, and gives the agent its path. The agent sends it to its model, as it does with your text.
- Any other file can have up to 10 MB. It goes out as it is, to `~/.toktok/files`, also for a week. The agent can ask you if it may read it, because it is not in its folder.

## Read aloud

In Chat, tap the sign of a speaker next to an answer, and the phone or the computer reads it to you. Tap it again to stop. TokTok uses only voices that are on this device, so the text does not leave it. It leaves out code.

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
- On Android, a message about a step has **Approve** and **Refuse**. Approve gives the plain yes, and Refuse the no, without opening TokTok. Approve is not there when the step deletes or overwrites files or lines, when it writes a whole file, when the yes also allows later steps, or when the message cannot show all of the command. Then tap the message and answer on the card. If the question changed in the meantime, TokTok sends nothing and tells you.
- A person who holds your phone can maybe tap Approve, also when the phone is locked. To stop this, turn off "Approve from a notification" in Settings on the phone. Refuse stays. An iPhone shows no buttons in a message.
- It works only over Tailscale, because phones allow notifications only from an encrypted web address, and Tailscale can give you one. Your Tailscale network needs "HTTPS Certificates". You turn this on at [login.tailscale.com/admin/dns](https://login.tailscale.com/admin/dns).

Two things leave your computer when you turn this on:

- **The name of your computer in Tailscale**, such as `my-mac.example.ts.net`. An encrypted web address needs a certificate, and the names in all certificates are public. This stays so, also if you turn it off later. If the name tells too much, change it in Tailscale first.
- **The messages.** Each one has the name of the project and the question of the agent. It goes through the server of Apple, Google or Mozilla. It is encrypted for your phone, so they cannot read it.

## Phone

- `toktok phone` uses Tailscale if your own phone is in your Tailscale network. If not, it uses the Wi-Fi. To choose, use `toktok phone --tailscale` or `toktok phone --wifi`.
- TokTok uses one way at a time. If you change it, the address of TokTok changes, so scan a new code with each phone.
- The code is for one phone, and it works for 10 minutes. The phone keeps access until you remove it in Settings.
- In a Wi-Fi, TokTok announces itself with Bonjour while phone access is on, so the TokTok app for iPhone finds your computer again when the router gives it a new address. Other devices in that Wi-Fi can see that TokTok runs on your computer, and its address. They see no agents. On Linux, avahi announces it in each network where avahi runs.
- You can also connect a phone from the page: Settings, "Use TokTok on my phone".
- "New key" in Settings ends the access of all phones.

### From any place, with Tailscale

- Tailscale must be on, on both devices. On an iPhone, "VPN On Demand" in the Tailscale app can turn it on by itself.
- TokTok keeps a Mac awake while a phone has access, because a Mac that sleeps does not answer. The screen can go off, but keep the lid open. Without the power cable, this stops at 20% battery. You can turn it off in Settings.
- On Linux, TokTok does not change how your computer sleeps. Turn off automatic sleep yourself.
- If Tailscale stops for some time, phone access opens again by itself when it is back.
- Tailscale asks you to sign in again on each device after 180 days. Do this before a long trip, or [turn it off for your computer](https://tailscale.com/docs/features/access-control/key-expiry).
- After a restart of the computer, run `toktok` again.

## Several computers

One TokTok can show the agents of up to 10 other computers. Their cards are in the same feed, on your computer and on your phone, and each one says where it is: `my-shop on Mac mini`.

1. Install TokTok on the other computer, and run `toktok computer` there. It shows a link.
2. On the first computer, open **Settings > Other computers**, and paste the link. In a terminal, `toktok computer add` asks you for it.

`toktok computer` also turns on access from the network on that computer, as `toktok phone` does. `toktok phone off` closes it again.

The two computers must be in the same Tailscale network, or in the same Wi-Fi. Tailscale is better, because it is encrypted and works from any place.

- You can do the same as with an agent of this computer: answer, write, see the changes and the files, plan a message, and start a new agent there. For this, tap **+** and choose the computer.
- One agent cannot wait for an agent on another computer.
- Each computer uses its own settings, for example its hidden folders and its text for "Continue". It shows the limits of its plans only in its own TokTok.
- A computer that sleeps does not answer. Its cards go away after one minute, and they come back when it is awake. It does not type a message that comes too late.
- Only the agents that run on the other computer itself come along, and not the ones that it gets from a third computer.
- With `toktok --only`, TokTok shows one folder, and no other computer.

**The other computer trusts this one as much as a phone.** All who can use TokTok here, also with a phone, can answer the agents there and type into its terminals. To end this, tap **Remove** in Settings. If the other computer is off at that moment, remove this one there too: Settings, Your phone.

## Safety

TokTok can type into your terminals, so it is strict.

- It listens on `127.0.0.1` only, until you turn on phone access. Pages from other sites get no access.
- Each request carries a signature made with a secret key. TokTok does not send the key itself, and a recorded request does not work a second time.
- Each phone has its own key. You can remove one phone, or make a new key that ends all access. A phone cannot give access to others.
- A link for another computer works one time, for 10 minutes. TokTok takes only an address in your own network or in Tailscale. What comes from the other computer is only text and links for the cards. It cannot run anything here. A link on such a card, for example to a pull request, can lead to any page, and it opens only when you tap it.
- The other computer must show that it has the same key, before TokTok sends it anything else. So a stranger who gets its old address in a Wi-Fi gets no message from you.
- Each message has an end time. If your computer slept and finds an old one when it wakes up, it does nothing with it. A message that waits behind another one is also not typed after its end time. If the page says that TokTok does not answer, look at the agent before you send the message again.
- It reads the screen again just before it types. If the menu changed or is gone, it types nothing.
- It does not send a message or a heart while a menu is open, because the text could pick a choice.
- It sends nothing if the input line of the agent already holds text that you did not send.
- It does not read the screen of an agent in a hidden folder.
- It does not show the choices "Run Everything" (Cursor) and "don't ask again for anything" (Grok), so no tap can allow everything. You can still pick them in the terminal.
- It sends nothing to the internet, except [notifications on your phone](#on-your-phone) and [questions to GitHub about your pull requests and issues](#pull-requests-and-checks), after you turn them on. It has no account, no tracking and no AI of its own. All text on the cards comes from the logs and the screens of your agents.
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
| `pullRequests` | off | ask GitHub for the pull request and the checks of each branch, and for issues, with your program `gh` |
| `points` | on | save the files before each message that you send with TokTok, and after each answer, so that you can go back |
| `awake` | on | a Mac stays awake while a phone has access, or while a planned job or the end of a limit comes in the next 12 hours |
| `onlyFolders`, `hideFolders` | empty | which projects TokTok shows |
| `unsetEnv` | empty | names of variables to remove when TokTok starts an agent, for example an API key |
| `port` | 4747 | the port |

The colors are not in this file: each browser keeps its own choice. **Settings > Look** has 14 themes, or the colors of the system (dark or light).

More options for one run: `toktok --only <folder>`, `toktok --port <number>`, `toktok --no-open`. See `toktok --help`.
