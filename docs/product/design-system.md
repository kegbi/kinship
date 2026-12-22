# Design System

The application looks like an address book: ink on white paper, thin rules, and
one marker stroke for "now". This contract says how every screen is drawn and
how it speaks. The look was approved on 2026-12-21 from the proposal in
[`redesign/`](redesign/README.md), whose [`mockups.html`](redesign/mockups.html)
shows each main screen.

## Rules

**Words**

- Say it once. No label above a heading, no sentence that repeats it.
- Speak about people and dates, never about the system. No workspace scope,
  projection, checkpoint, provider, identity, or metadata.
- A date within two weeks is relative ("yesterday", "on Thursday"), later ones
  are short ("9 Jan"). The exact time is the element's `title`. Use
  [`lib/when.ts`](../../apps/web/src/lib/when.ts).
- Plain verbs on buttons: "Add person", "Log contact", "Save". Sentence case. A
  person is "they". `…` only for something still happening.
- What went wrong is said beside what to do about it, and that nothing was lost
  when it was not.

**Parts**

- Success is quiet. The change itself is the message. A toast appears only when
  the page cannot show what happened, or to offer an undo. A message meant for a
  screen reader is `sr-only`.
- One filled button per view, as wide as its label. Everything else is outlined
  or plain.
- No card inside a card. Things are separated by space and by a hairline.
- Nothing is shown only to say that it is empty. An empty page says what belongs
  there and offers the way to add it, once.
- Editing happens where the thing is. A row opens a menu ("…") with Edit and
  Delete; it does not carry a form or a Delete button of its own. Deleting asks
  once, naming what goes.
- Nothing waits for a hover. Every action has a click, a touch, and a key.
- Red means late or cannot be undone, always beside words. Green means done.
  Nothing else is coloured, except people: each has one of eight colours, which
  the API sends.

## Where Things Are

| What                                        | Where                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Colours, type, spacing, radii, control size | `apps/web/src/styles/tokens.css`; a literal colour stands nowhere else                      |
| What elements start from                    | `styles/base.css`: a plain `h1`, `label > input`, `select`, or tick already looks right     |
| Shared parts                                | `styles/parts.css`: pages, rows, chips, tags, segments, menus, dialogs, forms, rings        |
| The frame around every signed-in page       | `styles/shell.css`                                                                          |
| One screen's arrangement                    | one sheet per area, such as `styles/people.css`, imported by its page after the layout      |
| Buttons, tags, skeletons, portraits         | `components/ui/variants.ts` and the components beside it                                    |
| Icons                                       | `lib/icons.ts` with `<Icon path={…} />` (`components/ui/icon.tsx`, `components/Icon.astro`) |

A screen's sheet only arranges the parts. It does not draw a second kind of
button, chip, menu, row, or dialog, and it does not restyle a part. When a part
lacks something two screens need, it is added to the part.

## Parts

- **Page**: `<main id="main-content" class="page" tabindex="-1">`, with
  `page-narrow` for one column (52.75rem). `.page-head` holds the `h1` and
  `.page-actions`. `.crumb` is the way back, above the `h1`.
- **Section**: `<section class="section">` with an `h2`, or a quiet `h3` in a
  rail. `.section-head` puts an action at the end of the heading's line.
- **Rows**: `<ul class="rows">` with `.row-main` (`.row-title`, `.row-note`) and
  `.row-end`. A row that is one link is `<a class="row-link">` inside its `li`.
- **Things with a date**: `.day` (an `h3` beside a list) holds `.item` rows: a
  tick (`features/tasks/task-tick.tsx`) or an icon, `.item-title` with
  `.item-who`, and `.item-when`. What is ticked stays, struck through, until the
  page is opened again.
- **Chips** choose or narrow: `aria-pressed` on a button, `aria-current` on a
  link. **Tags** are words a thing carries. **Segments** are one of a few, as
  radio buttons.
- **Menu** (`components/ui/menu.tsx`): `Menu`, `MenuItem`, `MenuLine`; what
  cannot be undone is last, after a line, with `tone="danger"`. An open menu
  puts focus guards beside its button, so no style asks whether that button is
  the first or only child: a button that moves while the mouse is down closes
  its menu again.
- **Dialog** (`components/ui/dialog.tsx`): a card, or a sheet from the bottom of
  a phone, with `DialogHead`. **ConfirmDialog** asks before something is lost.
- **Form**: `.form`, `.form-line` for fields that share a line, `.form-row` for
  a question answered with chips, `.hint`, `.problem`, `.field-problem`. A label
  wraps its field. Buttons go in `.form-actions`, the filled one first; in a
  dialog in `.dialog-actions`, the filled one last.
- **States** (`components/ui/states.tsx`): `Loading` and `Failed`. A static page
  draws the same skeleton lines until its island replaces them.
- **Finding**: a field in `.search-field` with its icon.
- **Portrait** (`components/ui/avatar.tsx`): the person's colour with initials
  or a picture; `ring` shows how much of the time to the next contact is left,
  and the same is said in words beside it.
- **Words**: `.mark` once per view for "now", `.quiet`, `.faint`, `.small`,
  `.late`.

Tailwind utilities are for one-off spacing and layout inside an island. A
pattern that repeats gets a class in the area's sheet.

## Adding Something

Any `<button data-add="contact|task|reminder">` opens that form, wherever it
stands (`apps/web/src/features/add/`). It may name the kind (`data-kind`) and
the person (`personData()`), and a page about one person names them once
(`data-page-person`). What is saved is announced as an event
(`features/add/events.ts`), so a page that shows it can follow.

## Measures

- Phones are up to 700px wide. Two columns become one at about 900px.
- A control is 40px high, 44px on a phone or a touch screen.
- Text and its background keep AA contrast in both themes; fields and ticks have
  a 3:1 edge.
- Served HTML carries no inline style, because the gateway's policy forbids it.
  An island may set a style from data, such as a person's colour.
