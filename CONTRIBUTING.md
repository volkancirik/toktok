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
| `npm run test:package` | installs TokTok in a new folder, and runs the command |
| `npm run test:page` | uses the page in Chrome, as a computer and as a phone |

GitHub also looks for keys and private text in all commits, and for unsafe code (CodeQL).

| Folder | What is in it |
| --- | --- |
| `bin/` | the `toktok` command |
| `src/` | finds the agents, reads their logs and screens, types the answers |
| `public/` | the page |
| `test/` | the tests |
| `ci/` | the checks that need an installed package or a browser. `node ci/prices.js` gets the new list prices of the models |

## Add an agent

1. Add one entry in `src/kinds.js`.
2. If the agent writes a log, add a reader in `src/logs/`.
3. Copy a real screen of its menu into `test/screen.test.js`, and add a test for it.

If an agent changes its menu, add the new screen to the tests first. The windows of commands such as `/usage` are in `test/windows.json`.

If an agent gets a new command, add it to `src/commands.json`.

## Words

Write short sentences and simple words in the page and in the docs. We follow [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org).
