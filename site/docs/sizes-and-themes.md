---
title: Screen sizes and themes
description: Change how a page looks on phones only, or in dark only, or everywhere.
section: Design
order: 25
---
A change you make [by hand](edit-by-hand.html) goes to __every screen size__ unless you say otherwise. That is also true while you look at the page at phone size.

## See a page at another size

Click a page and press [[F]] to open it alone. The size is in the bar at the top. Choose **Desktop** (1280 × 800), **Tablet** (834 × 1112) or **Phone** (390 × 844), or type your own width and height and press [[↵]].

On the canvas, each page has the same menu above it. It also lists your app's breakpoints, which are the widths where your app changes its layout.

## Say which sizes a change is for

![A phone sized home page with its heading picked, and the switch All sizes or Phone only in the panel on the right](app-sizes)

Pick something on a phone or tablet sized page. Under its name, at the top of the right panel, is a switch: **All sizes**, or for this size only, such as __Phone only__.

The switch names what you would really change. If your app's only breakpoint is at 900, it reads __Under 900 wide__, because tablets get that change too.

For other choices, open **More** at the end of the **Design** tab and find **Changes apply at**. It reads something like `all sizes · light` and offers:

- **All sizes**
- a breakpoint **and up**, such as __md and up__
- a breakpoint **only**
- __Light only__ (or __Dark only__), or **Light and dark**

Your pick stays with that page at that size until you change it.

## What is written in your code

| You choose | With Tailwind | With plain CSS |
| --- | --- | --- |
| All sizes | `text-3xl` | the element's own rule |
| md and up | `md:text-3xl` | `@media (min-width: 768px)` |
| Phone only | `max-sm:text-3xl` | `@media (max-width: 639px)` |
| Tablet only | `md:max-lg:text-3xl` | `@media (min-width: 768px) and (max-width: 1023px)` |

The widths above are Tailwind's own. Yours follow your app.

**All sizes** changes only the plain value. If a heading already has its own size for phones, phones keep it.

## Where the breakpoints come from

From your app:

- In a Tailwind app, its breakpoints, including ones you name yourself with `--breakpoint-…`.
- Otherwise, widths your CSS names with `--breakpoint-…`, `--bp-…` or `--screen-…`, and the widths in its `@media` queries.
- If it has none, Tailwind's usual widths: 640, 768, 1024, 1280 and 1536.

## An example: a smaller heading on phones

1. Open the page with [[F]] and choose **Phone** in the bar at the top.
2. Press [[E]] and click the heading.
3. Under its name, choose __Phone only__.
4. Under **Text**, set **Size** to 30 and press [[↵]].

The heading is smaller. Choose **Desktop** again and it is as big as before.

In a Tailwind app, a heading that had `text-5xl` now reads:

```html
<h1 className="text-5xl font-bold max-sm:text-3xl">
```

In a plain CSS app with no breakpoints of its own, this is added to your stylesheet:

```css
@media (max-width: 639px) {
  .title {
    font-size: 30px;
  }
}
```

## Light and dark

If your app has a dark theme, a half-filled circle sits beside the zoom, at the top right. It shows every page in the other theme. Your code doesn't change.

While you look at your app in dark:

- a change to a **color** goes to the dark theme only
- a change to a size or spacing goes to both themes, because they usually share it

To choose for yourself, use **Changes apply at**. In Tailwind, a dark color is written as `dark:text-red-50`. In plain CSS it goes into your app's dark rule, such as `@media (prefers-color-scheme: dark)`.

An app without a dark theme has no circle.

## What doesn't work yet

- __The Changes apply at menu can open below the bottom of the window__, where you can't reach it. This happens because it sits at the end of the panel. The switch under the name still works for phone and tablet sizes, and color changes in dark still go to dark.
- __Tailwind apps that only write `dark:` classes__, with nothing in their CSS that says how dark is turned on, get no circle while your computer is set to light.
- __One size in dark only, in plain CSS__, isn't written directly. The bar at the bottom says it needs the chat. Tailwind does it.
