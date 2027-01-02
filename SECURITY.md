# Security

What Inspa can touch, what leaves your machine, and how to report a problem.
This page is written for the security or IT reviewer signing off on Inspa for a design team.
Every claim below points at the code that enforces it, so you can check it yourself.
If the code and this page disagree, the code wins and this page has a bug: please report it.

## Threat model in one paragraph

Inspa's local CLI runs on an editor's own machine, with that editor's own git, `gh` and coding-agent credentials.
The assets worth protecting are the **source code on disk**,
the **editor's credentials** (git remote, `gh`, Claude Code login) and the **integrity of the repo** (nothing should be pushed or merged that the editor didn't ask for).
The attackers we design against are (1) **a malicious website open in the same browser** that tries to reach the local server (CSRF, DNS rebinding),
(2) **another device on the network**,
and (3) **a coding agent that goes off-script** (prompt injection from file contents, or a plain mistake) and tries to run commands,
reach the network or edit files outside the project.
Out of scope:
an attacker who already runs code as the editor's OS user (they can read the files and credentials directly), and the security of the agent provider itself.

## 1. Local server surface

`inspa` starts one HTTP server that serves the Inspa UI and its API (`packages/cli/src/server.ts`).

- **Loopback only.**
  It binds to `127.0.0.1` by default, so other devices on the network can't connect.
  The per-variant dev servers it starts are also on loopback (`packages/core/src/devserver.ts`).
- **Host check (anti DNS rebinding).**
  Every request, including static files and WebSocket upgrades, must carry a `Host` of `127.0.0.1:<port>`, `localhost:<port>` or `[::1]:<port>`.
  Anything else gets `403` (`packages/cli/src/guard.ts`, from #145).
- **Origin check (anti CSRF).**
  Every `POST`/`PUT`/`PATCH`/`DELETE` and every WebSocket upgrade must come from the UI's own `Origin`,
  or carry the per-session `X-Inspa-Token` header (a random 24-byte token, generated at start-up and never served to any page).
  Missing or foreign Origin without the token gets `403`.
- **JSON only for mutations.**
  Mutating requests need `Content-Type: application/json` (`415` otherwise).
  That forces a CORS preflight, which the server never answers, so a cross-site form or `fetch` can't sneak through.
- **What the API can do:** read the project's design tokens and config, count a component's uses,
  run an edit through the agent (and cancel it), create and clean up variant worktrees,
  and hand off a picked variant (push its branch, open a draft PR).
  It also opens a patch file as a design, after the person was asked. Files outside the project, in `.git` or `.inspa`, links and
  very large files are refused first (`packages/core/src/session/open-patch.ts`). The patch's own code then runs like the project's.
  It does not expose a shell or arbitrary file reads:
  static files are served only from the built UI directory, and paths that escape it get `403`.

## 2. What the coding agent may do

Edits come from the editor's own agent.
The Claude adapter (`packages/agents/src/claude.ts`) runs the Claude Agent SDK with these restrictions:

- **Allowed tools:** `Read`, `Edit`, `MultiEdit`, `Write`, `Glob`, `Grep`, `LS` (`ALLOWED_TOOLS`).
  Nothing else.
- **Disabled outright:** `Bash`, `BashOutput`, `KillShell` (no shell), `WebFetch`, `WebSearch` (no web access by the agent's tools), `Task` (no sub-agents), `NotebookEdit` (`DISALLOWED_TOOLS`).
- **MCP servers the person added:** only theirs, never a project's own (`packages/cli/src/mcp-servers.ts`). They start with the tools that say they only read (`mayUseExtra` in `packages/agents/src/extra-servers.ts`), and are left out of guests' runs. Keys are in `mcp-servers.json` (0600) in the person's settings folder and reach the agent through its environment, never a command line. A server that is a program runs with the person's own rights.
- **Keys of AI services:** a key pasted under **Use another AI** is in `model-keys.json` (0600) in the same folder, never in a project (`packages/core/src/model-keys.ts`). Inspa sends it over https to the service it is for, once to check it. After that, each run on that service gets it in the environment of the Claude Code process, which sends it to that same service (`packages/agents/src/model-services.ts`). Removing the service in Inspa deletes the key from the file.
- **Keys of libraries:** a key given in Add a library is in `registry-keys.json` (0600) in the same folder. It is sent over https to the library's own site and folder only (`packages/cli/src/registry-keys.ts`), never along a redirect out of it, and is taken out of what the library answers. The project's `components.json` names a variable in its place, which Inspa never looks up. The agent doesn't get it.
- **Paths checked against the project.**
  Every tool call goes through `checkToolUse`, which denies any `file_path` / `path` / `notebook_path` that resolves outside the project directory (`cwd`), including via `..`.
  Unknown tools are denied too, so a tool the SDK adds later is off until we allow it.
- **Project settings only.**
  The SDK loads only the project's own Claude settings (`settingSources: ["project"]`), in the default permission mode, with a turn cap (30 by default).
- **Narrower for a one-element edit.**
  An edit on one element runs scoped: read and edit tools only, only on that element's own files, at most 6 turns.
  If it cannot finish there, it runs once more with the limits above (`packages/agents/src/mode.ts`).
- **A process kept for the design session.**
  Single edits are sent to one Claude Code process per project folder, which is started when you select an element and stopped after 5 minutes idle or when Inspa exits.
  Its tool list and settings are the ones above, and every tool call is checked against the edit that is running;
  between edits every tool call is refused.
  Set `INSPA_WARM_AGENT=0` to start a new process for every edit instead (`packages/agents/src/claude-warm.ts`).
- **Codex and Cursor have a shell.**
  The limits above are the Claude adapter's. Codex and Cursor can run commands, and Inspa hears of a command only as it starts, so what confines it is the agent's own sandbox.
  - Codex (`packages/agents/src/openai.ts`) runs in its `workspace-write` sandbox: it writes only in the project, its commands have no network, and web search is off. Codex's commands can read files outside the project, anywhere the person's user can. Left out are the running Inspa's address and token and Inspa's own key files, where the installed Codex can leave files out. On Windows, with the `unelevated` sandbox chosen in Codex's own settings, no file is left out and commands reach the network.
  - Cursor (`packages/agents/src/cursor.ts`) runs with `--force --sandbox enabled`. Cursor and the person's settings in it decide what its commands can read and reach.
  - A file either one reports touching outside the project (for Codex, only a change) fails the run. That is a check after the fact, and it doesn't see what a command did.
- **No AI in tests.**
  `INSPA_AGENT=fake` uses a deterministic fake agent that never touches the network; all of Inspa's tests use it.

## 3. What leaves the machine

| Traffic | When | Credentials |
| --- | --- | --- |
| The agent's own traffic to its provider (e.g. Claude Code → Anthropic): your prompt, the selected element's source context, the project's tokens, and the files the agent chooses to read | Each point-and-prompt edit or variant | The editor's own sign-in to Claude Code, Codex or Cursor, or a key they already have in their environment. For a service added under **Use another AI**, the key pasted there, which Inspa keeps on this computer and sends to that service (section 2) |
| The comments on your open pull request | While a design with an open pull request is open | Your own `gh` sign-in |
| A Figma frame's address | You import a Figma design | Your Figma token |
| What the agent sends to an [MCP server](site/docs/mcp-servers.md), which can include parts of your project | You added that server, and the agent uses it | The key you gave that server, if any |
| **Sign-in to Inspa Cloud** (`packages/cli/src/cloud-auth.ts`): this computer's name, so the token can be told apart | You sign in | Returns a token, kept in `credentials.json` (0600) in your settings folder |
| **Share** (`packages/cli/src/share.ts`): a build of the app with sample data (section 4), the names, addresses and sizes of the pages you pick, the project's name (see below), and the link's name, password, comments setting and note | You press **Create link** or **Update link** | The Inspa Cloud token |
| **Share** with **This project's GitHub** chosen (`packages/cli/src/share-github.ts`): the same build, the names, addresses and sizes of the pages you pick, the design's name, your name in git, your note and the id of the pull request's newest commit if the design is made from it, to **your** repository under `refs/inspa/review/<pull request>`. Nothing goes to Inspa Cloud | You press **Create link** or **Update link** | Your own git and GitHub credentials |
| **Review** of a design kept in a GitHub repository (`packages/cli/src/launcher/pull-review.ts`): which repository and pull request. Inspa downloads the design's built pages, and nothing of the project. They run in a sandboxed frame on an address of their own, where they can't reach Inspa or your files | You press **Review**. While the design is open, Inspa asks GitHub now and then if there is a newer version, and downloads it when you press **Open it** | Your GitHub sign-in in Inspa, or none for a public repository |
| **Comments** on such a design (`packages/cli/src/launcher/pull-comments.ts`): your words, the page and the part they are on and the design's version, and **Looks good** or **Needs changes**, as comments on the pull request. The verdict is a review, which GitHub counts as an approval or a request for changes, only while the pull request's newest commit is the one the design was made from, and for that commit. Otherwise it is a comment. Until then they are only in `review-drafts` in your settings folder (0600). Comments already there are read from GitHub and shown as text | You press **Send to GitHub**, after Inspa showed you what goes. While the design is open, Inspa reads the comments now and then | Your GitHub sign-in in Inspa |
| What you do with your links: the project's name to list them, your answers to comments, and changes to a link's settings | While you are signed in and did not choose to keep the project's designs in its GitHub. In a project that allows GitHub only (section 4): its name to list them, and turning off or deleting one | The Inspa Cloud token |
| **Keep in Inspa Cloud** (`packages/cli/src/context-cloud.ts`): a copy of one piece of context, with its file name, title, kind, size and SHA-256, and the project's name. A video goes with the picture of its moments | You choose it on that piece | The Inspa Cloud token |
| The project's name, to list what you keep there | While you are signed in and look at your context | The Inspa Cloud token |
| `git push` of the handoff branch to **your** remote, and `gh pr create --draft` with before/after screenshots, the designer's notes and, if they tick **Add the share link**, the link's address, version and note (never its password) | Only when the editor picks a variant and hands it off | The editor's own git and `gh` credentials |
| **Report a problem** (`packages/editor/src/help/report.ts`): the words shown under **Your report**, which are what you wrote and, unless you untick them, lines about Inspa and your computer and your app's log (home folder names are taken out of the log) | You press **Continue on GitHub**. Inspa first asks GitHub whether it takes reports, then opens the report there in your browser. It is public once you post it | Your own GitHub account, in your browser |
| The desktop app asks GitHub for the newest release's `latest.json`, and downloads that version if it is newer. GitHub sees the computer's address, as with any download; nothing about you or your projects is sent | 8 s after it opens and every 4 hours after that, in a build that carries an update key | None |

Inspa also fetches what you ask it for: a link you save as context, a project you clone, a package you install, a sign-in.
Your app does what it always does, so if it calls your servers, it still does on the canvas.
Inspa has **no telemetry**, no analytics and no crash reporting.
An update is installed only when the person presses **Restart and update**, and only if its signature matches the public key built into the app (`apps/desktop/src-tauri/src/updater.rs`).
It never merges a PR; engineers review and merge in GitHub as usual.

The project's name in Inspa Cloud is the folder's name and a short tag, so that two folders of one name stay apart. The tag is a hash of the repository's address, or random where there is none; the address itself is not sent. It is kept in `.inspa/cloud-project.json`.

## 4. Share links and Inspa Cloud

Inspa Cloud is a separate service, and its code is not in this repository.
This section covers what Inspa on your computer sends to it and reads back, which you can check here.
It is used only for **Share**, when you choose to keep the design there, and **Keep in Inspa Cloud**. It needs an account.

A project can rule it out: with `"share": "github"` in its `inspa.config.json`, the local server sends no design and no
context to Inspa Cloud, whatever the page or a command asks (`packages/cli/src/share-policy.ts`). Another value, or a file
that can't be read, counts as the same. Links and context that are there already can still be read and deleted, and links
turned off.

### What a share link holds

Inspa builds the app on your computer and sends the built files (`packages/core/src/pages/snapshot.ts` and `build.ts`).

- **The build, not only the pages you pick.**
  A Vite, React Router or TanStack Start app's link holds what its build makes, whichever pages you pick.
  A Next.js app's holds every page it exports, unless the build is big: then the other pages are left out, and the scripts stay.
  An HTML/CSS project is not built: its web files go as they are written.
  Dotted names (such as `.env` and `.git`), `node_modules`, package manifests and the top-level `inspa/` folder are not copied from it.
  Source map files are left out.
- **Sample data.**
  The project's saved data files go with the link, also those you or the agent wrote.
  Data recorded from a real API is left out, and so is a file that looks like it holds a key (`packages/cli/src/share-data.ts`).
- **Data loaded during the build.**
  For Next.js, React Router and TanStack Start apps, pages are made while the app is built.
  Whatever they load then is in the link, and it can be real data. The Share menu says so.
- **A check for keys.**
  Before anything is sent, every file is searched for text shaped like a key or token, and for the values of the
  variables a build puts into browser code (such as `VITE_*` and `NEXT_PUBLIC_*`) (`packages/core/src/pages/scan.ts`).
  A match stops the share.
  It finds nothing else: personal or business data in a page is not noticed.

### Who can open a link, and what comes back

Anyone with the link can open it. You can give it a password, or turn it off.
If comments are allowed, people who open it can leave them.
Inspa reads the link back: each comment with its author's name, its words, its page and the words of the element it is on,
how many people opened it, and who said it looks good or wants changes (`packages/protocol/src/commands/share.ts`).
A comment reaches your agent only when you press **Ask Inspa** on it and send the message.

**Deleting a link deletes its comments**, together with its versions. Turning it off deletes nothing.

### What Keep in Inspa Cloud holds

Only the pieces of context you pick, one at a time, each a copy of the file: a link's saved excerpt, pasted text,
a chat, a picture, a video or another file.
Nothing goes there by itself, and a change on your computer is not sent until you choose it again.
They are in your own account, not on any link, and you can take each one out.

## Reporting a vulnerability

Please **don't open a public issue** for a security problem.
Use GitHub's private vulnerability reporting on this repository (**Security → Report a vulnerability**:
<https://github.com/kaiserarg/inspa/security/advisories/new>). Include what you found, how to reproduce it, and
what an attacker could do with it. If that link doesn't work (the setting may not be switched on yet), open a
public issue titled **"security contact request"** with no details, and we'll reach out to arrange a private
channel. We'll acknowledge the report, fix it on a branch, and credit you if you'd like.
Inspa is pre-release, so fixes land on `main`; there are no older versions to patch.
