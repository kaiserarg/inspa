<p align="center">
  <a href="https://inspa.app"><img src="docs/readme.webp" alt="Inspa: design on the real app. Below the heading, a flower shop app is open in Inspa, with its pages side by side on the canvas and the chat on the left."></a>
</p>

<p align="center">
  <b><a href="https://github.com/kaiserarg/inspa/releases/latest">Download for Windows and Mac</a></b>
  &nbsp;·&nbsp; <a href="https://inspa.app">Website</a>
  &nbsp;·&nbsp; <a href="https://inspa.app/docs/index.html">Docs</a>
  &nbsp;·&nbsp; <a href="https://inspa.app/docs/quickstart.html">Quickstart</a>
</p>

# Inspa: a visual editor for your real app

Inspa is a visual editor and AI design tool for React, Next.js, Vite and Tailwind CSS apps.
It runs on Windows and Mac. Open your project and every page of the running app is on a canvas, live.
Change a page by hand or ask your own AI, such as Claude Code or Codex. Each change goes into the app's own code, and you send it as a pull request.

It's made for product designers and design engineers. It's free, its source is public, and it works without an account.

## What you can do

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="site/media/app-sizes.webp" alt="A heading picked on a page at phone size, with its layout, corners and text settings in the Design panel">
      <p><b>Edit by hand.</b> Click anything and change its words, layout, type, color or motion. No AI needed. <a href="https://inspa.app/docs/edit-by-hand.html">How it works</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="site/media/app-versions.webp" alt="The chat after asking for three versions of the home page, with the three new pages on the canvas">
      <p><b>Ask for a change, or for three.</b> Your AI works with the components your app already has. Each version is a real page next to the others. <a href="https://inspa.app/docs/chat.html">How it works</a></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="site/media/app-states.webp" alt="The Orders page with its state menu open: Default state, Loading, Error and New state">
      <p><b>Check the parts people forget.</b> See a page while it loads, when it fails, on a phone or in dark mode. <a href="https://inspa.app/docs/states-and-data.html">How it works</a></p>
    </td>
    <td width="50%" valign="top">
      <img src="site/media/app-export.webp" alt="The Export menu: Your app, Pull request, Image, Patch file, Zip file and Folder">
      <p><b>Hand over code.</b> Export makes a draft pull request with pictures from before and after. Inspa never merges it. <a href="https://inspa.app/docs/export.html">How it works</a></p>
    </td>
  </tr>
</table>

## Install

1. Download Inspa from the [newest release](https://github.com/kaiserarg/inspa/releases/latest). There is a file for Windows, one for Macs with an Apple chip and one for Macs with an Intel chip.
2. Open it. Inspa isn't signed with a Microsoft or Apple certificate yet, so your computer warns you the first time. [Install and update](https://inspa.app/docs/install.html) shows how to go on.
3. Choose **Open a project** and pick your app's folder. No app at hand? **New project** starts one.

You need [Git](https://git-scm.com), and Inspa helps you get it when it's missing. For pull requests you also need [gh](https://cli.github.com), signed in, and your project on GitHub.

## Your agent

Inspa has no AI of its own. The chat uses yours: Claude Code or Codex on the plan you already have, or a key for another service. [Set up your AI](https://inspa.app/docs/agents.html)

- **Your key:** A key you paste is kept on your computer, outside your projects, and is sent only to the service it is for.
- **What it can do:** The AI can read and edit files in your project and look at your pages. Claude, and the services that run through Claude Code, can't run commands or browse the web. Codex and Cursor can run commands, inside their own sandbox, and Codex's commands can read files outside your project. [What each AI can do](https://inspa.app/docs/security.html#what-the-ai-can-do)
- **The agent you already have open:** Inspa is also an MCP server, so Claude Code, Cursor or Codex can see and change the same canvas. [Connect your own agent](https://inspa.app/docs/mcp.html)

## Inspa Cloud is completely optional

**You never need Inspa Cloud to design, edit, use the chat or send a pull request.** There is no account to make and nothing to sign in to first.

[Inspa Cloud](https://cloud.inspa.app) is a separate service for two extras:

- a link that anyone can open in a browser to click through your design and comment on it
- a copy of the notes and references you choose to keep there

Nothing goes to it unless you sign in. Accounts are by invitation for now. [How sharing works](https://inspa.app/docs/share.html)

## Privacy

Inspa runs on your computer and sends no analytics and no crash reports. When you use the chat, your AI gets your message and the code it reads. [SECURITY.md](SECURITY.md) lists everything that leaves your computer, and when.

## What it works with

- **React** on Vite, Next.js or webpack, including React Router 7, Remix 2, TanStack Start and Astro with React parts
- **HTML and CSS** in a plain folder
- **Styles** in Tailwind classes, CSS files, CSS Modules or inline styles

Vue, Svelte, Angular and native mobile apps don't work yet. [Supported apps](https://inspa.app/docs/supported-apps.html) has the versions and limits.

<details>
<summary>The open-source apps Inspa is tested with every night</summary>

<br>

Each night a test installs and starts each app, opens it on the canvas, and checks that it can be edited and that every page shows something. Excalidraw is only started.
The exact versions are in [`scripts/compat/real-world.json`](scripts/compat/real-world.json), and none of the apps is copied into this repository.

| App | Framework | Licence |
| --- | --- | --- |
| [excalidraw](https://github.com/excalidraw/excalidraw) | Vite + React | MIT |
| [epic-stack](https://github.com/epicweb-dev/epic-stack) | React Router 7 | MIT |
| [tanstack-start-basic](https://github.com/TanStack/router) (`examples/react/start-basic`) | TanStack Start | MIT |
| [astro-framework-react](https://github.com/withastro/astro) (`examples/framework-react`) | Astro with React islands | MIT |
| [tailwind-nextjs-blog](https://github.com/timlrx/tailwind-nextjs-starter-blog) | Next.js app router | MIT |
| [react-hook-form-docs](https://github.com/react-hook-form/documentation) | Next.js pages router | MIT |
| [tailwind-landing-page](https://github.com/tailwindtoolbox/Landing-Page) | HTML and CSS | MIT |
| [shadcn-admin](https://github.com/satnaing/shadcn-admin) | Vite + React | MIT |
| [forge42-base-stack](https://github.com/forge42dev/base-stack) | React Router 7 | MIT |
| [next-app-router-playground](https://github.com/vercel/next-app-router-playground) | Next.js app router | MIT |
| [patternfly-seed](https://github.com/patternfly/patternfly-react-seed) | webpack + React | MIT |
| [bulletproof-react-vite](https://github.com/alan2207/bulletproof-react) (`apps/react-vite`) | Vite + React | MIT |
| [tailadmin](https://github.com/TailAdmin/free-react-tailwind-admin-dashboard) | Vite + React | MIT |
| [horizon-ui-chakra](https://github.com/horizon-ui/horizon-ui-chakra) | webpack + React | MIT |
| [saas-starter](https://github.com/nextjs/saas-starter) | Next.js app router | MIT |

</details>

## Questions

**How is it different from Figma?**
In Figma you draw a picture of the app, and someone builds it again in code. In Inspa you change the app itself, so there is no design file to keep in step with the product. [Coming from Figma](https://inspa.app/docs/from-figma.html)

**Do I need to know how to code?**
No. You click on the page and change it, or say what you want in the chat. You do need the app's code on your computer or on GitHub.

**Do I need AI?**
No. Editing by hand works without any. The chat uses your own Claude Code or Codex plan, or your own key.

**Does it change my project?**
Opening a project changes none of its files. Your changes stay in a separate copy until you export them, and Inspa never merges a pull request.

**Is it free?**
Yes. You only pay for the AI you choose to use, on your own plan or key.

## Help

- Something broke, or something is missing? [Open an issue](https://github.com/kaiserarg/inspa/issues).
- Stuck? Try [troubleshooting](https://inspa.app/docs/troubleshooting.html).
- Found a security problem? [Report it privately](SECURITY.md#reporting-a-vulnerability).
- Want to run the newest code or work on Inspa itself? See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Inspa is source-available under the [Functional Source License](LICENSE) (FSL-1.1-ALv2).
You can use, read, change and run it for any purpose except building a product that competes with Inspa.
Each release becomes Apache 2.0 two years after it ships.
