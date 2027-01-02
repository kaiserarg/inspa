---
title: Export and pull requests
description: Get your work out, in the form the next person needs.
search: Export a design as a pull request, patch or zip
about: Turn a design made in Inspa into a GitHub pull request, a patch, a zip or an image.
section: Work with your team
order: 10
---
![The Export menu: your app, a pull request, an image, a patch file, a zip file or a folder](app-export)

**Export** is at the top right.

Choose **Pull request**, **Image** or another form in the menu.

To show your work to someone without handing over code, [share a link](share.html).

## Pull request

![A pull request is created from a design, with pictures of the page before and after](film:pr)

Inspa puts your changes on a branch, pushes it and opens a **draft** pull request, with pictures of each page before and after. Keep editing if you like: new changes can go to the same pull request.

<!-- from 0.2.30 -->
A small pull request is merged sooner. When the design changes more than one page, each page has a box, all ticked, and you see how many pages, files and lines are going. Untick a page and it stays in the design; **Send the other pages** puts it in a pull request of its own later. A file that several pages use goes with the first one that needs it, and the list says which other pages it changes. Pages that changed the same lines go together. With pages left out, Inspa builds a copy of what is going before it sends it, and sends nothing if that fails.

When the project was opened from a pull request, a design you make there starts from that one, and **Chat** shows its comments. The first time you send, Inspa asks where your changes go: __Add to pull request 12__ puts them on its branch, and **Make a new pull request** makes one into that branch, with only your changes. A pull request from a fork can only be added to when its owner allows it, and a new one goes into the branch the first one goes into. Nothing leaves your computer until you send.
<!-- end -->
If the design has a share link you made on this computer, tick **Add the share link** to put it in the pull request, above the pictures. It is off until you tick it, because anyone who can see the pull request can see the link. When the design is newer than the link, press **Update link** first. A link's password is never added.

If the lines you changed hold values that aren't from your design system, one line under the button says how many. Open it to see each value, where it is and the nearest token. **Use it** writes the token, and you can undo it. **Show on the page** selects the element. **Keep as it is** leaves the value, and the pull request says it was on purpose. You can create the pull request either way.

<!-- from 0.2.30 -->
When your `package.json` has a lint or type check script, tick **Run your project's checks first**. It is off until you do, shows the commands it runs, and is remembered for the project. They run on a copy of your design, for two minutes each at most, and you can press **Cancel**. Nothing is installed and no other script runs. Errors the project had before your changes don't count. When there are new ones, **Ask to fix** puts them in the chat box for you to send, and **Send anyway** creates the pull request. Its text says which checks ran and how they ended, or that they were skipped.

<!-- end -->
Inspa never merges it. Never opened one? Start with [your first pull request](first-pull-request.html). Send your engineer [the page for engineers](for-engineers.html): it answers what they tend to ask.

Your project has to be on GitHub (see below), and Inspa uses GitHub's own tool: install [gh](https://cli.github.com) and sign in with `gh auth login`. The branch it compares with is under **Settings**, **Pull requests go into**.

## GitHub repository

A project that is only on your computer has **GitHub repository** in the Export menu. Pick a name and who can see it: it is private unless you say otherwise. For an organization, put its name in front, like `acme/shop`.

If a file looks like it holds a password or a key, Inspa stops and shows you which one before anything is sent.

In a project you started in Inspa, everything you made so far goes along. From then on each change starts a design, and you send it as a pull request.

## Answer review comments

Once a design has a pull request, **Chat** shows what reviewers wrote on it, each comment with its file and line. **Ask to fix** has your AI make the change where the comment is, and the same pull request gets the fix. If the design has other changes the pull request doesn't have yet, or the comment is from someone outside the project's team, the fix waits until you press **Send to pull request**.

Inspa only reads the comments. It doesn't reply to them or resolve them: that is done on GitHub.

## Your app

**Your app** writes a design's changes into your app's own files. They aren't committed, and you can undo it.

If you changed the same lines yourself in the meantime, Inspa says so and lets you choose.

> New designs start from your last commit. Commit what you put in, or a new design starts without it.

## Image

Pick the pages, the resolution (1x, 2x or 3x) and the image type (PNG, JPG or WebP). One page is saved as one image. Several come as a zip file, or in the desktop app as a folder in Downloads. With something selected on a page, you can export just that.

You can also open this from a page's own menu: **Export as image**.

## The rest

- **Patch file**: only your changes, for a project that isn't on GitHub.<!-- from 0.2.30 --> Someone who has the project in Inspa can [open it as a design](designs.html#open-someone-else-s-changes).<!-- end -->
- **Zip file** and **Folder**: all the code.

Passwords, keys and installed packages are never in the code you export.
