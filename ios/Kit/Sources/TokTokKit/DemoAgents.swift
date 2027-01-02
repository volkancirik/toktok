// Made by ci/app-demo.js from src/demo.js. Do not change it by hand: run "node ci/app-demo.js" again.
// swift-format-ignore-file

extension DemoComputer {
  /// The agents of the demo, in the order of need, as the live events of TokTok give them.
  static let agents = ##"""
[
 {
  "key": "demo-1",
  "kind": "claude",
  "label": "claude-code",
  "title": "Remove the old price tables",
  "folder": "bakery-shop",
  "group": "waiting",
  "state": "approval",
  "why": "Waits for approval, 6 min",
  "facts": "Edited 1 file, 41 tests pass",
  "branch": "main",
  "menu": {
   "kind": "approval",
   "title": "Do you want to proceed?",
   "command": "rm -r src/old-prices",
   "sig": "d1",
   "options": [
    {
     "label": "Yes"
    },
    {
     "label": "Yes, and don't ask again for rm commands in bakery-shop"
    },
    {
     "label": "No, and tell Claude what to do differently"
    }
   ],
   "loss": {
    "count": 3,
    "lines": 1284,
    "files": [
     {
      "file": "src/old-prices/2023.json",
      "lines": 902,
      "bytes": 40000
     },
     {
      "file": "src/old-prices/2022.json",
      "lines": 361,
      "bytes": 16000
     },
     {
      "file": "src/old-prices/index.js",
      "lines": 21,
      "bytes": 600
     }
    ]
   }
  },
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Clean up the price code. Delete what we do not use any more."
   },
   {
    "n": 1,
    "kind": "run",
    "cmd": "grep -rl oldPrice src",
    "out": [],
    "ok": true
   },
   {
    "n": 2,
    "kind": "edit",
    "file": "src/price.js",
    "plus": 0,
    "minus": 1,
    "add": [],
    "del": [
     "import { old } from \"./old-prices.js\";"
    ]
   },
   {
    "n": 3,
    "kind": "run",
    "cmd": "npm test",
    "out": [
     "# pass 41",
     "# fail 0"
    ],
    "ok": true
   },
   {
    "n": 4,
    "kind": "say",
    "text": "Nothing uses the old tables now. I can delete them."
   }
  ]
 },
 {
  "key": "demo-2",
  "kind": "grok",
  "label": "grok",
  "title": "Pick a chart for the rain forecast",
  "folder": "weather-app",
  "group": "waiting",
  "state": "question",
  "why": "Waits for you, 2 min",
  "facts": "",
  "branch": "main",
  "menu": {
   "kind": "question",
   "title": "How do you want to see the rain?",
   "sig": "d2",
   "options": [
    {
     "label": "Bars for each hour",
     "note": "Easy to read on a phone"
    },
    {
     "label": "One line for the day",
     "note": "Shows the trend"
    },
    {
     "label": "Only a sentence",
     "note": "\"Rain from 3 to 5\""
    },
    {
     "label": "Type something else",
     "free": true
    }
   ]
  },
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Add a rain forecast to the home page."
   },
   {
    "n": 1,
    "kind": "say",
    "text": "I have the data. One question before I draw it."
   }
  ]
 },
 {
  "key": "demo-6",
  "kind": "opencode",
  "label": "opencode",
  "title": "Search in all notes",
  "folder": "team-notes",
  "group": "waiting",
  "state": "asks",
  "why": "Asks you, 1 min",
  "facts": "",
  "branch": "main",
  "replies": [
   {
    "label": "Search while you type",
    "key": "1",
    "say": "1"
   },
   {
    "label": "Search after you press Enter",
    "key": "2",
    "say": "2"
   }
  ],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "I want to search in all notes."
   },
   {
    "n": 1,
    "kind": "say",
    "text": "I see two ways:\n\n1. Search while you type\n2. Search after you press Enter\n\nWhich one do you want?"
   }
  ],
  "computer": {
   "id": "demo",
   "name": "Mac mini"
  }
 },
 {
  "key": "demo-5",
  "kind": "cursor",
  "label": "cursor",
  "title": "Show pictures from the camera",
  "folder": "photo-frame",
  "group": "trouble",
  "state": "error",
  "why": "Hit an error, 11 min",
  "facts": "Ran 1 command",
  "branch": "main",
  "error": "The model does not answer (error 529). Try again.",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 1,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Show the newest pictures from the camera."
   },
   {
    "n": 1,
    "kind": "run",
    "cmd": "npm install camera-link",
    "out": [
     "npm error 404 Not Found: camera-link"
    ],
    "ok": false
   }
  ]
 },
 {
  "key": "demo-7",
  "kind": "claude",
  "label": "claude-code",
  "title": "Plan three days in Izmir",
  "folder": "travel-plan",
  "group": "trouble",
  "state": "limit",
  "why": "Limit reached, 3 min",
  "facts": "Edited 1 file",
  "branch": "main",
  "error": "You've hit your session limit",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Plan three days in Izmir. Use the bus and the ferry."
   },
   {
    "n": 1,
    "kind": "edit",
    "file": "plan.md",
    "plus": 4,
    "minus": 0,
    "add": [
     "# Day 1",
     "",
     "The ferry to Karşıyaka",
     "Lunch at the market"
    ],
    "del": []
   },
   {
    "n": 2,
    "kind": "say",
    "text": "Day 1 is ready. I go on with day 2."
   }
  ]
 },
 {
  "key": "demo-8",
  "kind": "grok",
  "label": "grok",
  "title": "Add a sleep timer",
  "folder": "music-player",
  "group": "trouble",
  "state": "checks",
  "why": "A check failed, 2 min",
  "facts": "Edited 1 file, 30 tests pass",
  "branch": "next",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Add a sleep timer to the player."
   },
   {
    "n": 1,
    "kind": "edit",
    "file": "src/timer.js",
    "plus": 1,
    "minus": 0,
    "add": [
     "export const stopAfter = (minutes) => setTimeout(pause, minutes * 60000);"
    ],
    "del": []
   },
   {
    "n": 2,
    "kind": "run",
    "cmd": "npm test",
    "out": [
     "# pass 30",
     "# fail 0"
    ],
    "ok": true
   },
   {
    "n": 3,
    "kind": "say",
    "text": "The sleep timer is ready, and pull request 12 is open."
   }
  ]
 },
 {
  "key": "demo-3",
  "kind": "codex",
  "label": "codex",
  "title": "Make the snake faster at each level",
  "folder": "game-of-snakes",
  "group": "done",
  "state": "done",
  "why": "Finished 4 min ago",
  "facts": "Edited 1 file, 19 tests pass",
  "branch": "toktok/make-the-snake-faster-codex",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "The snake must get faster at each level."
   },
   {
    "n": 1,
    "kind": "edit",
    "file": "src/snake.js",
    "plus": 2,
    "minus": 1,
    "add": [
     "const speed = 5 + level * 1.5;",
     "const turn = Math.max(60, 200 - level * 12);"
    ],
    "del": [
     "const speed = 5;"
    ]
   },
   {
    "n": 2,
    "kind": "run",
    "cmd": "npm test",
    "out": [
     "# pass 17",
     "# fail 2"
    ],
    "ok": false
   },
   {
    "n": 3,
    "kind": "edit",
    "file": "src/snake.js",
    "plus": 1,
    "minus": 1,
    "add": [
     "Math.min(level, 9) * 1.5"
    ],
    "del": [
     "level * 1.5"
    ]
   },
   {
    "n": 4,
    "kind": "run",
    "cmd": "npm test",
    "out": [
     "# pass 19",
     "# fail 0"
    ],
    "ok": true
   },
   {
    "n": 5,
    "kind": "say",
    "text": "Done. The snake gets faster up to level 9, then the speed stays. All 19 tests pass."
   }
  ]
 },
 {
  "key": "demo-9",
  "kind": "claude",
  "label": "claude-code",
  "title": "Make the snake faster at each level",
  "folder": "game-of-snakes",
  "group": "done",
  "state": "done",
  "why": "Finished 7 min ago",
  "facts": "Edited 1 file, 19 tests pass",
  "branch": "toktok/make-the-snake-faster-claude",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 2,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "The snake must get faster at each level."
   },
   {
    "n": 1,
    "kind": "edit",
    "file": "src/snake.js",
    "plus": 1,
    "minus": 1,
    "add": [
     "const speed = [5, 6, 8, 11, 15][level];"
    ],
    "del": [
     "const speed = 5;"
    ]
   },
   {
    "n": 2,
    "kind": "run",
    "cmd": "npm test",
    "out": [
     "# pass 19",
     "# fail 0"
    ],
    "ok": true
   },
   {
    "n": 3,
    "kind": "say",
    "text": "The snake has five speeds now, and all tests pass."
   }
  ]
 },
 {
  "key": "demo-4",
  "kind": "antigravity",
  "label": "antigravity",
  "title": "Import 200 recipes",
  "folder": "recipe-book",
  "group": "working",
  "state": "working",
  "why": "Works now",
  "facts": "Edited 1 file, ran 1 command",
  "branch": "next",
  "replies": [],
  "pinned": false,
  "snoozed": false,
  "hearts": 0,
  "chats": 1,
  "steps": [
   {
    "n": 0,
    "kind": "user",
    "text": "Import the recipes from the CSV file."
   },
   {
    "n": 1,
    "kind": "run",
    "cmd": "head -3 recipes.csv",
    "out": [
     "name,time,serves",
     "Lentil soup,40,4",
     "Potato pie,75,6"
    ],
    "ok": true
   },
   {
    "n": 2,
    "kind": "edit",
    "file": "import.js",
    "plus": 2,
    "minus": 0,
    "add": [
     "const rows = parse(readFileSync(\"recipes.csv\"));",
     "for (const r of rows) await save(r);"
    ],
    "del": []
   }
  ]
 }
]
"""##
}
