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

TokTok uses no packages. Please keep it that way.

| Folder | What is in it |
| --- | --- |
| `bin/` | the `toktok` command |
| `src/` | finds the agents, reads their logs and screens, types the answers |
| `public/` | the page |
| `test/` | the tests |

## Add an agent

1. Add one entry in `src/kinds.js`.
2. If the agent writes a log, add a reader in `src/logs/`.
3. Copy a real screen of its menu into `test/screen.test.js`, and add a test for it.

If an agent changes its menu, add the new screen to the tests first.

## Words

Write short sentences and simple words in the page and in the docs. We follow [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org).
