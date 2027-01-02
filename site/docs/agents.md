---
title: Set up your AI
description: Use the plan you already have, or a key of your own. Editing by hand needs neither.
search: Set up your AI: Claude Code, Codex or your own key
about: Use Inspa with the AI plan you already have, such as Claude Code or Codex, or with a key of your own.
section: Your AI
order: 10
---
![LLM connectors: the chat in Inspa, Figma and GitHub on the left, your own agent on the right](app-agents)

Press the gear at the bottom left, then **LLM connectors**. This is where you connect your AI. An LLM, or large language model, is the kind of AI behind Claude and ChatGPT.

## A plan you already have

| | You need |
| --- | --- |
| **Claude Code** | [Claude Code](https://claude.com/claude-code), and a Claude plan |
| **Codex** | OpenAI's Codex, and a ChatGPT plan |

Sign in from there. Inspa uses the sign-in on your computer and adds nothing to your bill.

## A key of your own

Choose **Use another AI** and paste a key.

| Service | What you get |
| --- | --- |
| **OpenCode** | GLM, Kimi, Qwen, DeepSeek and more with one key |
| **OpenRouter** | Models from many companies with one key |
| **Z.ai** | GLM |
| **Kimi** | Kimi |
| **DeepSeek** | DeepSeek |
| **Claude API** | Claude, paid by use |

The key is kept on your computer, outside your project. These run through Claude Code's program, pointed at the service you chose, so the limits below stay the same.

> OpenCode is the one we have tested with a real key. The others are built the same way but haven't been tried end to end. [Tell us](https://github.com/kaiserarg/inspa/issues) if one misbehaves.

## Pick a model, and how much it thinks

![The model menu, with the AI, its models and how much the model thinks](app-agent)

The message box names the model that runs and how much it thinks, like __Sonnet 5.6 High__. Click it to change either one.

**Thinking** goes from Low to Max. More of it takes longer and uses more of your plan. Each model shows only the steps it has, and one without any shows none.

The list comes from Claude Code or Codex on your computer. When your Claude Code is too old to know the newest models, Inspa downloads a newer copy for its own use and leaves yours as it is. To stop that, set `DISABLE_AUTOUPDATER=1`.

## What it can and can't do

The AI in the chat can read and edit files inside your project, and look at the pages on your canvas. How freely it edits is [your choice](chat.html#permissions).

- Claude, and the services that run through Claude Code, can't run commands, browse the web or touch files outside the project.
- Codex and Cursor can run commands, inside their own sandbox. Codex's commands can read files outside your project. [What each AI can do](security.html#what-the-ai-can-do) has the details.

To let it reach other apps, add [MCP servers](mcp-servers.html).

## Use the agent you already have open

If you work in Claude Code, Cursor or Codex, it can see and change the same canvas. See [connect your own agent](mcp.html).
