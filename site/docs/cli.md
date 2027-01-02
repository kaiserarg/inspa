---
title: Commands
description: What Inspa can do from the terminal.
section: Reference
order: 20
---
You need none of this to design. On a Mac, the app puts the command on your computer: open the __Inspa__ menu at the top of the screen and choose **Install the inspa command**. On Windows, or when you [run Inspa from its source](install.html#run-it-from-the-source), `inspa` here stands for `node /path/to/inspa/packages/cli/bin/inspa.js`. Add `--help` to any command for all it takes.

| Command | What it does |
| --- | --- |
| `inspa` | Opens Home, with your projects. The app whose folder you're in comes first |
| `inspa canvas` | Opens this folder's canvas right away, without Home |
| `inspa doctor` | Checks your computer and this project, and says how to fix what's missing |
| `inspa init` | Adds the [build plugin](supported-apps.html#the-build-plugin). With `--agent`, connects [your own agent](mcp.html) |
| `inspa mcp` | The server your own agent talks to |
| `inspa check` | Finds new colors and sizes in your changes that [bypass your own](design-system.html#check-the-work) |
| `inspa run "<request>"` | Makes a change the way a message in the chat does, [without opening the editor](#ask-for-a-change) |
| `inspa engine` | Shows how your AI works on this project, and [swaps it for another way](engine.html) |
| `inspa open <pull request>` | Gets a GitHub pull request's branch and opens it, once you confirm |
| `inspa review <file>` | Opens a design that came as one file, to look around in. You don't need its project, and nothing is installed |
| `inspa where` | How the command is reached on this computer |

For a folder of HTML and CSS there are two more: `inspa export --zip` writes the site as a zip, and `inspa handoff "<title>"` makes a package for engineers.

## Options for opening an app

These go with `inspa canvas`, and most with `inspa` too.

| Option | What it does |
| --- | --- |
| `--url <address>` | Use an app that's already running. Nothing is detected or started |
| `--app <name>` | Which app to open, in a repository with several |
| `-p`, `--port <port>` | The port for Inspa. 4400 if you don't say, or the next free one |
| `--no-open` | Print the address and don't open the browser |
| `--no-proxy` | Open your app directly. For apps that have the build plugin |
| `--keep-headers` | Leave your app's security headers exactly as they are |

## Ask for a change

`inspa run "Add a billing page with the last invoices"` starts your app, lets your AI make the change, checks the result and stops your app again. The change is in a new [design](designs.html), so your own files stay as they are until you put it in your app. When the project is open in Inspa, the change goes into the design you have open.

Add `--page /settings` to say which page you mean, and `--json` for a result a script can read.

## Checks for a script

`inspa doctor --json` prints the checks as JSON. `inspa check --format json` does the same for the design check, and `--fail-on error` sets when it counts as failed.
