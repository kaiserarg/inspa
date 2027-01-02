---
title: Edit by hand
description: Click it, change it. No AI, and no waiting for one.
search: Edit a React app by hand, without code
about: Click an element in your running app and change its text, size, color or layout. Inspa writes the change to your code, with no AI.
section: Design
order: 20
---
![The title of a task board is made bigger and its first word rewritten, by hand](film:hand)

Choose **Edit** at the bottom, or press [[E]], and click anything on a page.

## Rewrite words

Double-click the words to put a caret in them, and type. [[↵]] saves, [[Esc]] cancels, and a click anywhere else saves too.

## Change how it looks

The **Design** tab on the right shows what the thing you picked has: layout and size, corners, font, weight, text size and color, background, stroke, shadow and motion. For a picture there is **Swap**. Less common settings are under **More**.

Where your app has its own colors, text styles and spacing, they're offered first.

## Hover, pressed and focus

Pick one thing. Above its settings are **Default**, **Hover**, **Pressed** and **Focus**. Choose one and the page holds it that way, so you see what you're changing. Focus is how it looks when someone reaches it with the keyboard.

A fill, text color, stroke, shadow, corners or opacity you change now is for that state only, at every screen size and in both themes. The other settings are faded: they are the same in every state.

A yellow dot marks what the state sets itself. Click it to take that back. A border that shows only in one state would move what is around it, so Inspa offers **Use an inside line** instead.

## Keep it or take it back

When you change something by hand, a bar appears at the bottom. Click the number of changes to see each one, and undo any of them.

- **Undo all** takes all of them back.
- **Review in chat** adds them to a message to your AI, so it can check them. Nothing is sent until you send it.
- **Keep** clears the list. The changes stay, and you can still find them in [History](designs.html#history).

[[⌘Z]] undoes one step, [[⌘⇧Z]] does it again.

Some changes can't go straight to the code, for example a style that is worked out in code, so there is no one value to replace. The bar says they need the chat. **Review in chat** hands those to your AI too.

## The small bar

A small bar sits next to what you picked:

- **Ask about this** puts it in the chat, so your next message is about it.
- **Comment** leaves a note on it.
- **Lock from agents** ([[L]]) stops your AI from changing it until you unlock it.
- **More** has copy, cut, duplicate and delete.

## Pick the right thing

- [[↵]] goes inside what you picked, [[⇧↵]] goes back out.
- [[Tab]] goes to the next thing beside it.
- Hold [[⌥]] to measure the distance to something else.

## Several at once

[[⇧]]-click to pick more than one, or press [[⌘⇧A]] to pick everything like what you have. A change is for all of them.

Where they differ, a field says **Mixed**. Choose or type a value to give it to all of them. **Selection colors** lists the colors they use: change one, and it changes everywhere in what you picked.

## Move, copy and delete

[[⌘↑]] and [[⌘↓]] move it earlier or later. [[⌘D]] makes a copy and [[⌫]] deletes it.

[[⌘C]], [[⌘X]] and [[⌘V]] copy, cut and paste, also on another page. They are in the right-click menu too. What you paste goes:

- after what is picked, when that is a word, a button, a picture or the same kind of thing as the copy
- into what is picked, at its end, when that is a box that holds other things
- after the whole list, when what is picked is one of its items

The pasted copy is picked next, so copy a badge and press [[⌘V]] three times for a row of four. A copy taken out of a list keeps the words it showed.

## One screen size, or all

A change goes to every screen size unless you say otherwise. [Screen sizes and themes](sizes-and-themes.html) shows how to change only phones, or only dark.

## One of them, or all of them

When what you picked is part of a component that shows in several places, a switch at the top of the right panel says what a change is for:

- **Component**, where it starts: every place changes.
- **Instance**: only the one you picked changes. It keeps what you changed and follows the component in everything else.

A yellow dot marks what an instance has for itself. If you later change that same value on the component, this instance keeps its own and the others change. Click the dot, or press **Reset**, to go back to the component.

With several things picked, a change is for just those.

The items of a list your code repeats are one instance: they change together.

## Variants and properties

A component with variants, such as a primary and a secondary button, shows them under **Variants** in the **Design** tab. Choosing one changes only the one you picked, even when the switch says **Component**. **+ variant** asks your AI to add a new one: give it a name and say how it should look.

To change a component's own properties, such as the title of a page header, pick the whole component ([[⇧↵]] goes out to it), open **More** and look under **Props**. One that your code works out says **set in code**.

## Motion

Under **Motion**, press **+** to choose how something **Appears**, **Leaves**, reacts **On hover** and **Changes smoothly**. **Replay** plays it again. Where a choice can't work, the panel says why.

## Where the change goes

Into the line of code that made it look that way: a Tailwind class, a rule in your CSS, or an inline style. The **Code** tab shows you, and [[⌘O]] opens the file in your code editor.
