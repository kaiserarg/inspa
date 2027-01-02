---
title: Share a link
description: <!-- before 0.2.30 -->Send your design as a link. People click through it in a browser and say what they think.<!-- end --><!-- from 0.2.30 -->Send your design as a link, kept on Inspa Cloud or in your own GitHub repository.<!-- end -->
section: Work with your team
order: 20
---
> __Sharing by link is optional, and so is Inspa Cloud.__ Everything else in Inspa works without it. To hand over your work another way, [export it](export.html) as a pull request, a patch or a zip.

<!-- before 0.2.30 -->
**Share** is at the top right. It puts the design that is open at a link on Inspa Cloud. People need only a browser to open it.

<!-- end -->
<!-- from 0.2.30 -->
**Share** is at the top right. It makes a link to the design that is open.

## Choose where it is kept

The first time, Share asks **Where should it be kept?** Nothing is built or sent before you choose.

- __Inspa Cloud__: the link opens in any browser, and people can leave comments on it.
- __This project's GitHub__: the link opens in Inspa, for people who can see the repository. You need no account on Inspa Cloud, and nothing goes there.

Inspa remembers the choice for the project, and you can change it there at any time. Links you already made stay where they are.

The next parts are about Inspa Cloud. For the other one, see [Keep it in your own GitHub](#keep-it-in-your-own-github).

<!-- end -->
## Sign in once

The first time<!-- from 0.2.30 --> you use Inspa Cloud<!-- end -->, press **Sign in to Inspa Cloud**, allow it on the page that opens in your browser, and come back. Accounts are by invitation for now. You can [join the waitlist on the sign-in page]({{cloud}}#waitlist).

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

<!-- from 0.2.30 -->
## Keep it in your own GitHub

With **This project's GitHub**, a design goes with its pull request. If it has none yet, press **Create a pull request**, then open **Share** again.

1. Check which repository it goes to. If the repository is public, Share says that anyone can see the design there.
2. Keep all the pages or press **Choose pages**.
3. Press **Create link**. When the design is sent, its address is copied, ready to paste.

What a link holds, and what is left out of it, is the same as on Inspa Cloud. Your name in git goes with it.

**Update link** sends the pages again. The address stays the same. **Delete link** takes the design out of the repository, and GitHub can keep a copy of it for a while.

There are no comments or passwords on these links: who can see the repository can open them, and people comment on the pull request. Projects of plain HTML and CSS can't be kept this way.

While you choose this yourself, Inspa doesn't look for comments on links you made on Inspa Cloud before.

## Allow GitHub only

If nothing from a project may go to Inspa Cloud, open **Settings** and turn on **Share through GitHub only**. Inspa writes `"share": "github"` in `inspa.config.json`, next to your app's `package.json`:

```json
{ "share": "github" }
```

Commit that file, so that it holds for everyone who works on the project. In a repository with several apps, the file can also be at the top of the repository, for all of them.

Share then offers only __This project's GitHub__ and says why, and [context](chat.html#keep-it-in-inspa-cloud) can't be kept in Inspa Cloud. If you are signed in, Share lists links you made there before. You can open them, turn them off and delete them, but not update them. Context that is there already can be brought to your computer or deleted.

If the file has another value for `share`, or can't be read, Inspa allows GitHub only and says what is wrong.

<!-- end -->
## If someone sent you a link

<!-- from 0.2.30 -->
### A link kept on GitHub

The link opens in Inspa, so [install Inspa](install.html) first. If the repository is private, sign in to GitHub when Inspa asks. You need an account that can see the repository. If yours can't, ask the person who sent the link.

- __Review__ shows the design's pages. Click a page to open it and click through it, and try it at other sizes. You don't need the project, and nothing is installed.
- __Edit__ gets the project and opens it in the editor. This runs the project's code, so check who it is from.

When there is a newer version, Inspa says so. Press **Open it** to see it.

### A link on Inspa Cloud

<!-- end -->
You need no account. Open it and click through the design. If it asks for a password, ask the person who sent it.

- __Comment on a part.__ Press **Comment**, then click the part you mean or drag over an area. Write your name the first time, then your comment, and press **Send**.
- __Comment on the whole design.__ Open the list of comments and press __Comment on the whole design__.
- __Say what you think.__ Press **Looks good** or **Needs changes**.
- __See every page.__ __All pages__ shows them next to each other. The buttons beside it try the design at tablet and phone size.
- __Compare versions.__ If the link has earlier versions to show, press the **Version** button at the top left, then **Compare**. Drag the line to see one over the other.

Everyone who opens the link can read the comments and the names on them. You can answer a comment, and edit or delete your own.

When you're ready to hand over the code instead, see [export and pull requests](export.html).
