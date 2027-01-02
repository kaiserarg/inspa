---
title: Engines
description: How your AI works on your app. Swap it for another way, or make your own.
section: Your AI
order: 25
---
An engine says how your AI works: when it looks at its work again before you see it, and what a page has to get right. You can swap it at any time without touching your app.

The message box names the engine in use, beside the AI. Press it to swap, or to make your own. It is also at the top of **Skills and MCP servers**, the plug in the left panel.

| Engine | What it does |
| --- | --- |
| **Standard** | Looks again at new pages and bigger changes |
| **Careful** | Looks again at every change, with stricter checks. Slower |
| **Quick** | Shows you the first try |

Choose **Use**, and the next message works that way. It's your own choice, so your team can use another one.

## A second look

When the engine looks again, your AI opens the finished page and compares it with what you asked for. If something is missing or wrong, it gets one more try. What is still wrong after that is in its answer, so you know where to look.

This takes your AI one more step, so it uses a little more of your plan.

## Make your own

Choose **Make your own** and give it a name. It starts as the one you were using. Its folder is in your project, in `inspa/engines`, so it goes to your team with the rest of your code.

| File | What it's for |
| --- | --- |
| `engine.json` | Its name, and when to look again: `"pages"`, `"always"` or `"off"` |
| `checks/` | What a page has to get right, one file for each, in your own words |
| `skills/` | [Skills](skills.html) your AI has while you use this engine |
| `DESIGN.md` | Your design rules |
| `memory.md` | What you already decided, so you don't have to say it again |

A change counts from the next message on, in every design. Only skills have to be committed before a new design has them.

## One for the whole project

`inspa engine init` in the terminal writes `inspa/engine`. Everybody on the project gets that one, unless they choose another.

Design rules and memory you keep there stay when you swap engines, because they are about your app. A `DESIGN.md` at the top of your project works too, if it lists your colors or type at the start.

## Write a check

A check is a short text file, like `checks/empty-lists.md`:

```
# Empty lists

A list with nothing in it says so, and offers the button that adds the first one.
```

Inspa uses the first 12 checks, up to 600 characters each. They are words for your AI and never run as code.

## What always stays on

Undo, locks and asking you first work the same with every engine.

An agent [connected to Inspa](mcp.html) gets the same checks when it records a step.
