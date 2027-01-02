---
title: States and sample data
description: See a page loading, empty or broken, and fill it when there's no backend.
search: Design loading, empty and error states
section: Design
order: 15
---
## See a page's states

Click a page and press [[F]] to open it on its own. The button at the top that says **Default state** is the state menu. **Default state** is the page as it is now.

![The My tasks page open on its own, with the state menu listing Default state, Loading, Error and New state](app-states)

The menu lists only the states the page really has a look for, such as **Loading**, **Empty** or **Error**. A page that loads nothing has one look. With [sample data](#sample-data) on, a page that shows a list can also have **A little data**, **Lots of data** and **Empty**.

- [[→]] and [[←]] go to the next or previous state.
- [[Esc]] takes you back to every page.

## Add a state

Choose **New state** at the bottom of the menu and give it a name, such as "Trial ended". Then choose:

- __Make it with__ and the name of your AI, such as __Make it with Claude Code__ or __Make it with Codex__: your AI adds the state to your app's code.
- **Save what's on screen now**: Inspa remembers what you see and gets the page back to it.

**Not designed yet** lists states the page can be in but shows nothing special for, such as loading that looks the same as always. Press one, and your AI designs it from your app's own components.

## Pin a state

Have a dialog or a step open that you want to keep? Select the page and press [[⌘⇧S]]. Name it in **Pin this state** and press **Pin**. It gets its own page on the canvas, marked **Pinned**. A saved or pinned state stays on your computer.

## See states side by side

Pick a page on the canvas and press [[⇧S]]. Its states spread out in a row. Press [[⇧S]] again, or **Collapse**, to fold them back.

## Sample data

No backend on your computer? Press **Fill with sample data** on a page that has nothing to show or asks for a sign-in. Or use the last button in the tool bar, **Fill your pages with sample data**.

- __Your AI__ can write it. Say what it's about, such as "a flower shop in Lisbon", and choose **Write it with** your AI. **Stop** ends it early and keeps nothing it wrote.
- **Use generic data** is instant and needs no AI, but isn't about your app.

A page that asks for a sign-in gets a made-up person signed in.

To change a record, press **Change** at the top, click a field and type. It changes on every page that uses it. Clear a field to get the sample back. **Turn off** brings your app back as it was.

## What is made up, and where it goes

Names, records and the signed-in person are all made up. They aren't your real data, and changes to them don't reach your backend. They are kept in your project's `.inspa` folder, which git ignores, so they don't go into your pull request.

One exception: if your pages don't load data from any backend, Inspa has your AI add the sample data to your code. The window says so before you choose. That change is part of your design and goes into the pull request, unless you undo it.

A state you make with your AI is code too, and goes with your design.

Next: [Edit by hand](edit-by-hand.html).
