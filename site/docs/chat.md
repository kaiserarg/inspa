---
title: Ask in the chat
description: Say what you want, and your own AI changes the real code.
search: Change your app with AI in the chat
about: Say what you want in Inspa's chat, and your own AI changes the real code of your React app.
section: Design
order: 30
---
![The chat is asked to show who owns each deal, and every card of the sales pipeline gets its owner](film:ask)

Write in the message box on the left, or press [[⌘K]] from anywhere, and send with [[↵]]. You need [an AI set up](agents.html).

## Say what it is about

- __One thing:__ choose **Edit**, click it, then write.
- __A page:__ click the page. Hold [[⇧]] to pick several.
- __A picture:__ paste it, or press **+** and attach it.
- __A Figma design:__ [paste its link](#from-figma).
- __Something you can't name:__ [draw a circle around it](draw-and-comment.html).
- __A call, a brief or a page you like:__ [save it as context](#context).

Press **+** to add anything else to your message: a file, a Figma design, a [skill](skills.html), an [MCP server](mcp-servers.html), saved context, or a page or component by name. Its search looks through all of them. Typing `/` for a skill or `@` for the rest does the same.

What you picked shows above your message. Take it off with the cross.

## From Figma

In Figma, right-click a frame and choose **Copy link to selection**. Paste the link in the message box, say where it goes, and send. Sent without words, Inspa builds it.

The first time, Inspa asks for a Figma access token. Generate one in Figma's settings, under **Security**, with only `file_content:read` turned on.

The AI gets the frame's layers, words, colors, sizes, pictures and icons, and builds it with your own components. Inspa reads the frame once: later changes in Figma don't come along, and Inspa never changes anything in Figma.

- __One frame at a time.__ A very large frame loses its innermost layers, and Inspa tells the AI so.
- __Fonts stay yours.__ The design's font is used only if your app already has it.
- __Figma limits how often you can read a file.__ With a View or Collab seat that is a few times a month. You can always paste a picture of the frame instead.

## Context

Context is what the AI should know while it builds: call transcripts, briefs, notes, reference pictures, videos, links. Add it in either place:

- **On Home**, press **Context** on a project.
- __In a design__, open **Context** in the left panel, or press [[⌘5]].

Add files, add a link, or write a note. A PDF or a transcript dropped on the message box is saved there too, and attached to your message.

Or ask for it in the chat. Paste pictures, a link or a call into the message box and write "save this to context". They are saved at once and show up in **Context**. You can ask for more in the same message, like "save these and make the header match", or for something from the chat, like "save what we agreed to context". The AI does those. Cursor can't save from the chat yet, only what you paste with nothing else asked.

Every design in the project uses the same context. The AI sees the names of what you saved, reads what bears on your message, and says in its answer what it used. To point it at one, pick it from **+** in the message box, type @, or choose **Mention in chat** from its menu.

An earlier chat can be context as well: in the list of chats, open its menu and choose **Save to context**. A picture you sent has the same button.

- __25 MB a file__ is the most, and 200 MB for a video or a recording.
- __A video is seen as pictures__ of its moments. The AI doesn't hear it.
- __Recordings aren't heard.__ Save the call's transcript.
- __A link is read once__, when you save it. Save it again to read it again. A page behind a sign-in can't be read, so take a picture of it.
- Inspa won't save text that holds a password or key.

### Keep it in Inspa Cloud

Inspa Cloud is coming, and accounts are by invitation for now. This is optional. Context stays on your computer, out of your code, your pull requests and your shared links. To have a piece on your other computers too, open its menu and choose **Keep in Inspa Cloud**. Only that piece is copied, to your own account, and only you can see it.

Inspa Cloud takes up to 25 MB a file, and 100 MB and 200 files a project. Take a piece out from the same menu, or on the **Context** page of your account.

<!-- from 0.2.30 -->
If your project [allows GitHub only](share.html#allow-github-only), **Keep in Inspa Cloud** isn't there.
<!-- end -->

## App, Prototype or Background

![The mode menu, with App, Prototype and Background, and what the AI may do](app-where)

The last button in the message box is the mode.

- **App** changes your app. It goes in the pull request.
- **Prototype** tries an idea on top of your app. It stays out of the pull request. See [prototypes](prototypes.html).
- **Background** changes your app too, but an agent works on its own copy and adds the change when it is done, so you can keep designing.

## Permissions

The same menu says what the AI may do.

- **Ask before edits** shows each change first.
- **Visual only** changes looks and layout, never logic.
- **Auto** edits without asking.

In every mode the AI can read and edit files in your project and look at your pages. Claude, and the services that run through Claude Code, can't run commands on your computer or browse the web. Codex and Cursor can run commands, inside their own sandbox, and Codex's commands can read files outside your project. [What each AI can do](security.html#what-the-ai-can-do) has the details.

To let the AI reach another app, like Notion, add an [MCP server](mcp-servers.html).

To keep the AI away from one thing, pick it and press [[L]].

## While it works

A swirl draws itself while the AI works. Stop it with [[⌘.]].

Several agents can work at once. Send a message in **Background**, or start another chat and send one there. The agents in your other chats are listed at the top of the chat, with what each is doing. Click one to open its chat, or stop it there. Up to three work in the background; the next one waits its turn.

If you changed the same thing meanwhile, the agent makes its change again on top of yours.

## Afterwards

The answer says what changed and on which pages. **Undo** takes the whole answer back, however many files it touched. Or just say what to do differently.
