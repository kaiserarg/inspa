---
title: Your library
description: The components, colors and text styles your app already has.
section: Your design system
order: 10
---
![The library, with the app's own Avatar and Icon components and how often each is used, its colors, and its spacing and corners](app-library)

A project has one library, next to its designs. It is the first card of the project on **Home** and opens in a tab of its own. It is read from your code. There is nothing to import and nothing that can drift: when the code changes, so does this.

## When a project uses several libraries

They all show in the one library. **Your own** holds the components in your code. Each package you use, such as Material UI or your company's own, has a section with its most used components. The row at the top shows one of them alone. **Assets** has the same choice in a menu.

Inspa lists shadcn/ui, Material UI, Ant Design, Mantine, Chakra UI and Radix Themes with examples of their common components. Of any other package it shows the components your pages use.

## Work on it with the chat

The chat stays open beside the library. Open a component and your messages are about that one: say what to change and watch it change, everywhere it is used.

## Use a component

In a design, press **Assets** on the left. Drag a component onto a page and drop it where the line shows. Or click it to choose its kind and words first, then press **Add to a page** and click the place. The real component goes into your code, not a copy of its looks.

**Go to main component** opens it in the library. What you change there reaches a design when you press **Update** in its Assets.

## Make a component

Pick something on a page and press [[⌥⌘K]].

Inspa also looks for things that were built by hand more than once and suggests them. Turning those into components is how a library grows.

## Colors, text styles and spacing

They show up in every color and text menu. Add one here and it goes into your app's own styles.

Which tokens and components are read, why one may be missing, and how to keep your AI to them: see [Work with your design system](design-system.html).

## Add a library

**New**, then **Add a library**, brings a set of ready-made components into your project. Settings has a choice for whether Inspa asks before it installs packages.

### Any React library, by its package name

The window lists well-known libraries. For any other, type or paste its package name into the search box, and press **Find this package**. An install command such as `npm install @acme/ui` or a link to its npm page works too.

You see its version, its license and what it needs, and why it can't be added if it doesn't fit your project. Press **Add** to install it. Its components then show in the library and in **Assets**, also before a page uses one, and new pages use it. You can undo this in History.

A company's private package works when your project's `.npmrc` file names its registry.

### A library from a link

Libraries in shadcn's format, where you copy a component's code into your project, are added from the same search box. Paste one of these and press **Read this link** or **Read this command**:

- the address of the library's `registry.json`
- the address of its website, such as `https://acme.design`
- a name such as `@acme`, once your `components.json` names it under `registries`
- the command from one of its pages, such as `npx shadcn@latest add https://acme.design/r/button.json`, also written for pnpm, Yarn or Bun. inspa reads it and never runs it.

You see the library's name, link, how many components it lists and what adding does. **Add** keeps the library in your project's library settings, and under `registries` in `components.json` when you have that file. It copies no component, unless what you pasted names one, and then only that one. You can undo this in History.

To build new pages with it, open it in the list and press **Use for new pages**. The chat then knows its components and copies the ones a page needs, as part of that change. Your existing pages keep what they use. When Settings says to ask before installing packages, a change that needs one waits for your yes.

What the library has and your project doesn't yet is listed under its name in **Assets** and in the library. Drag one onto a page, or press **Add to a page**: Inspa copies it in and places it, and one undo takes back both. The first time for each library, it lists the files and packages and asks.

To take a library out again, open it in the list and press **Remove**. Components you copied stay.

A link that isn't a library says so, and what would work.

**Skills and MCP servers**, the plug in the left panel, lists the ones your project uses and says which one new pages are made with.
