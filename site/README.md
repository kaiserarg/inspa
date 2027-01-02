# The inspa website and docs

Published with GitHub Pages at <https://inspa.app> by `.github/workflows/site.yml`, on every push to `main` that changes this folder or `brand`.

```sh
cd site
npm ci
npm run dev      # http://127.0.0.1:4321/inspa/, builds again when a file changes
npm run build    # writes dist/ and fails on a broken link, picture or film
```

This folder is not one of the repo's npm workspaces: it has its own small `package-lock.json`, so building the site never installs the app.

| Path | What |
| --- | --- |
| `docs/*.md` | One file per docs page: see "Add a docs page" below |
| `src/home.html`, `home.css`, `home.js` | The home page: a first screen with how to get inspa, then a small working Inspa with a sample app on its canvas, films of editing by hand, asking, reusing and handing over, and a list of everything it does |
| `src/logos` | The framework and AI logos, from Simple Icons (CC0) and LobeHub Icons (MIT). Add one to `LOGOS` in `build.mjs` |
| `src/download.html`, `download.js` | The download page every Download button leads to. Its look is in `home.css` |
| `samples` | The sample apps: Lanewise (a task board), Dealfold (a sales pipeline) and Deskfern (a support desk). Each is a plain Vite and React app that also runs by itself and opens in Inspa. Every name in them is made up |
| `embed` | What puts a sample in the home page: it builds it, and adds the bridge that edits it. `rules.js` says what can be edited |
| `shots.mjs`, `filming` | Takes the pictures in the docs, and the prepared AI replies for them and for the films |
| `src/site.css` | The styles every page shares. Colors, type and motion follow `brand/README.md` and the master doc |
| `media` | Films and screenshots of the real app |

## Add a docs page

Write `docs/<name>.md`; its address is `docs/<name>.html`. Nothing else needs a change. It starts with:

```
---
title: Several versions
description: Ask for three ideas and get three pages, side by side.
section: Design
order: 40
---
```

- `section` is one of Start here, Design, Your design system, Work with your team, Your AI, Reference. `Unlisted` builds the page without putting it in the menu, the search or the sitemap.
- `order` is its place in the section, a whole number. Pages are tens apart, so a new one fits between two. Two with one number go by file name.
- The build fails on a page without a section or with one that isn't in the list. The sections and their order are `SECTIONS` in `build.mjs`.
- Previous and next, search and the sitemap follow the menu.

## The docs are about the download

People read this site next to the version they downloaded, and `main` is ahead of it. `release.mjs` holds that version.

- What the download can't do yet goes between `<!-- from 0.3.0 -->` and `<!-- end -->`, with the version it will first be in: in a line, or around whole lines. What stops being true then goes between `<!-- before 0.3.0 -->` and `<!-- end -->`. The build leaves out what isn't true for `VERSION`.
- `{{version}}`, `{{windows}}`, `{{mac-apple}}` and `{{mac-intel}}` are the version and the installers' addresses.
- `{{cloud}}` is Inspa Cloud's address, from `build.mjs`. Inspa Cloud isn't open to everyone yet, so the docs say it is coming and the home page doesn't link to it.
- After a release: when its files download, change `VERSION` in `release.mjs`, build, and read the parts that now show.

In a docs page, `[[⌘K]]` is a key, `![words](app-library)` is `media/app-library.webp` and `![words](film:hand)` is the film `media/hand.mp4`, with `hand-small.mp4` for phones and `hand.webp` as its still.

`**Bold**` is a name on the screen: a button, a menu row, a setting, in the app's own words. `scripts/docs-names.test.mjs` fails when a bold name isn't in the app's source (`packages/*/src` and `apps/desktop`, tests and comment lines left out) and says which page and which name, also when only the app's words changed. Bold that isn't a fixed name there is written `__like this__`, which looks the same and isn't checked: a lead-in, a word being explained, a button of another site, or words the app puts together as it runs, such as a size's name.

Screenshots are taken at double density and show at half their pixel size. The films are the real app; the AI's replies in them were prepared in advance, and the home page says so.

Some messages in the app link to `inspa.app/docs/<page>.html`. Keep the file names here the same, so those links work once that address points at this site.

## Search engines and AI assistants

`machines.mjs` makes what they read: structured data, `robots.txt`, `llms.txt`, `llms-full.txt` and each docs page as Markdown next to its HTML. `search:` and `about:` at the top of a docs page are its title and description in search results, where they have to make sense without the menu around them. What a page shows stays `title:` and `description:`.
