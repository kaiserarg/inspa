---
title: Quickstart
description: From nothing to your first change in an app you already have.
section: Start here
order: 20
---
You need [Git](https://git-scm.com) and [Node 22](https://nodejs.org), which brings npm.

You type the commands on this page into a terminal, an app that runs what you type. On a Mac it is called Terminal, on Windows PowerShell. Paste one line at a time, press [[↵]] and wait for it to finish.

## 1. Get Inspa

There is no download yet, so you build it once from its source:

```sh
git clone https://github.com/kaiserarg/inspa.git
cd inspa
npm ci
npm run build
```

## 2. Open your app

Go to your app's folder and start Inspa from there. `cd` means go to a folder. This goes from the `inspa` folder to one called `my-app` next to it, so put your own app's folder in its place:

```sh
cd ../my-app
node ../inspa/packages/cli/bin/inspa.js
```

Inspa opens in your browser with your app first in the list. Open it. Inspa starts your app with its own start command, or uses it as it is if it's already running, and lays its pages out on the canvas. Leave the terminal open while you work. To stop Inspa, press [[Ctrl]] [[C]] there.

Each project and design opens in a tab of its own at the top of the window, next to Home, so you can have two open and go back and forth.

Opening a project changes none of its files.

> No app at hand? Choose **New project** on Home. It starts a real React app on your computer.

## 3. Change something

1. Choose **Edit** at the bottom, or press [[E]].
2. Click a heading on any page.
3. Pick another weight or color in the panel on the right.
4. Double-click the words to rewrite them.

![A heading in a flower shop app is made bigger and its last word rewritten](film:hand)

Your first change starts a **design**: a copy to work in. Your original app stays as it is.

## 4. Ask for something

Write what you want in the message box and send it. The first time, Inspa asks you to [set up your AI](agents.html).

Send with [[⌘↵]] to get [three versions](versions.html), each on a page of its own.

## 5. Get it out

**Export**, at the top right, makes a pull request, images, a patch file or a zip file. To put the change in your app's own files, open the design's name at the top and choose **Put in app**. See [export and pull requests](export.html).
