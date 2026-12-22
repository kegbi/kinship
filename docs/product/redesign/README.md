# Redesign Proposal

Status: **approved on 2026-12-21 and built**, in look A with all ten concepts.
[`design-system.md`](../design-system.md) and the contracts beside it say how
the application works now. This page is kept as it was proposed, for the
reasons; the pictures marked "now" show the application before it.

There were two things to decide:

1. **One look** for the whole application: A, B or C. A is recommended.
2. **Which of the ten concepts** to build. Each works under any look and can be
   approved or refused by its number.

[`mockups.html`](mockups.html) holds every screen in all three looks, in light
and dark, and adapts to a phone's width. Open it in a browser and choose with
its address: `mockups.html?screen=person&look=a&theme=light`. The pictures below
come from it and from the application at `fd57ef78`. Every person in them is
invented. The file loads its fonts from Google Fonts; the application would not.

## What Is Wrong Today

Measured with 26 people at 1440 × 900, and at 390 × 844 for the phone:

| Page                          | Now           | Proposed (look A)              |
| ----------------------------- | ------------- | ------------------------------ |
| Today, length                 | 5.3 screens   | 1.2                            |
| Today on a phone, length      | 8.4 screens   | 2.2, without the recent events |
| One person, length            | 4.1 screens   | 1.6                            |
| One person on a phone, length | 7.6 screens   | 3.4                            |
| One person, sizes of type     | 19            | 11                             |
| A person with only a name     | 9 empty cards | none                           |

1. **It looks generated.** Inter, indigo on pale blue-grey, white cards inside
   white cards, pastel pills, and a small label, a headline and a sentence over
   every block that all say the same thing. Nothing about it says that it is
   about people you care for.
2. **It talks about itself.** People read "Durable checkpoint", "Role-safe",
   "Identity saved", "immutable newest-first order", "Your name is
   identity-wide", "ordered in your effective time zone". The first thing a new
   account reads on Today is that "People creation and import arrive in their
   cataloged delivery slices".
3. **Its controls are louder than its content.** One person's page shows 60
   controls before you scroll. Each relationship carries a select, Save and
   Unlink; each fact a red Delete. A person of whom you know only the name gets
   nine empty cards.
4. **It repeats itself.** The timeline appears once as a whole and again as
   separate cards. A favorite has a Star button and a Favorite badge. One tag
   filter has four controls.
5. **The daily act is slow.** Even on a person's own page, "Add note" puts a
   search for people, a list of everyone and "Load more people" above the note.
   Calls and messages have other forms elsewhere, and 132 feelings come in one
   list box. On a phone, the filters push the first person two screens down.
6. **It leaves out what you came for.** The list of people does not say who
   someone is, when you last spoke, or what is coming up. On Tasks, late ones
   look like any other. Dates are absolute, so "Dec 12, 2026, 5:00 PM" never
   becomes "9 days ago".

## Three Looks

|                                             A · Address book                                             |                                              B · Portrait                                               |                                     C · Tidy-up                                      |
| :------------------------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: |
| ![A person in look A: white page, black text, one yellow highlight, teal portrait](images/a-person.webp) | ![A person in look B: the header is filled with the person's teal, name in white](images/b-person.webp) | ![A person in look C: grey page, white panels, indigo buttons](images/c-person.webp) |
|     ![Today in look A: a dated agenda beside a list of people to reach out to](images/a-today.webp)      |       ![Today in look B: a yellow field with the date in very large figures](images/b-today.webp)       | ![Today in look C: the same agenda inside white panels on grey](images/c-today.webp) |

**A · Address book (recommended).** Ink on white paper, thin rules instead of
cards, and one highlighter that marks "now": the current page, today, yesterday.
The only strong colours are the people's own, so a person is recognised before
their name is read. The typeface is Commissioner, whose headings flare slightly
like a pen's. It is the calmest of the three, and it would be hard to mistake
for another product.

**B · Portrait.** The same pages with more personality: a person's colour fills
the top of their page and Today opens with the date in very large figures. The
typeface is Onest. It is the most memorable on first sight and the one that
could tire you when you use it every day.

**C · Tidy-up.** Today's Inter and indigo with the new structure. It is the
smallest step and the safest, and it still looks like many other applications.

Commissioner and Onest are free (OFL), cover Latin and Cyrillic, and can be
served from the application as Inter is now. The main file of Commissioner is 48
KB, the same as Inter's.

What the three share:

- **A person's colour** is one of eight, fixed for that person: plum, brick,
  ochre, moss, pine, lagoon, cobalt, grape. All carry white text at AA contrast.
- **The ring around a portrait** empties as the time to the next contact runs
  out, and turns red when you are late. The same is always said in words next to
  it.
- Two corner radii, one shape of button, one level of surface, and three kinds
  of button: filled (one per view), outlined, and plain.

## Ten Concepts

### 1 · Shell

One **Add** button opens a menu: log contact, person, task, reminder. The search
field stays. Quick capture, Add person, Member menu and the theme switch leave
the header; theme, settings and sign-out move behind your own portrait. On a
phone, the four pages and Add form a bar at the bottom, and the header is one
row instead of two.

### 2 · Today

|                 Now                 |                Proposed                |
| :---------------------------------: | :------------------------------------: |
| ![Today now](images/now-today.webp) | ![Today proposed](images/a-today.webp) |

One agenda by date: Late, Today, the next seven days, and one line for the rest
of the month. Tasks have a checkbox, birthdays and reminders an icon. Beside it,
**Time to reach out** lists the people whose rhythm is due, each with a Log
button. One sentence at the top says what matters: "Two things are late, one is
due today. Grace has a birthday tomorrow." The panel about reminder delivery
goes; a reminder that could not be delivered is one row in the agenda.

### 3 · People

|                  Now                  |                 Proposed                 |
| :-----------------------------------: | :--------------------------------------: |
| ![People now](images/now-people.webp) | ![People proposed](images/a-people.webp) |

A list with one line per person: portrait with its ring, name and nickname, who
they are to you, last contact, and what is coming up. The filter panel becomes
one row: find by name, Starred, Time to reach out, Tag, and the order. Selecting
several people is a mode you enter, not a checkbox on every card.

### 4 · One person

|                   Now                   |                  Proposed                  |
| :-------------------------------------: | :----------------------------------------: |
| ![A person now](images/now-person.webp) | ![A person proposed](images/a-person.webp) |

The header says who they are, when you last spoke, and when to speak next. On
the left are the facts, as plain lines. On the right are what is coming up, a
field to write down what happened, and one history. Edit and Delete move into a
menu that each row opens, by click, touch or key. Empty facts are not shown;
**Add a detail** lists everything that can be added. Files appear once there are
some.

Every `?section=` address keeps working. One that points to notes, calls or
activities opens the history filtered to them.

|                                Now, on a phone                                 |                                Proposed, on a phone                                |
| :----------------------------------------------------------------------------: | :--------------------------------------------------------------------------------: |
| <img src="images/now-m-person.webp" width="300" alt="A person on a phone now"> | <img src="images/a-m-person.webp" width="300" alt="A person on a phone, proposed"> |

### 5 · Log contact

|                    Now                    |                  Proposed                  |
| :---------------------------------------: | :----------------------------------------: |
| ![Quick capture now](images/now-log.webp) | ![Log contact proposed](images/a-log.webp) |

A small dialog in place of Quick capture, for all four kinds of contact: Note,
Call, Message and Met up. From a person's page it opens with only that person in
it. Choose the kind, write, save. The first line becomes the title. Feeling,
category and a follow-up task are there when you ask for them. The same field
sits on top of a person's history.

### 6 · Tasks

|                 Now                 |                Proposed                |
| :---------------------------------: | :------------------------------------: |
| ![Tasks now](images/now-tasks.webp) | ![Tasks proposed](images/a-tasks.webp) |

One list by due date: Late, Today, This week, Later, No date. Tick to finish,
type in the first line to add, click to edit in place. The three columns and the
form at the top of the page go.

### 7 · Journal

Writing comes first: an open field on top, then the entries as text to read, not
as cards. The day's rating is five dots beside the date.

![Journal proposed](images/a-journal.webp)

### 8 · Settings, and Lists and labels

|                      Now                      |                     Proposed                      |
| :-------------------------------------------: | :-----------------------------------------------: |
| ![Personalization now](images/now-vocab.webp) | ![Lists and labels proposed](images/a-vocab.webp) |

The overview shows each setting's current value, so you often do not have to
open it. Personalization is called **Lists and labels**, and each entry is one
line that is edited in place and dragged to reorder, not a card with a number
and a Save button. Whatever deletes something sits in a menu or at the end of
its page.

![Settings proposed](images/a-settings.webp)

### 9 · First run, home page, sign-in

|                     Now                     |                    Proposed                    |
| :-----------------------------------------: | :--------------------------------------------: |
| ![A new account now](images/now-first.webp) | ![A new account proposed](images/a-first.webp) |

A new account is asked one thing: who do you want to keep up with? Three names
and how often are enough to make Today useful; importing a file is the other way
in. The home page makes one plain promise beside a real picture of the product.
The sign-in page is only the form.

![Home page proposed](images/a-home.webp)

### 10 · Rules for words and parts

- **Say it once.** No label above a heading, and no sentence below it that
  repeats it.
- **Speak about people and dates**, never about the system: no workspace scope,
  projection, checkpoint, provider or metadata.
- **Dates are relative within two weeks** ("yesterday", "on Thursday"), and
  short after that. The exact time is in the tooltip.
- **Success is quiet.** "All changes saved" is not printed on a page where
  nothing was changed. Messages meant for screen readers are not shown.
- **One filled button per view**, as wide as its label. Deleting is in a menu.
- **No card inside a card**, and nothing is shown only to say that it is empty.
- **Red means late or destructive**, and nothing else is red.

## To Fix Under Any Look

These are defects, not matters of taste. They need no choice of a look:

1. **A new account cannot save a phone number or an email address.** It starts
   with no contact types, activity types, life event types, genders, reminder
   rules or conversation channels, and has to create them in settings first. It
   does get relationship types, but some of their labels are keys: "bestfriend",
   "inlovewith".
2. **"Last contact" disagrees with itself.** People and the person's page count
   calls and conversations but not activities, so a dinner together does not
   count. Today reads another date and says "No contact recorded" about someone
   you called yesterday.
3. The first-run text about "cataloged delivery slices" on Today.
4. The features page tells visitors that the private workspace is "still in
   active development", and the home page shows them whether the API is ready.
5. The settings overview promises passwords, two-step sign-in, passkeys and
   recovery under Security. The page only lists sessions.
6. The tag filter's chips are all solid indigo, because a rule meant for buttons
   overrides theirs.
7. The audit history shows raw identifiers, and Security shows addresses with a
   network suffix ("/32").

## What The Server Has To Add

- **People:** who the person is, last contact, the next date, and how much of
  the rhythm is left, all in the list's own answer. The page's budget of
  requests does not grow.
- **Last contact:** one rule for Today, People and the person's page, which
  counts activities as well.
- **History:** a title for each entry beside its excerpt.
- **Defaults:** a starting set for the empty lists above, for new workspaces and
  for existing ones whose list is empty.

None of this is expected to need a new schema version.

## Order Of Work

Each step ships alone and leaves the application whole:

1. The seven fixes above and the rules for words (10).
2. The look's colours, type and parts, and the shell (1).
3. One person (4) and Log contact (5).
4. Today (2) and People (3), with what the server has to add.
5. Tasks (6) and Journal (7).
6. Settings (8), then first run, home page and sign-in (9).

A redrawn screen gets new tests for what it does, and its old tests go with the
old screen.

How we will know it worked, with the same 26 people:

- a person's page is at most two screens long, and none of its facts shows a
  Save, Unlink or Delete button until you open it;
- Today is at most one and a half screens long;
- on a phone, the first person is visible without scrolling;
- writing down a call on a person's page takes two clicks and the text;
- a new account can save three people and a phone number without opening
  settings; and
- the budgets for requests and bytes, AA contrast, 44-pixel touch targets and
  full keyboard use hold as they do now.

## What Changes In The Accepted Contracts

Routes, `?section=` addresses, the one page per person, the settings hierarchy,
the data, and every permission stay as they are. An approval changes these, in
the same commits as the screens:

- **Today** joins "needs attention" and "upcoming" into one agenda, so "people
  to reconnect" follows it instead of standing between them. On a phone, recent
  activity stays last; the phone mockup leaves it out. This touches
  [`dashboard-settings-design.md`](../dashboard-settings-design.md),
  [`information-architecture.md`](../information-architecture.md) and
  `AGENTS.md`.
- **One person** shows relationships as one list in the order partner, family,
  friends, work, instead of one group for each. This touches
  [`person-workspace.md`](../person-workspace.md).
- **Personalization** gets a new name on the page. Its route and section IDs
  stay.
