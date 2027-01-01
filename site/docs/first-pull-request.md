---
title: Your first pull request
description: For designers who have never opened one. No Git knowledge needed.
section: Work with your team
order: 15
---
A pull request is how your change gets to the people who build the product. inspa does the Git part. This page is what to know around it.

## Five words

- __Repository:__ the project's code and its history, which your team usually keeps on [GitHub](https://github.com).
- __Commit:__ one saved change to the code, with a short message saying what it is.
- **Branch:** a line of commits of its own, where a change can wait without touching what everyone else uses.
- __Pull request:__ a page on GitHub that asks the team to take a branch in, where they look at it and talk about it.
- __Merge:__ taking the branch into the main one.

## Pick a small change

Make your first one something a developer can check in a few minutes: the words and spacing on one page, or one button. Put it in a [design](designs.html) of its own, so nothing else comes along.

## Check it before you send it

- Click through it. Open the page with [[F]] and look at **Phone** size and at its [other states](canvas.html#open-one-page).
- Open the design's name at the top and choose **Compare** to see it next to the original.
- Take back what you only tried, with [History](designs.html#history). Every change left in the design is sent.
- [Prototypes](prototypes.html) stay out.
- Read [what your team will see](#what-your-team-will-see), including your own messages.
- The before and after pictures show whatever is on the page. If that is private, untick **Add before and after pictures**.

## Send it

1. Press **Export** at the top right, then **Pull request**.
2. Read the list of changes. Keep or rewrite the **Title**.
3. Under **Note for reviewers**, say why you made the change.
4. Leave **Open as a draft** ticked.
5. Press **Create PR**. inspa checks your changes, takes the pictures, sends the branch and opens the pull request.
6. Press **Open on GitHub**, read it as your team will, and send them the link.

![A pull request is created from a design, with pictures of the page before and after](film:pr)

## What your team will see

The title, your note, the pictures, the names of the files that changed, and a list called **Steps**.

__Your messages to the AI are quoted in that list.__ Each change you asked for in the chat appears as the message you sent, on one line, and a very long one is cut after 1,000 characters. The AI's answers are not quoted.

- A change you made by hand is a short description, such as `Text: "Invoices" → "Bills"`.
- Your [comments](draw-and-comment.html#comment) on the pages are listed as **Designer notes**. Resolve the ones that shouldn't go.
- The commit message holds the list of steps too, in full. So write every message as one your team can read.

After the pull request is open, **Send the new changes** adds to it. The messages behind those changes go into the new commit's message.

## Draft or ready

A **draft** says "not finished yet": it can't be merged, and GitHub doesn't ask the code's owners to review it. When you want the review, press __Ready for review__ on GitHub. Some private repositories have no drafts, and there inspa opens a ready one.

## Answer a comment

When reviewers write on the pull request, **Chat** shows a line such as __1 comment on pull request 7__. Open it, and press **Ask to fix** on a comment. When the AI has made the change, it is sent to the same pull request, and the comment says **Fixed and sent**.

The fix waits for you to press **Send to pull request** if the design has other changes that aren't sent yet, or if the comment is from someone outside the project's team. To reply in words, open it on GitHub: inspa only reads the comments.

## After the merge

The list of designs says **merged** next to the pull request's number. Your change is now in the main branch.

__Merged isn't always live.__ Some teams put the main branch in front of users right away, others on a set day or by hand. Ask yours.

The app on your computer doesn't get the merged code by itself. Before your next change, get the latest version (`git pull`, or ask a developer to show you how your team does it).

## When it doesn't go through

Nothing is lost: your design stays as it is.

- __GitHub isn't connected.__ Press **Connect GitHub** and enter the code it shows on GitHub. inspa may first ask you to install [GitHub CLI](https://cli.github.com), GitHub's free tool.
- **Your GitHub account can't add changes to this project.** Ask the project's owner for write access, then press **Try again**. In the meantime, **Save the patch as a file** and send that to a developer.
- **This project isn't on GitHub yet.** First ask a developer. If the team already has the code somewhere, you need the folder that is connected to it, not a second copy. If the project is only yours, choose a name, keep **Private** ticked and press **Put it on GitHub**. Or **Export the changes instead**.

Everything else the Export menu does is in [export and pull requests](export.html).
