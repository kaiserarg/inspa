---
title: Install and update
description: Download Inspa for Windows or Mac, and keep it up to date.
search: Install Inspa on Windows or Mac
about: Download Inspa for Windows or Mac, for free. How to install, update and remove it.
section: Start here
order: 30
---
## Download

| Your computer | File |
| --- | --- |
| Windows, 64-bit | [Inspa {{version}} for Windows]({{windows}}) |
| Mac with an Apple chip (M1 or later) | [Inspa {{version}} for Apple chip]({{mac-apple}}) |
| Mac with an Intel chip | [Inspa {{version}} for Intel chip]({{mac-intel}}) |

Macs need macOS 12 or later. To see which chip yours has, open the Apple menu and choose __About This Mac__. [What's in this version](https://github.com/kaiserarg/inspa/releases/tag/v{{version}})

Your computer warns you the first time. Inspa isn't signed with a Microsoft or Apple developer certificate yet, so both say they don't know who made it. Only go past the warning for a file you downloaded from the links above.

## On Windows

1. Open the file you downloaded.
2. If you see "Windows protected your PC", choose __More info__, then __Run anyway__.
3. Follow the installer, then open Inspa from the Start menu.

## On a Mac

1. Open the file you downloaded and drag Inspa to Applications.
2. Open Inspa. When macOS blocks it, close the message.
3. Open __System Settings__, then __Privacy & Security__. Scroll down and choose __Open Anyway__.

The button is there for about an hour after you tried to open Inspa. If it's gone, open Inspa again.

## What else you need

- __Git__, which Inspa uses to save versions of your work. If it's missing, Inspa says so and helps you get it.
- __Your own AI__, only for the chat. See [set up your AI](agents.html).

Node comes with Inspa. Inspa installs the packages your project needs when you open it, so the first time takes longer and needs the internet.

## Update

This version can't update itself. Download the newer one from this page and install it over the one you have. Your projects and designs stay.

## Remove

On Windows, remove Inspa under __Installed apps__ in Settings. On a Mac, move it from Applications to the Trash.

In your projects, Inspa keeps its designs and history in a folder called `.inspa`. Export or put in anything you want to keep before you delete that one.

Inspa's own settings, with your sign-ins and keys, stay in the folder `%APPDATA%\inspa` on Windows and `~/.config/inspa` on a Mac. Delete it to remove those too.

## The inspa command

Some engineers also want Inspa in the terminal. On a Mac, open the __Inspa__ menu at the top of the screen and choose **Install the inspa command**. On Windows, run Inspa from its source. [Commands](cli.html) says what it can do.

From your app's folder, `inspa doctor` looks at Node, the start command, Git, GitHub and your AI, and says how to fix what's missing. It only reads files.

## Run it from the source

For people who want to read or change Inspa itself. This is the newest code, which can be ahead of the download and less tested. You need [Git](https://git-scm.com) and [Node 22](https://nodejs.org).

```sh
git clone https://github.com/kaiserarg/inspa.git
cd inspa
npm ci
npm run build
```

Then start it from any folder:

```sh
node /path/to/inspa/packages/cli/bin/inspa.js
```

It opens in your browser at `http://127.0.0.1:4400`, or the next free port. If you started it in an app's folder, that app comes first in the list. Stop it with [[Ctrl]] [[C]].

These docs write that command as `inspa`. To have it that short yourself on a Mac, add an alias to your shell's settings:

```sh
alias inspa="node /path/to/inspa/packages/cli/bin/inspa.js"
```

To update, run `git pull`, `npm ci` and `npm run build` in the `inspa` folder. To remove it, delete the folder.

Ready? The [quickstart](quickstart.html) takes you to your first change.
