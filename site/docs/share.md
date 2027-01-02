---
title: Share a link
description: Send your design as a link. People click through it in a browser and say what they think.
section: Work with your team
order: 20
---
**Share** is at the top right. It puts the design that is open at a link on Inspa Cloud. People need only a browser to open it.

## Sign in once

The first time, press **Sign in to Inspa Cloud**, allow it on the page that opens in your browser, and come back. Accounts are by invitation.

## Make a link, with a password or without

![The Share menu: who can open the link, which pages are in it, comments allowed, and the button Create link](app-share)

1. Under **Who can open it**, choose **Anyone with the link** or **With a password** (6 characters or more).
2. With more than one page, keep all of them or press **Choose pages**.
3. Leave **Allow comments** ticked if you want to hear back.
4. If you see **What should people look at?**, you can say what you want feedback on, in up to 300 characters.
5. Press **Create link**, then **Copy link**.

It can take a minute, and you can close the menu while it works. **Share link…** in a page's menu opens the same menu.

## What is in a link

A link holds a build of your app as it looks now, not the running app. It can't reach your server, so pages show sample data or stay empty. Data recorded from a real API is left out.

For Next.js, React Router and TanStack Start apps, data that pages load while they are built is in the link too, and it can be real. Check for anything private first.

- A page that only your app's own server can draw is left out. Inspa tells you which ones.
- If the build holds what looks like a key or a private setting, nothing is sent, and Inspa says where it is.

## Read and answer comments

While your project is open, a dot on **Share** and a short message tell you about new comments. **Show** in the message takes you to them. You can also press **Share** and choose the link.

Under **Comments**, each one says who wrote it, what it is about and on which page:

- **Show** goes to that page on the canvas.
- **Answer** replies. People see your answer on the link.
- **Done** marks it as dealt with. Done comments are folded away, with **Open again**.
- **Ask Inspa** puts the comment in the chat box. Read it, add what you like and send it.
- To hand over several at once, tick them and press **Ask Inspa about** them. When the work is finished, check the design, then press the button that marks them as done.

Above the comments you see who said **Looks good** and who said **Needs changes**, and about which version if it is an earlier one.

## Update it

Changes you make don't reach the link by themselves. Write **What changed?** if you like, then press **Update link**. The address stays the same. **Choose pages** changes which pages are in it.

Under **Versions**, **Show this one** puts an earlier version back in front of people.

## Settings, turning off and deleting

Under **Settings** you can change **What should people look at?** when it is there, or empty it. It stays when you update the link. You can also rename the link, give it a last day, turn comments off, hide earlier versions or add and remove the password.

**Turn the link off** stops it from opening until you turn it on again. **Delete link** removes the link for good, with its comments.

## If someone sent you a link

You need no account. Open it and click through the design. If it asks for a password, ask the person who sent it.

- __Comment on a part.__ Press **Comment**, then click the part you mean or drag over an area. Write your name the first time, then your comment, and press **Send**.
- __Comment on the whole design.__ Open the list of comments and press __Comment on the whole design__.
- __Say what you think.__ Press **Looks good** or **Needs changes**.
- __See every page.__ __All pages__ shows them next to each other. The buttons beside it try the design at tablet and phone size.
- __Compare versions.__ If the link has earlier versions to show, press the **Version** button at the top left, then **Compare**. Drag the line to see one over the other.

Everyone who opens the link can read the comments and the names on them. You can answer a comment, and edit or delete your own.

When you're ready to hand over the code instead, see [export and pull requests](export.html).
