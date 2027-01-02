---
title: For engineers
description: Got a pull request from Inspa? What it wrote, what is in it, what stays out, and how to ask for changes.
search: For engineers: pull requests from Inspa
section: Work with your team
order: 30
---
A designer changed your app in Inspa, a design tool where the running app is the canvas. Review, finish and merge the pull request as always. Inspa never merges.

## What it writes

Changes go into your app's own source.

- __Changes by hand__ are written the way your code already styles things: Tailwind classes, CSS files, CSS Modules or inline styles.
- __Changes the designer asks for in the chat__ are made by their AI, which is told to use your existing components and design tokens.
- __Dependencies:__ the AI is told to use what the project has. When a request truly needs a new package, it adds it to `package.json` and Inspa installs it. In **Visual only** mode it is told not to touch dependencies or logic.

## The branch and the pull request

The designer works in a copy of the app called a design. Its branch is `inspa/<name-of-the-design>`, and the pull request goes into the branch set under **Settings**, **Pull requests go into**. With nothing set there, that is the branch the designer had checked out when the design began.

The pull request is a draft, unless the designer unticks **Open as a draft** or GitHub has no drafts for the repository. Its description has:

- each step, in the designer's words or as a short account of the edit, with the files it changed
- **Behaviour change** on steps that change logic, not only looks. Review those as code
- the designer's notes
- a design check, such as colors or sizes written out where your app has a token
- pictures of before and after, when they could be taken
- the design's share link, if the designer ticked **Add the share link**

It can also list new pages, and what only looks as if it works. Sending again adds a commit: Inspa doesn't rewrite the branch.

## What stays out

The pull request holds what the design changed in your app. It leaves out:

- changes that were undone, and prototypes
- anything under `inspa/`, Inspa's design folder
- files git ignores

## What it puts in your project

- `.inspa/`: the designer's designs (git worktrees), chats, history, settings and caches. It has its own `.gitignore`, so git leaves it out and yours isn't changed. The one exception is `.inspa/rules.md`, the team's rules for the AI, which you can commit.
- `inspa/`: only for some features, such as drafts of new pages. It is meant to be committed by you. If it holds recorded API data in `inspa/fixtures/`, check that for private data first.
- Local `inspa/…` branches, one for each design.

## What the AI may do

In the chat, the designer chooses how freely it edits: **Ask before edits**, **Visual only** or **Auto**.

With Claude, and the services that run through Claude Code, it only reads and edits files inside the project and looks at pages. It has no terminal and no web access. Codex and Cursor can run commands, inside their own sandbox. Codex's commands can read files outside the project, but change files only inside it. [What each AI can do](security.html#what-the-ai-can-do) has the details.

The designer can add [MCP servers](mcp-servers.html), and can connect [an agent of their own](mcp.html). That agent follows its own settings.

## Where the pictures are

Not on the branch, so merging adds no images to your history. Inspa pushes them with the branch, on the ref `refs/inspa/screenshots/<name>`. After review you can delete the ref, and the description's pictures may then stop loading:

```sh
git push origin :refs/inspa/screenshots/<name>
```

## Do you have to change anything?

Usually not. A Vite app opens as it is. The [build plugin](supported-apps.html#the-build-plugin) is needed in two cases: React 19.0, and picking parts drawn by a Server Component in the Next.js App Router. It helps too when Inspa can't tell where something on a page comes from.

The plugin marks each element with its file and line, so a click in Inspa finds the code. By default it does that in development, not in production builds. `inspa init` shows the change to your build settings and asks before writing it. It then tells you the command that installs the plugin. `inspa init --remove` takes the change out.

## Open the work

In the app, press **Clone from GitHub** on Home to get the repository. To open one pull request, use [the inspa command](install.html#the-inspa-command):

```sh
inspa open https://github.com/owner/repo/pull/12
```

It shows who made the pull request and from where. <!-- before 0.2.30 -->Once you press **Open**, it<!-- end --><!-- from 0.2.30 -->If the design is [kept beside it on GitHub](share.html#keep-it-in-your-own-github), press **Review** to look around in it without the project. Once you press **Edit**, it<!-- end --> gets the branch in a folder of its own, installs, starts the app and opens the editor. This runs the project's code, so check who it is from.

## Ask for changes

Comment on the pull request, on a line or on the whole thing. While the design is open, Inspa shows the designer your comments in **Chat**. They press **Ask to fix**, their AI makes the change, and the same pull request gets it. If you aren't on the project's team, or the design has other changes the pull request doesn't have yet, the fix waits until they press **Send to pull request**.

Inspa doesn't reply to comments or resolve them.

Next: [export and pull requests](export.html), as the designer sees it, and [privacy and security](security.html).
