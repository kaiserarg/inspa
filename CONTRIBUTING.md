# Working on Inspa

How to run Inspa from its source, test it and find your way around the code. To use Inspa, [download it](https://github.com/kaiserarg/inspa/releases/latest) instead.

## Run it from the source

This is the newest code. It can be ahead of the download, and it is less tested. You need [Git](https://git-scm.com) and [Node 22](https://nodejs.org).

```sh
git clone https://github.com/kaiserarg/inspa.git
cd inspa
npm ci
npm run build
```

Then go to your app's folder and start Inspa. It opens in your browser:

```sh
node /path/to/inspa/packages/cli/bin/inspa.js
```

To try it on the demo app in this repository:

```sh
cd examples/ledgerly && node ../../packages/cli/bin/inspa.js
```

## Test it

After `npm ci` and `npm run build`:

```sh
npm run lint
npx vitest run           # unit tests
npx playwright test      # browser tests (the first time, run npx playwright install)
```

The tests never call a real AI.

## The desktop app

It needs Rust and the Tauri CLI 2.12.4 (`cargo install tauri-cli --version 2.12.4 --locked`):

```sh
cd apps/desktop/src-tauri && cargo run      # uses this repository's build and the node on your PATH
```

## What is where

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
| `site` | the website and docs, with the sample apps in `site/samples` |
| `docs` | the changelog and notes for contributors |

## License and credits

Inspa is under the [Apache License 2.0](LICENSE), and so is what you contribute.

Code from another project needs a license that allows it, such as MIT or Apache 2.0. Keep its copyright and license notice with the code, and add the project to Credits in the [README](README.md#credits). Name it there too when you only take an idea from it.

## Security

Found a vulnerability? [Report it privately](SECURITY.md#reporting-a-vulnerability), not in an issue.
