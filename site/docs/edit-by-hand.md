---
title: Edit by hand
description: Click it, change it. No AI, and no waiting for one.
section: Design
order: 20
---
![A heading in a flower shop app is made bigger and its last word rewritten](film:hand)

Choose **Edit** at the bottom, or press [[E]], and click anything on a page.

## Rewrite words

Double-click the words and type. Click somewhere else when you're done.

## Change how it looks

The **Design** tab on the right shows what the thing you picked has: layout and size, corners, font, weight, text size and color, background, stroke, shadow and motion. For a picture there is **Swap**.

Where your app has its own colors, text styles and spacing, they're offered first.

## Pick the right thing

- [[↵]] goes inside what you picked, [[⇧↵]] goes back out.
- [[Tab]] goes to the next thing beside it.
- [[⌘⇧A]] picks everything like it.
- Hold [[⌥]] to measure the distance to something else.

## Move, copy and delete

[[⌘↑]] and [[⌘↓]] move it earlier or later. [[⌘D]] makes a copy and [[⌫]] deletes it.

[[⌘C]], [[⌘X]] and [[⌘V]] copy, cut and paste, also on another page. They are in the right-click menu too. What you paste goes:

- after what is picked, when that is a word, a button, a picture or the same kind of thing as the copy
- into what is picked, at its end, when that is a box that holds other things
- after the whole list, when what is picked is one of its items

The pasted copy is picked next, so copy a badge and press [[⌘V]] three times for a row of four. A copy taken out of a list keeps the words it showed.

## Where the change goes

Into the line of code that made it look that way: a Tailwind class, a rule in your CSS, or an inline style. The **Code** tab shows you, and [[⌘O]] opens the file in your code editor.


## One of them, or all of them

When what you picked is part of a component that shows in several places, a switch at the top of the right panel says what a change is for:

- **Component**, where it starts: every place changes.
- **Instance**: only the one you picked changes. It keeps what you changed and follows the component in everything else.

A yellow dot marks what an instance has for itself. If you later change that same value on the component, this instance keeps its own and the others change. Click the dot, or press **Reset**, to go back to the component.

With several things picked, a change is for just those.

The items of a list your code repeats are one instance: they change together.

## What waits for the chat

Some changes can't go straight to the code, for example a style that is worked out in code, so there is no one value to replace. They wait in the bar at the bottom, marked **Needs the chat**, and nothing goes to your AI until you press **Review in chat**.

## Take it back

[[⌘Z]] undoes, [[⌘⇧Z]] does it again. When you change something by hand, a bar shows your changes. From there you can see each one, undo any or all of them, send them to the chat in one message, or press **Keep** to put the bar away. [History](designs.html#history) has everything.
