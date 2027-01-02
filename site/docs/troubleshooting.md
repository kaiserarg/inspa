---
title: Troubleshooting
description: What to try when something doesn't work.
section: Reference
order: 30
---
Search this page for the words on your screen. You can also run `inspa doctor` in your app's folder: it checks the usual causes and says how to fix them.

## My app doesn't start

Read the last lines it printed, because they usually name what is missing. Most often its packages aren't installed, or it needs settings from a `.env` file. Then press one of these:

- **Fix with AI**: your AI reads what was printed and tries to fix it. It can change files in the project. **Stop** ends it.
- **Try again**, after you've fixed the cause yourself.
- **Copy for your agent**: copies the message for your own coding agent. Check it for passwords before you paste it.

If Inspa picks the wrong command, change **Start command** in Settings. Or start your app yourself and pass its address:

```sh
inspa canvas --url http://localhost:3000
```

## Installing the packages failed

Before your app opens, Inspa installs what it needs (**Installing what this project needs**). When that fails, it says why. Press **Details** to read everything that was printed.

- **Fix with AI**: your AI works out another way to install, and Inspa tries it. It changes none of your files.
- **Retry**: after you've fixed the cause.
- **Copy details**: to send to an engineer.

| The message says | What to do |
| --- | --- |
| "This project uses private packages" | Ask an engineer for an access token for the private registry, then press **Retry**. |
| "could not reach the package registry" | Check your internet connection, VPN or proxy, then press **Retry**. |
| "The package registry does not have" | Ask an engineer on the team. |
| "This project needs a different version of Node.js" | Install that version from nodejs.org, restart Inspa, then try again. |
| "could not be built on this computer" | Press **Fix with AI**. If the package has code to compile, a Mac also needs the Xcode Command Line Tools. |
| "are not approved yet" or "is not approved yet" | An engineer has to approve the set-up scripts and commit the change. |
| "ran out of disk space" | Free up space, then press **Retry**. |
| "was not allowed to write some files" | Check that the project folder isn't read-only or owned by someone else. |
| "Inspa does not recognise why" | Press **Fix with AI**, or send the details to an engineer. |

After Fix with AI you may see "AI tried 3 ways to install the packages, and none worked", or "No AI is ready to fix this". For the second, which mentions an Agents page, press the gear at the bottom left, then **LLM connectors**, connect an AI there and try again.

## An old pnpm, npm or Yarn

You may read that the one on this computer "can't install it", and that Inspa is downloading another into its own folder. Nothing to press: wait. Your own copy stays as it is.

If you read "could not be downloaded", check your internet connection and try again. If you read "could not be set up automatically", install the tool yourself or ask an engineer, then open the project again. "npm was not found on this computer" means Node.js is missing: install it from nodejs.org.

## "Already running"

Two copies of Inspa can't work on one project, because two AIs would edit the same files.

- In the app: "This project is already open in another Inspa window or in a terminal." Press **Close it there and open it here**.
- In a terminal: "Inspa is already running for" your folder, with its address. Open that address, or press [[Ctrl]] [[C]] in the other terminal first.

## Git is missing, or Apple's developer tools

Inspa uses Git to save versions of your work.

- "Inspa needs Apple's developer tools (about 1 GB)": press **Install** and follow Apple's window. Then press **I've installed it**.
- "Inspa needs git, and it isn't on this computer": install it from the page the button opens, then press **Check again**.
- "The git on this computer is too old": install a newer one, then press **Check again**. With Apple's Git, open System Settings, then General, then Software Update, and update Command Line Tools.
- "Git is on this computer, but it isn't working": installing Git again usually helps. If it mentions a license, open Xcode once and accept it. Then press **Check again**.
- "Apple's installer didn't start": restart your Mac and try again, or ask an engineer to install the Xcode Command Line Tools.

## Missing settings

Your app reads values, such as keys, that aren't in its code. They are usually kept in an env file, such as `.env.local`. You may see "This project needs a few settings", or "The app needs a setting that .env.local does not have yet".

- When your app has stopped, press **Add the missing settings**, or open the env file with the **Open** button.
- Type each value and press **Save**, or press **Import a file** for a file someone sent you. Values stay on your computer.
- Don't have them? Press **Ask an engineer**. It copies a message that lists what is missing. Send it, and ask for the values privately.
- **Skip for now** opens the project without them.

## A page is empty or shows an error

The page is your real app, so it needs what the app needs: a server that is running, or someone signed in. Press **Fill with sample data** on the page, and Inspa fills it with made-up records and signs in a made-up person ([how sample data works](states-and-data.html#sample-data)). Or sign in on the page itself. What Inspa can stand in for is in [Supported apps](supported-apps.html#apps-that-need-a-backend).

## I can't pick something on the page

- Choose **Edit** first. With **Move**, a click picks the whole page.
- "React Server Component": add the [build plugin](supported-apps.html#the-build-plugin).
- "React 19.0 records none": update React to 19.1 or later, or add the plugin.
- "Reload the preview": the file changed after the page was drawn. Press **Reload preview**.
- "This element comes from the package": it isn't written in your project. Ask in the chat to wrap or replace it.

## I can't change a text or a value

| The message says | What to do |
| --- | --- |
| "This text comes from your app's data" | Ask in the chat to change it. |
| "Couldn't find this text in your code" | Ask in the chat to change it. |
| "This has several parts" | Click the part you want, or ask in the chat. |
| "There's no text here to change" | Click the element that has the text. |
| "The page has changed" | Reload the page and try again. |
| "Your code sets this" or "is computed in the code" | Ask in the chat, or change it in the code. |

## A change was undone

Inspa takes a change back rather than leave your app broken.

- "The change didn't work, so Inspa undid it." Press **Fix it**, and your AI looks at what went wrong.
- "Couldn't save the change, so it was undone." Try again, or ask in the chat.
- "That value doesn't work here, so it was undone." Type another value.
- "The file changed while your agent was working, so the change was undone." Send your message again.

To take back or restore a change yourself, press [[⌘]] [[Z]] or open **History**.

## A page is left out of a share link

"Not in the link" lists pages that need your app's server. A link can't reach it, so there is no button that adds them. To show such a page, use **Export**, then **Image**. [What is in a link](share.html#what-is-in-a-link).

## My AI is at its limit

| The message says | What to do |
| --- | --- |
| "You've reached your Claude plan's limit." | Wait for the time it names, then press **Try again**. Or use another agent. |
| "You've reached your Claude limit for this model." | Press **Choose another model**. |
| "Your Claude account is out of credit." | Add credit there, or press **Choose another agent**. |
| "Claude is busy right now." | Wait a moment and press **Try again**. |

The message names your own AI. You can still edit the page by hand in the meantime.

## My change says it's waiting

Some changes can't be written straight to the code, so they go to your AI. If none is set up, they wait. Press the gear at the bottom left, then **LLM connectors**, to set one up. [Which changes, and why](edit-by-hand.html#keep-it-or-take-it-back).

## The chat doesn't answer

Press the gear at the bottom left, then **LLM connectors**, to see if your AI is signed in. If you use a key, check that it still works and has credit at that company.

## I can't create a pull request

- The project has to be on GitHub.
- `gh` has to be installed and signed in: `gh auth login`.

Until then, **Export** has the changes as a patch file.

## The port is busy

Inspa takes the next free one and prints the address. To choose one yourself, use `--port 4500`.

## `inspa init` couldn't change my settings

It prints the lines to add by hand instead. That happens when a build file is written in a way it can't edit safely.

## Something else

[Report it on GitHub](https://github.com/kaiserarg/inspa/issues). Say what you did, what you expected and what happened, and add what `inspa doctor` prints. Read it before you post it, because it includes names of folders on your computer.
