---
name: toktok
description: Opens TokTok, a local web page that shows all open coding agents (Claude Code, Codex, Cursor, OpenCode, Antigravity, Gemini, Grok and others) as a vertical video feed. The agent that needs input comes first. Use it when the user types /toktok, asks "what are my agents doing", asks which agent waits for them, or wants to watch or answer many agents from one place.
---

# TokTok

TokTok shows each open agent as one full-screen card on a phone screen. The user scrolls, answers with a tap, and sends messages. All answers go into the real terminal of that agent.

## Start it

Run this. It starts TokTok in the background and returns at once:

```sh
toktok
```

It opens the page in the browser. If TokTok runs already, the command only opens the page again. `toktok status` tells if it runs, and `toktok stop` stops it.

If the command does not exist, ask the user to install it: `npm install -g github:volkancirik/toktok`. TokTok needs Node 22.13 or newer.

## Options

- `toktok --only <folder>`: show only the agents in this folder.
- `toktok --port <number>`: use another port. The default is 4747.
- `toktok --no-open`: do not open the browser.
- `toktok --demo`: made-up agents, to show TokTok.

## Rules for you

- `~/.toktok/token` holds a secret key. A person with this key can type into the user's terminals. Do not read it, post it or send it.
- Do not answer the questions of other agents for the user. TokTok exists so that the user decides.
- Do not turn on phone access for the user. If the user asks for TokTok on a phone, say: run `toktok phone` in a terminal of your own, and scan the code. The code is private, so you must not see it.
- Settings are in `~/.toktok/config.json`. The user can change all of them on the Settings page. Change the file only when the user asks, and only while TokTok is stopped.

## If an agent does not show

1. The agent must run in iTerm2 (macOS) or in tmux.
2. The first time, macOS asks if TokTok may control iTerm2. The user must allow it: System Settings, Privacy & Security, Automation.
3. Look at `onlyFolders` and `hideFolders` in the settings.
