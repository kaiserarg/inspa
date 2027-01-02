<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/inspa-logo-on-dark.svg">
    <img src="brand/inspa-logo.svg" alt="Inspa" width="220">
  </picture>
</p>

**Design on the real product.**

Inspa is a design tool where your running app is the canvas. Every page is on it, live.
You change a page by hand or by asking your own AI, each change goes into the app's own code, and you hand over a pull request.
There is no design file to keep in step with the product.

It's made for product designers and design engineers.
It is free and source-available, and runs on Windows and Mac.

![The Inspa canvas with the four pages of a demo app side by side, the chat on the left and the tools at the bottom](docs/readme-canvas.webp)

[Quickstart](site/docs/quickstart.md) · [Install](#install) · [Docs](#docs)

## How it works

1. **Open** your app. Inspa starts it with its own start command and lays its pages out on the canvas. Opening a project changes none of its files, and your first change starts a design, a copy to work in.
2. **Change it by hand.** Choose **Edit**, click anything and change its words, layout, spacing, type, color or motion. The change goes into the code the way your app already writes it, with no AI. [Edit by hand](site/docs/edit-by-hand.md)
3. **Ask in the chat.** Say what you want, about what you picked, drew around or commented on. Ask for several versions and each one is a new page next to the others. [Ask in the chat](site/docs/chat.md) · [Several versions](site/docs/versions.md)
4. **Try it for real.** The pages are the real app, so links and forms work. See them at phone size or in their loading, empty and error states, or build a [prototype](site/docs/prototypes.md) on top of the app.
5. **Get it out.** **Export** makes a draft pull request with before and after pictures of each page, images, a patch or the code. **Share** makes a link that people click through and comment on in a browser. Inspa never merges a pull request. [Export](site/docs/export.md) · [Share](site/docs/share.md)

Undo takes back your changes and the AI's, and History lists them all.

## Your agent

Inspa has no AI of its own. The chat uses yours: Claude Code or Codex on the plan you already have, or a key of your own for another service ([set up your AI](site/docs/agents.md)). Editing by hand needs neither. A key you paste is kept on your computer, in your own settings folder and outside your projects, and is sent only to the service it is for ([security](SECURITY.md)).
In the chat the AI can read and edit files in your project and look at your pages. Claude, and the services that run through Claude Code, can't run commands or browse the web. Codex and Cursor can run commands, inside their own sandbox, and Codex's commands can read files outside your project ([what each AI can do](site/docs/security.md#what-the-ai-can-do)). MCP servers you add let it reach other apps.

Inspa is also an MCP server, so the agent you already have open in Claude Code, Cursor or Codex can see and change the same canvas ([connect your own agent](site/docs/mcp.md)). From your app's folder:

```sh
node /path/to/inspa/packages/cli/bin/inspa.js init --agent claude   # or cursor, codex
```

Inspa sends no analytics and no crash reports. [SECURITY.md](SECURITY.md) lists what leaves your computer, and when.

## What it works with

- React apps on Vite, Next.js or webpack, including React Router 7, Remix 2, TanStack Start and Astro with React parts.
- A folder of HTML and CSS.
- Styles written as Tailwind classes, CSS files, CSS Modules or inline styles, with your app's own tokens and components.

Vue, Svelte and Angular apps and native mobile apps don't work yet. [Supported apps](site/docs/supported-apps.md) has the versions and limits.

Inspa is also checked against these open-source apps, at least one per framework.
Each is pinned to a commit in [`scripts/compat/real-world.json`](scripts/compat/real-world.json), and none is copied into this repo.
Every night a test installs and starts each app, opens it on the canvas, checks that it can be edited and that every page shows something (excalidraw is only started).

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

## Install

Download it from the [newest release](https://github.com/kaiserarg/inspa/releases/latest): for Windows, for a Mac with an Apple chip or for a Mac with an Intel chip.
Inspa isn't signed yet, so your computer warns you the first time; the release says what to press. Node comes with it. You need [Git](https://git-scm.com), and Inspa helps you get it when it's missing.

For a pull request you also need [gh](https://cli.github.com), signed in, and your project on GitHub.

To run the newest code instead, with [Node 22](https://nodejs.org):

```sh
git clone https://github.com/kaiserarg/inspa.git
cd inspa
npm ci
npm run build
```

Then go to your app's folder and start it. It opens in your browser:

```sh
node /path/to/inspa/packages/cli/bin/inspa.js
```

## Docs

The docs are in [`site/docs`](site/docs).

- Start: [welcome](site/docs/index.md), [quickstart](site/docs/quickstart.md), [coming from Figma](site/docs/from-figma.md)
- Design: [the canvas and pages](site/docs/canvas.md), [draw and comment](site/docs/draw-and-comment.md), [your library](site/docs/library.md)
- Help: [troubleshooting](site/docs/troubleshooting.md), [shortcuts](site/docs/shortcuts.md), [report a problem](https://github.com/kaiserarg/inspa/issues)

## License and Inspa Cloud

The desktop app, the canvas, the MCP server and the CLI are free and public under the [Functional Source License](LICENSE) (FSL-1.1-ALv2).
You can use, read, change and run them for any purpose except building a product that competes with Inspa, and each release becomes Apache 2.0 two years after it ships.

Inspa Cloud is a separate, optional service for two things:
share links that anybody can open in a browser and comment on, and a copy of the context you choose to keep.
Accounts are by invitation for now. Nothing local needs one.

## For contributors

The rest of this page is about working on Inspa itself.

### Build and test

After `npm ci` and `npm run build`:

```sh
npx vitest run           # unit tests
npx playwright test      # end-to-end tests (installs browsers on first run: npx playwright install)
```

Run the editor against the demo app:

```sh
cd examples/ledgerly && node ../../packages/cli/bin/inspa.js
```

The desktop app (Rust and the Tauri CLI 2.12.4: `cargo install tauri-cli --version 2.12.4 --locked`):

```sh
cd apps/desktop/src-tauri && cargo run      # uses the repo's build and the node on PATH
```

### Layout

| Path | What |
| --- | --- |
| `packages/cli` | the local server, launcher, MCP server and agent bridge |
| `packages/ui`, `packages/editor` | the editor: canvas, inspector, panels |
| `packages/overlay` | what Inspa puts into the running app: hover, select and text edit |
| `packages/kit` | the Inspa design system: tokens, fonts and components |
| `packages/protocol` | the messages and commands between the editor, the overlay and the server, as schemas |
| `packages/core` | code reading and editing, sessions, tokens |
| `packages/agents` | the adapters for the AI |
| `packages/data` | sample data for apps without a backend |
| `packages/vite-plugin`, `packages/next` | click-to-source for Vite and Next.js |
| `apps/desktop` | the desktop app (Tauri) |
| `templates/html-css` | the starter for HTML and CSS projects |
| `examples/ledgerly` | the demo app and end-to-end test target |
| `e2e` | Playwright tests |
| `brand` | the logo files and how to use them |
| `site` | the website and docs |
| `docs` | the changelog and notes for contributors |

### Security

See [SECURITY.md](SECURITY.md) for what Inspa can touch, what leaves your machine, and how to report a vulnerability.
