---
title: Privacy and security
description: What Inspa can touch, and what leaves your computer.
search: Privacy and security
about: What Inspa can touch on your computer, what leaves it and where that goes. No analytics, and no Inspa account needed.
section: Reference
order: 40
---
## What leaves your computer

| What | When | Where it goes |
| --- | --- | --- |
| Your message, and the parts of your code and pictures of pages the AI reads, with the [context](chat.html#context) you saved | You ask in the chat, or make a change that needs the AI | The AI you set up |
| What the AI sends to an [MCP server](mcp-servers.html), which can include parts of your project | You added that server, and the AI uses it | That server |
| The address of a Figma frame, with your Figma token | You import a Figma design | Figma |
| A build of your app with sample data. Data recorded from a real API is left out. For Next.js, React Router and TanStack Start apps, the build also holds data its pages load while it is built, which can be real. Check for anything private first | You press **Share** and make a link | <!-- before 0.2.30 -->Inspa Cloud<!-- end --><!-- from 0.2.30 -->Where you chose to keep it: Inspa Cloud, or your own repository on GitHub<!-- end --> |
| A piece of [context](chat.html#context) | You choose **Keep in Inspa Cloud** on it | Your own account on Inspa Cloud |
| A branch, pictures of before and after and, if you tick it, your share link | You create a pull request | Your own repository on GitHub |
| What you write and, unless you untick them, lines about Inspa and your computer and your app's log. **Your report** shows the exact words | You press **Continue on GitHub** in **Report a problem** | GitHub. It is public once you post it |

While a design with an open pull request is open,<!-- from 0.2.30 --> or one you made on a pull request you opened in Inspa,<!-- end --> Inspa asks GitHub for the comments on it, with your own GitHub sign-in. When you press **Ask to fix**, that comment goes to the AI too.

Inspa also fetches things when you ask for them: a project you clone, a package you install, a sign-in.

The desktop app doesn't look for updates yet: you [download a newer one yourself](install.html#update).

That's all. Inspa sends no analytics and no crash reports. You only need an account to keep links or context on Inspa Cloud, and those are by invitation for now. You can [join the waitlist on the sign-in page]({{cloud}}#waitlist).

<!-- from 0.2.30 -->
To rule out Inspa Cloud for a project, for everyone who works on it, see [Allow GitHub only](share.html#allow-github-only).
<!-- end -->

Your app itself does what it always does. If it calls your servers, it still calls them on the canvas.

## On a shared link

This is about links on Inspa Cloud.

- Comments, answers and the names on them can be read by everyone who opens the link. A comment a team member marks __Team only__ is for the team.
- A comment or answer sent from the link page keeps the size the design was shown at, and the browser and system in words. Only the person who shared the design, and their team, see them.
- A visitor gets a cookie, so that they can edit and delete what they wrote. The person who shared the link sees how many visitors it had.
- Shared designs run on another address than the one you sign in on, so a design can't reach your sign-in.
- If you add a Slack webhook, Inspa Cloud sends messages about your links to your Slack.
- __New issue in__ and __For an agent…__ send nothing by themselves: your browser opens the issue page, or copies the text.
- You can [delete your account](share.html#your-brand-and-your-account) and what is in it.

## On your computer

- Inspa's server answers to your own computer only. Nobody else on your network can reach it.
- It checks where each request comes from, so a website you have open can't use it.
- [Context](chat.html#context) you save, like a call transcript, is kept with the project on this computer, and git leaves it out. It goes to Inspa Cloud only when you choose that, one piece at a time.
- Keys you paste are kept in your own settings folder, outside your projects, in a file only your user can read.

## What the AI can do

In the chat it can read and edit files in your project and look at your pages. What else it can do depends on which AI you use.

Claude, and the services that run through Claude Code, have no terminal and no web access. Requests for files outside the project are refused.

Codex and Cursor can run commands. Inspa can't check a command before it runs, so their own sandbox sets the limits:

- __Codex__ can change files only in your project, but its commands can read files outside your project, anywhere your user can. What it reads goes to the AI. It can't search the web, and its commands can't reach the internet. The exception is Windows with the `unelevated` sandbox chosen in Codex's own settings: there, they can.
- __Cursor__ runs with its sandbox turned on. Cursor and your settings in it decide which files outside your project and which websites it can reach. Inspa stops it when it reports opening or changing a file outside the project, but doesn't see what a command does.

If the AI must not be able to read the rest of your computer, use Claude or a service that runs through Claude Code.

An [MCP server](mcp-servers.html) you add yourself reaches further. A server that runs on your computer is a program with your own rights, so none of these limits hold for it.

Your code, or a comment on a pull request, can still contain text that tries to mislead an AI, so read its changes before you merge them.

An agent you [connect yourself](mcp.html) follows its own settings, not these.

## What Inspa never does

- merge a pull request
- push to your main branch
- put passwords, keys or installed packages in the code you export

## For a security review

[SECURITY.md](https://github.com/kaiserarg/inspa/blob/main/SECURITY.md) has the details, and points at the code behind each claim.

To report a security problem, please don't put the details in a public issue. Open an [issue](https://github.com/kaiserarg/inspa/issues) titled "security contact request" with nothing else in it, and we'll arrange a private way to talk.

Back to the start: [Welcome to Inspa](index.html).
