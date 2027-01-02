---
title: Work with your design system
description: Which tokens and components Inspa reads, how to change them, and how to keep your AI to them.
search: Design with your own components and tokens
about: Which design tokens and components Inspa reads from your code, how to change them, and how to keep your AI to your design system.
section: Your design system
order: 20
---
This page is for design engineers who look after a design system in code. [Your library](library.html) has the basics.

## Which tokens Inspa reads

A token is a named value, such as a color or a corner size. Inspa reads them from your code:

| Where you keep them | What is read |
| --- | --- |
| Tailwind v4 | The `--color-…`, `--spacing…`, `--radius-…`, `--text-…`, `--font-…` and `--shadow-…` names in `@theme` |
| CSS variables | Custom properties in files named `tokens.css`, `theme.css` or `something.tokens.css`, and in Next.js's `globals.css` |
| Token JSON | Files named `tokens.json`, in the W3C design token format |

If your project has none of these files and no Tailwind, every CSS file is read. As soon as it has one, custom properties in your other CSS files are left out. To choose the files yourself, list them in `inspa.config.json`, next to your app's `package.json`:

```json
{ "tokens": ["src/styles/brand.css"] }
```

A Tailwind v3 config file is not read.

## Tokens when you edit by hand

Choose **Edit** and pick something. A color that comes from a token shows the token's name in the **Design** tab, and your own colors are offered first. Hold [[⌥]] and click a field to see the list of tokens. In a Tailwind app, Tailwind's own colors and sizes are in the list too.

- **Pick a token** changes only what you picked.
- **Edit token** changes the token itself, so everywhere that uses it changes.

> In a Tailwind v4 app that sets dark colors in a `@media (prefers-color-scheme: dark)` block, **Edit token** can change the dark value when you mean the light one. Change such a token [in the library](#change-a-token-everywhere) instead.

## Make a token from a value

1. Pick something that has a value typed straight into the code, such as `#ff8800`.
2. Hold [[⌥]] and click its field.
3. Choose **Make a token from this color**, or **Make a token from this value**.
4. Give it a name, such as `color-sale`, and press [[↵]].

The token is added to your CSS, and what you picked now uses it. **Undo all** takes it back.

In a Tailwind app the color list is long, and that choice can be out of reach below it. Type a few letters that match no token, such as `zzz`, and it comes up. If your stylesheet has a dark `@media` block with `:root` in it, check where the new token went. It can land in that block, where light pages don't see it. Move it into `@theme`.

## Change a token everywhere

Open your project's library and click a color, a text size, a space or a corner. Type the new value and press **Save**. It is written to the code, every page that uses it changes, and you can undo it.

### Light and dark

A color with a light and a dark value has a **Light** and **Dark** switch here. Each is saved to its own place in your CSS. Pages in the library show light colors, so a dark value shows only after you save it.

Both ways of writing dark values were tried: a `@media (prefers-color-scheme: dark)` block and a `[data-theme="dark"]` block.

### When your CSS is built from token JSON

Start the built CSS file with a comment such as `/* Generated from tokens.json. Do not edit. */`. A change then goes into `tokens.json` and into the built file, and Inspa reminds you to run your token build.

## How components are found

Inspa reads your `.tsx` and `.jsx` files. A component is something you export, whose name starts with a capital letter, and that draws something.

The library shows the ones in `src/components`. If you keep them elsewhere, say where:

```json
{ "components": ["src/ui", "src/features/shared"] }
```

When no component is in such a folder, the library shows every component that is used more than once.

### Variants

A variant is a prop with a fixed set of choices, such as `variant: "primary" | "quiet"`, or a prop that is on or off. Inspa reads them from the prop types, from `cva` and `tv` styles, from `propTypes`, and from an object of looks you pick from, such as `LOOKS[look]`. They show in the library, and under **Variants** in the **Design** tab.

### When a component or a choice is missing

- It is outside your components folders, while other components are inside them.
- There are no components folders, and it is used only once.
- It isn't exported, its name starts with a small letter, or it is a class.
- It is in a `.js` file, a test or a story.
- The prop takes any text (`string`), so there is no list to offer.

## Keep your AI to the system

### Rules for every change

Write your rules in a file called `inspa/rules.md` in your project, in plain words:

```md
- Buttons are always <Button>.
- Use color tokens, never hex values.
- Allow `1px` for optical nudges.
```

Every change you ask for in the chat gets these rules. A list item that starts with **Allow** also stops the [design check](#check-the-work) from flagging that value.

What you write about a component under **When to use it** in the library goes to your AI too.

### Rules as a skill

For a longer guide that only some work needs, make it a [skill](skills.html): press **Skills and MCP servers**, then **Write your own**. Say when to use it, such as "When changing how a page looks". It is saved in your project's `.claude/skills` folder, so your team gets it with the code.

### Storybook

If your team has a Storybook, your AI can ask it which components there are.

1. Add `@storybook/addon-mcp` to your Storybook and start it.
2. In Inspa, press **Skills and MCP servers**, then **Add an MCP server**.
3. Paste the address, such as `http://localhost:6006/mcp`, and press **Add server**.

Leave it on **Only read** unless you want the chat to do more. See [MCP servers](mcp-servers.html) for which AIs can use it.

## Check the work

`inspa check` looks at the lines you added and finds:

- colors, spacing, corner sizes and font sizes typed in by hand that aren't one of your tokens
- a plain `<button>`, `<input>`, `<select>` and the like, where you have a component for it

```sh
inspa check
```

In a Tailwind v4 app, font sizes are not checked against `--text-…` tokens. Tailwind's own classes, such as `bg-red-500`, are not flagged.

To set your team's rules, add them to `inspa.config.json`. Each kind (`color`, `spacing`, `font-size`, `radius`, `rebuilt-component`) can be `"error"`, `"warn"` or `"off"`:

```json
{
  "check": {
    "rules": { "spacing": "off" },
    "ignore": ["src/legacy/**"],
    "allow": [{ "kind": "color", "value": "#ff0000" }]
  }
}
```

### In your team's own checks

The command finishes as passed unless you give it `--fail-on error` or `--fail-on warn`. Colors count as errors, the rest as warnings. This GitHub Actions workflow checks each pull request. If your app is in a subfolder, run the last step there.

```yaml
name: Design check
on: pull_request
jobs:
  design-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: |
          git clone --depth 1 https://github.com/kaiserarg/inspa.git "$RUNNER_TEMP/inspa"
          cd "$RUNNER_TEMP/inspa"
          npm ci
          npm run build
      - run: node "$RUNNER_TEMP/inspa/packages/cli/bin/inspa.js" check --base "origin/$BASE" --fail-on warn
        env:
          BASE: ${{ github.base_ref }}
```

## Get a repository ready

- Keep tokens in `@theme`, in a `tokens.css` or in a `tokens.json`, and give each a name that says what it is for.
- Keep shared components in `src/components`, or name your folders in `inspa.config.json`.
- Give variant props a fixed list of choices, not any text.
- Write your rules in `inspa/rules.md` and commit it.
- Add `inspa check` to your pull request checks.
- Open the library and see that your colors and components are all there.
