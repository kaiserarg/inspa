---
title: Designs, history and undo
description: Your original app stays as it is while you try things.
section: Design
order: 70
---
## Designs

![The list of designs in the project Lanewise, with New design and the original app](app-designs)

The first change to an app you open starts a **design**: a full copy to work in. Your original stays as it was, and so does any work you had in progress.

Open the design's name at the top to:

- switch to another design, or back to the original
- start a **New design**
<!-- from 0.2.30 -->
- [**Open a patch**](#open-someone-else-s-changes) from someone else
<!-- end -->
- **Rename**, **Duplicate** or **Delete** one
- **Compare** two next to each other
- [**Put in app**](export.html#your-app)

> A project you started in Inspa changes directly. It has no original to protect.

<!-- from 0.2.30 -->
## Open someone else's changes

A colleague who can't use GitHub can send you their design as a file: **Export**, then **Patch file**. Drop that `.patch` file on the window, or choose **Open a patch** in the list of designs. Patches made with `git` work too.

Inspa lists the files it changes before anything happens. Opening a patch runs its code on your computer, so only open one from someone you trust. It becomes a new design with one change, and you go on from there. Your other designs and your own files stay as they are.

If your project has changed in the same places, Inspa names the files and opens nothing.
<!-- end -->

## History

**History**, in the bar on the left, lists every change: yours, and the AI's. Choose one to see the app as it was, and go back to it if you like. The steps after it stay in the list, so going back loses nothing.

## Undo

[[⌘Z]] takes back the last change, whether you or the AI made it. [[⌘⇧Z]] brings it back.
