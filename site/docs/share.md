---
title: Share a link
description: <!-- before 0.2.30 -->Send your design as a link. People click through it in a browser and say what they think.<!-- end --><!-- from 0.2.30 -->Send your design as a link, kept on Inspa Cloud or in your own GitHub repository.<!-- end -->
section: Work with your team
order: 20
---
> __Inspa Cloud is coming.__ It isn't open to everyone yet: accounts are by invitation for now. Sharing by link is optional, and everything else in Inspa works without it. To hand over your work another way, [export it](export.html) as a pull request, a patch or a zip.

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

The first time<!-- from 0.2.30 --> you use Inspa Cloud<!-- end -->, press **Sign in to Inspa Cloud**, allow it on the page that opens in your browser, and come back. Inspa Cloud is coming: until it opens, you need an invitation to sign in.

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

## On Inspa Cloud in your browser

Sign in at [Inspa Cloud]({{cloud}}) to look after your links without opening the project. You see them under __Links__, each with __Copy link__ and __Settings__. The field __About this link__ there is the same as **What should people look at?** in Inspa.

### Comments

- __Comments__ lists what people wrote on all your links, open and done. Answer there, or mark a comment __Done__.
- On your own link you can do the same on the design itself, and delete any comment.
- Your answers, on the link and in Inspa, carry the mark __Shared this__, so people know they come from you.
- Beside a comment sent from a link page you see how large the design was shown, and the browser and system, such as Safari on iPhone.
- __Copy link__ on a comment gives an address that opens the design at that comment.
- __Copy as Markdown__ copies a comment. __New issue in__ opens a new issue in Linear, GitHub or Jira with the words filled in, and you create it there. Say which team or repository under __Account__, then __Connections__.
- Pick comments under __Comments__ and press __For an agent…__ to get them as one list that you can edit and paste into a coding agent.

Under __Account__, __Connections__, you can also paste the address of a Slack incoming webhook. Slack then tells you when somebody comments, answers or says what they think.

### Ask people to choose, or to approve

Open your own link.

- __Options__: pick two to four pages and write one question. People switch between them, pick one and can say why. When you have made up your mind, press __Decide__ and write a line. The link then shows the decision.
- __Ask for sign-off__: say what is being approved about the version you are looking at. People type their full name and press __Approve__, or ask for changes. Each answer is kept as a record you can print. It isn't an electronic signature: nobody checks the name.

### Teams

Under __Teams__, make a team and press __Invite someone__. The invitation works once, for 7 days, for somebody who already has an account. Then open a link's __Settings__ and choose the team under __Who looks after it__.

- Everyone in the team sees the link on Inspa Cloud, answers, and changes it.
- Under __Who can open it__ you can choose __Only the team__. Then only people in the team, signed in, can open it.
- On the link page, a comment or answer can be __Team only__. Nobody outside the team sees it.

### Your brand and your account

Under __Account__, __Your brand__, add your logo and your name. Your links, their password page and their cards in chats then show them in place of Inspa's.

Under __Account__ you can change your name and password, and sign Inspa out on a computer. __Delete your account__ is at the bottom. It asks for your password and lists what goes: your links with every version, the comments on them, your context and your sign-ins. It can't be undone. Links you put in a team stay with the team.

<!-- from 0.2.30 -->
## Keep it in your own GitHub

With **This project's GitHub**, a design goes with its pull request. If it has none yet, press **Create a pull request**, then open **Share** again.

1. Check which repository it goes to. If the repository is public, Share says that anyone can see the design there.
2. Keep all the pages or press **Choose pages**.
3. Press **Create link**. When the design is sent, its address is copied, ready to paste.

What a link holds, and what is left out of it, is the same as on Inspa Cloud. Your name in git goes with it, and the id of the pull request's newest commit if the design is made from it.

**Update link** sends the pages again. The address stays the same. To let __Looks good__ count as an approval on GitHub, send your changes to the pull request first, then update the link. **Delete link** takes the design out of the repository, and GitHub can keep a copy of it for a while.

There are no passwords on these links: who can see the repository can open them. Comments go to [the pull request](#comment-on-a-design). Projects of plain HTML and CSS can't be kept this way.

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

### Comment on a design

1. Press **Comment** or [[C]], then point at a part of a page and press. A numbered pin stays on that part.
2. Write what should be different. Your comment is kept on your computer until you send it.
3. If you like, choose **Looks good** or **Needs changes** for the version you see.
4. Press **Send**. Inspa shows everything that goes and where. If you aren't signed in to GitHub, it asks you to first.
5. Press **Send to GitHub**. The comments are on the pull request, in your GitHub name, each with its page and part.

__Looks good__ and __Needs changes__ can become a review on GitHub, and then they count for the code too: __Looks good__ is your approval of the pull request, and __Needs changes__ can hold up merging it. Inspa says which it is before you send.

They become a comment, which approves and holds up nothing, when:

- there is a newer version of the design
- the pull request's code has changed since the design was sent
- Inspa can't tell if the code is what you see, for example because the design had changes that weren't in the pull request yet
- GitHub doesn't allow you a review, as on your own pull request

Comments that others sent this way have pins too. A pin with a dashed line is about a part that isn't on the page now. Comments written on GitHub itself have no pin: press __Pull request__ to read them there.

If the connection breaks while you send, press **Send** again. What has arrived isn't sent twice.

A design you open from a file has no pull request, so you can't comment on it.

### A link on Inspa Cloud

<!-- end -->
You need no account. Open it and click through the design. If it asks for a password, ask the person who sent it.

![A shared link with a comment and an answer marked Shared this](cloud-link)

- __Comment on a part.__ Press **Comment**, then click the part you mean or drag over an area. Write your name the first time, then your comment, and press **Send**.
- __Comment on the whole design.__ Open the list of comments and press __Comment on the whole design__.
- __Say what you think.__ Press **Looks good** or **Needs changes**.
- __See every page.__ __All pages__ shows them next to each other. The menu beside it, __Desktop__ at first, tries the design at tablet and phone size.
- __Compare versions.__ If the link has earlier versions to show, press the **Version** button at the top left, then **Compare**. Drag the line to see one over the other.

Everyone who opens the link can read the comments and the names on them, except those a team keeps to itself. You can answer a comment, and edit or delete your own. The mark __Shared this__ shows what comes from the person who shared the design, or from their team.

Your window size, browser and system are sent with a comment or an answer. Only the person who shared the design, and their team, see them.

The link may also ask you for something:

- A note on what feedback is wanted shows when you first open it. Press __Start looking__. The button beside the design's name brings the note back.
- A question with options: switch between them, pick one and say why if you like.
- Sign-off: type your full name, tick that you approve and press __Approve__, or press __Ask for changes__. Your answer is kept, and nobody can change it afterwards.

If the design doesn't open, press __Try again__, or __Tell__ the person who shared it.

### With the keyboard

| Key | What it does |
| --- | --- |
| [[C]] | Starts a comment. [[Tab]] goes from part to part, the up arrow to the part around it, and [[Enter]] comments on it |
| [[⌘Enter]] or [[Ctrl+Enter]] | Sends what you wrote |
| [[N]] | Goes to the next open comment |
| [[A]] | Shows all pages |
| [[←]] [[→]] | Goes to the page before or after |
| [[1]] to [[4]] | Shows an option, when the link has a question |
| [[Esc]] | Stops or closes |

When you're ready to hand over the code instead, see [export and pull requests](export.html).
