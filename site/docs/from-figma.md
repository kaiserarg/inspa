---
title: Inspa for people who know Figma
description: Frames, components, auto layout and the rest of your words, and what they are here.
search: Inspa for Figma users
about: What frames, components, auto layout and other Figma words are called in Inspa, where you design in the real app instead of a file.
section: Start here
order: 50
---
Most of what you know carries over. The difference under all of it: there is no design file. The pages on the canvas are your running app, and what you change is its code.

## Your words, here

| In Figma | In Inspa | Where it is | What is different |
| --- | --- | --- | --- |
| Frame | A page, or a box on a page | The [canvas](canvas.html) and **Pages** | A page is a real page of your app, with its own address. A box inside it is part of the code |
| Component, instance | Component, instance | [Assets and the library](library.html). [[⌥⌘K]] makes one | The component is code. The **Component** / **Instance** switch says [what a change is for](edit-by-hand.html#one-of-them-or-all-of-them) |
| Variant | [Variant](edit-by-hand.html#variants-and-properties) | **Variants** in the **Design** tab. Other properties are under **More**, **Props** | They are what the component's code offers. **+ variant** asks your AI to write a new one |
| Auto layout | Layout | **Layout** in the **Design** tab: **Grid**, **Down** or **Across**, width and height as **Fill**, **Hug** or **Fixed**, gap and padding | It is your app's own CSS layout, and a change is written into the code |
| Styles, variables | Colors, text styles, spacing | The [library](library.html), and the color and text menus | They are read from your code, and a change to one goes into your app's styles |
| Prototype connection | A link or button in your app | Click a page, press [[F]] to open it, press [[V]] and click | Nothing to connect: what your app already does, works. A [prototype](prototypes.html) in Inspa is something else, new pages tried on top of your app |
| Branch | [Design](designs.html) | The design's name, at the top | A full copy of the app. It gets back by **Put in app** or a [pull request](export.html), which Inspa never merges |
| Comment | [Comment](draw-and-comment.html#comment) | [[C]], then click. The **Comments** tab lists them | Comments stay on your computer. Open ones are listed in your pull request. To hear from others, [share a link](share.html) |
| Dev Mode | The code itself | The **Code** tab, and [[⌘O]] for your code editor | No separate mode to hand over from: engineers review the code in the pull request |
| Publishing a library | Nothing to publish | The [library](library.html) | It follows the code. In a design, press **Update** in **Assets** to get what you changed in it. Between projects, share components as a package and [add it](library.html#add-a-library) |

## What has no match

- __Drawing vector shapes into the app.__ There is no pen tool for your app's icons or art. What you make with [Draw](draw-and-comment.html) is a note to you and your AI, never part of the code. Make the art elsewhere, then pick the picture and choose **Swap**: PNG, JPG, WebP or SVG.
- __A design without an app.__ Every page comes from code. With no app yet, **New project** starts one.
- __Working in one file at the same time.__ There are no shared cursors. Send others a [link](share.html) to look at and comment on.
- __Any kind of app.__ Inspa opens [some, not all](supported-apps.html).

## What is new

- __The page is live.__ Forms take typing, links go places, and it shows the data your app has, or [sample data](supported-apps.html#apps-that-need-a-backend).
- __A change is code.__ Change something [by hand](edit-by-hand.html) and it is written into your project. [History](designs.html#history) keeps every step.
- __Designs are copies of the app,__ not copies of a picture of it. Your original stays as it was while you try things. A project you started in Inspa is the exception: it changes directly.

## Bringing a design over

You can paste the link to a Figma frame into the chat and have your AI build it with your own components. [From Figma](chat.html#from-figma) says how, and what comes along.

Next: the [quickstart](quickstart.html) takes you to your first change.
