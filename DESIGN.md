---
name: Heavy Rotation
description: Your year of gym music as a loaded stack of competition plates that also reads as a record.
colors:
  concrete: "#d8d5cf"
  concrete-deep: "#c9c5bd"
  ink: "#141414"
  ink-soft: "#3d3b38"
  steel: "#ececea"
  hub-steel: "#bfc3c6"
  groove: "rgb(0 0 0 / 0.14)"
  plate-edge: "rgb(0 0 0 / 0.28)"
  plate-red: "#d7263d"
  plate-blue: "#1d4ed8"
  plate-yellow: "#f2c200"
  plate-green: "#1c7f45"
  plate-white: "#ececea"
  on-red: "#ffffff"
  on-blue: "#ffffff"
  on-yellow: "#141414"
  on-green: "#ffffff"
  on-white: "#141414"
  alert: "#a8122a"
  ink-hover: "#262523"
  steel-hover: "#ffffff"
  ink-disabled: "#b9b6b0"
  placeholder: "#6a6762"
  rail: "#8f8c86"
  ink-wash: "rgb(20 20 20 / 0.08)"
  ink-rule: "rgb(20 20 20 / 0.12)"
  scrim: "rgb(20 20 20 / 0.55)"
typography:
  display:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "min(clamp(3.25rem, 16vw, 4.25rem), 8.5dvh)"
    fontWeight: 900
    lineHeight: 0.86
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 62"
  display-name:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "min(clamp(2.75rem, 14vw, 4rem), 7.5dvh)"
    fontWeight: 900
    lineHeight: 0.86
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 62"
  display-small:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "min(clamp(2.5rem, 12vw, 3.25rem), 6.5dvh)"
    fontWeight: 900
    lineHeight: 0.86
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 62"
  stat:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 900
    lineHeight: 1
    fontVariation: "'wdth' 62"
  title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.01em"
    fontVariation: "'wdth' 75"
  headline:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 800
    lineHeight: 1.15
    fontVariation: "'wdth' 75"
  list:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 800
    lineHeight: 1.15
    fontVariation: "'wdth' 75"
  lede:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.25
  body:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.4
  fine:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.35
  label:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 800
    letterSpacing: "0.06em"
    fontVariation: "'wdth' 75"
  label-tag:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 800
    letterSpacing: "0.16em"
    fontVariation: "'wdth' 75"
rounded:
  tag: "3px"
  control: "6px"
  card: "18px"
  plate: "50%"
spacing:
  gutter: "clamp(1.25rem, 5vw, 1.75rem)"
  xs: "0.5rem"
  sm: "0.75rem"
  md: "1rem"
  lg: "1.25rem"
components:
  bar-button:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.steel}"
    typography: "{typography.title}"
    rounded: "{rounded.control}"
    padding: "1.05rem 1rem"
    width: "100%"
  bar-button-hover:
    backgroundColor: "#262523"
  bar-button-disabled:
    backgroundColor: "{colors.ink-soft}"
    textColor: "#b9b6b0"
  bar-button-light:
    backgroundColor: "{colors.steel}"
    textColor: "{colors.ink}"
  bar-button-light-hover:
    backgroundColor: "#ffffff"
  bar-button-compact:
    padding: "1.05rem 1.25rem"
    width: "auto"
  text-button:
    textColor: "{colors.ink}"
    padding: "0.5rem 0.25rem"
  field:
    backgroundColor: "{colors.steel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0.85rem 0.9rem"
  tag:
    textColor: "{colors.ink}"
    typography: "{typography.label-tag}"
    rounded: "{rounded.tag}"
    padding: "0.2rem 0.45rem"
  story-card:
    rounded: "{rounded.card}"
    padding: "1.5rem 1.25rem"
  meter:
    backgroundColor: "{colors.concrete-deep}"
    rounded: "5px"
    height: "10px"
---

# Design System: Heavy Rotation

## Overview

**Creative North Star: "The Loaded Bar"**

Heavy Rotation shows a year of gym music as a stack of competition plates on chalk-dusted concrete. The same stack reads as a record: a steel hub, a black spindle, and text that runs around the rim. Each ranked item is a plate. The largest plate is rank 1, and the stack spins when the data loads.

The surfaces are physical and light. The ground is pale concrete. The ink is black rubber. The color comes only from the plates, in the color code of competition bumper plates. The type is one family, Archivo, at three widths. The look is calm and exact, like a calibrated plate, not loud. It is not a year-in-review gradient story, not a Spotify Wrapped copy, and not a dark, neon, aggressive gym look.

**Key Characteristics:**
- A light concrete ground with black rubber ink and five plate colors.
- One typeface, Archivo, in compressed 900 caps, 75% width tracked caps, and normal width.
- Concentric flat plates with a thin rim groove and a stamped kg mark at a different angle on each plate.
- Story cards that stack like plates, with the next card visible under the current card.
- Soft, short, downward shadows. No gradients, no glass, and no glow.

## Colors

The palette is pale concrete and black rubber, with five saturated plate colors that carry rank.

### Primary
- **Competition Red** (#d7263d): The rank 1 plate (25 kg). It is the largest plate in every stack, the first progress plate, and the text caret and accent color.
- **Competition Blue** (#1d4ed8): The rank 2 plate (20 kg). It is also the focus ring color.
- **Competition Yellow** (#f2c200): The rank 3 plate (15 kg), the ground of the top song card, and the text selection color.
- **Competition Green** (#1c7f45): The rank 4 plate (10 kg) and the ground of the top artist card.
- **Plate White** (#ececea): The rank 5 plate (5 kg).

### Neutral
- **Chalked Concrete** (#d8d5cf): The page ground and the ground of the genre card, the set volume PR card, and the empty card.
- **Deep Concrete** (#c9c5bd): The empty track of the sync meter.
- **Black Rubber** (#141414): All primary text, the bar button, the spindle, the meter fill, and the ground of the cover card, the heaviest PR card, and the workout cards.
- **Worn Rubber** (#3d3b38): Fine print, wait messages, legend weights, and steps that are not current.
- **Brushed Steel** (#ececea): Text on black, input fields, the light bar button, and the ground of the end card.
- **Hub Steel** (#bfc3c6): The steel hub at the center of every plate stack.
- **Plate Edge** (rgb(0 0 0 / 0.28)) and **Groove** (rgb(0 0 0 / 0.14)): The outer stroke of each plate and its inner rim groove.
- **Alert Red** (#a8122a): Error messages only.
- **Control states**: Ink Hover (#262523) is the bar button hover. Steel Hover (#ffffff) is the light bar button hover. Ink Disabled (#b9b6b0) is the text of a disabled bar button. Placeholder (#6a6762) is the placeholder text in a field.
- **Rail** (#8f8c86): The bar and the edges of the future plates in the deck progress.
- **Ink washes**: Ink Wash (rgb(20 20 20 / 0.08)) marks the selected month row. Ink Rule (rgb(20 20 20 / 0.12)) is the line above the share actions. Scrim (rgb(20 20 20 / 0.55)) is the backdrop of the share screen.

Text on each plate uses its paired ink token: white on red, blue, and green, and black on yellow and white.

### Named Rules

**The Rank Is the Color Rule.** In a stack, a legend, a runner list, the setup steps, or the deck progress, a plate color means a rank. The order is always red 25, blue 20, yellow 15, green 10, white 5. Get the color from `plateFor(rank)` in `src/plates.ts`. The only other uses are the full ground of a story card and the browser accents: the red caret, the blue focus ring, and the yellow text selection.

**The Plates Carry the Color Rule.** Concrete, rubber, and steel make all other surfaces. Do not add a color that is not a plate color or the alert color.

## Typography

**Display, Label, and Body Font:** Archivo (self-hosted variable font, `font-stretch` 62% to 125%), with the fallback `system-ui, sans-serif`. One family carries all text. The width axis makes the roles different.

### Hierarchy
- **Display** (900, 62% width, min(clamp(3.25rem, 16vw, 4.25rem), 8.5dvh), line height 0.86, uppercase, balanced): Screen titles and card headlines. The **Display Name** variant (min(clamp(2.75rem, 14vw, 4rem), 7.5dvh)) holds artist and song names and breaks long words. The **Display Small** variant (min(clamp(2.5rem, 12vw, 3.25rem), 6.5dvh)) is the sync screen title. The dvh term makes display text smaller on a short phone.
- **Stat** (900, 62% width, 1.5rem, line height 1, uppercase): The values in the end card summary and the large count in a plate hub.
- **Title** (900, 75% width, 1.5rem, line height 1, uppercase): Bar button text. The compact bar button uses 1.25rem.
- **Headline** (800, 75% width, 1.375rem, line height 1.15): The current status line on the sync screen.
- **List** (800, 75% width, 1.25rem, line height 1.15, uppercase): Legend rows. Runner names use the same style at 1.1875rem.
- **Lede** (600, 1.0625rem, line height 1.25 to 1.3): The sentence under a title. The measure is 22ch on the home screen and 34ch on a card.
- **Body** (500, 1rem, line height 1.4): The default text.
- **Fine** (500, 0.8125rem, line height 1.35, Worn Rubber): Account requirements, the unofficial note, and help text.
- **Label** (800, 75% width, 0.875rem, uppercase, tracking 0.06em to 0.12em): Field labels, setup steps, and summary terms.
- **Label Tag** (800, 75% width, 0.75rem, uppercase, tracking 0.16em): Text in a tag box, for example SAMPLE.

All numbers that change use `.num` (tabular figures).

### Named Rules

**The Three Widths Rule.** Use 62% width 900 caps for display text and large numbers. Use 75% width 800 tracked caps for labels and plate marks. Use normal width for text that people read as sentences.

**The Stamped Mark Rule.** Plate text is 75% width 800 caps with wide tracking. Each plate stamps its weight ("20 KG") at its own angle, 67 degrees from the plate above it, so that rotation is visible.

## Layout

The app is phone-first and has one column. Each screen is at most 30rem wide and is centered. The side gutter is clamp(1.25rem, 5vw, 1.75rem), and the padding includes the safe-area insets. There are no breakpoints. Wider viewports show the same column on concrete.

Each screen is a CSS grid with a flexible middle row. The title is at the top left. The plate stack is centered in the middle row. The action sits at the bottom. The stack width is set by the shorter of width and height, for example min(88%, 36dvh, 21rem) on the home screen, so that the stack fits on short phones.

The spacing steps are 0.5rem, 0.75rem, 1rem, and 1.25rem, with 0.3rem to 0.45rem between list rows. A story card has 1.5rem block padding and 1.25rem inline padding, with a 1rem gap between its parts.

## Elevation & Depth

Objects sit on the concrete like rubber and steel on a gym floor. Shadows are soft, downward, short, and neutral black. Flat surfaces with tonal layers do the rest.

**Shadow Vocabulary:**
- **Plate stack** (`box-shadow: 0 10px 12px rgb(0 0 0 / 0.22)` on a circle under the disc): Lifts the whole stack from the ground. The circle does not turn, so the shadow falls down while the disc spins.
- **Story card** (`0 18px 30px -18px rgb(0 0 0 / 0.55), 0 2px 4px rgb(0 0 0 / 0.12)`): Lifts each card off the deck.
- **Bar button** (`0 6px 14px -6px rgb(0 0 0 / 0.45)`): Lifts the main action.
- **Mini plate** (`inset 0 0 0 1.5px rgb(0 0 0 / 0.28)`): A small rank plate with an inner edge and a groove ring at 22%. It has no lift.
- **Legend chip** (`0 0 0 2px` of the text color at 45%): An edge ring, not a lift.

### Named Rules

**The Rubber on Concrete Rule.** A shadow falls down and stays near its object. Do not use glow, colored shadows, hard offset shadows, or blur behind glass.

## Shapes

The circle is the plate. Every circle in the interface is a plate or part of a plate: the stack, the legend chips, the setup step marks, the runner plates, and the spindle. Each plate in a stack has an outer stroke (Plate Edge, 1.2 units of a 200-unit view box) and an inner groove 2.2 units inside it.

Rectangles have small radii. A tag has 3px, controls and fields have 6px, and the meter has 5px. The story card has 18px, the largest radius in the system. Outlines use 2px of the text color. Row rules use 1.5px of the text color mixed at 22% to 30%.

### Named Rules

**The Circle Is a Plate Rule.** Use a circle only for a plate, a plate mark, or the spindle.

## Components

### Plate Stack
**The signature component.** `PlateStack` draws one to five concentric plates in rank order, around a steel hub with a black spindle. The hub can hold a count (Stat type with a small caps label), album art, or nothing. Optional rim text runs around the largest plate and repeats to fill it.
- **Motion:** `drop` scales the stack from 1.12 to 1 and fades it in over 900ms, while the plates turn from -200 degrees to 0 over 1400ms. `loop` turns the stack once every 2.4s for wait states. `none` is still.
- **Accessibility:** With a `label`, the stack is an image with that name. Without one, it is decorative.

### Loaded Bar
**A barbell seen from the side, on each workout type card.** `LoadedBar` draws a thin shaft, a shoulder, and a thicker sleeve in Bar Steel. It loads one plate for each top artist, in rank order, against the shoulder. A small clamp collar with a lever locks the plates.
- **Motion:** When the card becomes active, the bar starts empty. Each plate slides on from the right in 560ms, with a 300ms step. Then the collar slides on and its lever snaps flat in 180ms. The motion runs only on the active card: a card that is not shown yet holds the empty bar, and a card that leaves keeps the bar as it is.
- **Reduced motion:** The plates and the collar fade in one at a time and do not move. The lever does not move.

### Bar Button
**A loaded barbell: black, full width, and heavy.** Black Rubber ground, Brushed Steel text in Title type, 6px radius, 1.05rem by 1rem padding, and the bar button shadow. Hover goes to Ink Hover. Active moves down 2px. Disabled uses Worn Rubber with Ink Disabled text and no motion. The light variant uses Brushed Steel with black text and goes to white on hover. The compact variant is auto width at 1.25rem.

### Text Button
**The quiet second action.** No ground, 700 weight at 0.9375rem, and a 2px underline 4px below the text. Disabled is 35% opacity without the underline. Use it for Back, Next, Disconnect, Sync again, and Cancel.

### Field
**A steel plate with a rubber edge.** Brushed Steel ground, 2px Black Rubber border, 6px radius, and 600 weight at 1.125rem. A Label sits above it. A compact bar button sits beside it in one row.

### Tag
**A stamped mark.** Label Tag type in a 2px box of the text color with a 3px radius. It marks sample data as SAMPLE.

### Legend and Runner List
**The ranked list.** On the home screen and the trend card, each legend row has a plate chip, the plate weight, and the name. The genre list, the runner lists, and the workout lists use one mini plate: a 2.1rem plate with its kg number in Stamp type, an inner edge, and a groove ring. Each genre row has the name, the play count, and a 6px bar in the plate color that compares the plays with the top genre. Each runner row has the name in List type, an optional artist line, and the play count. A long name ends with an ellipsis. The PR tabs use the same mini plate at 1.6rem.

### Share Screen
**The last step of the deck.** "Share my year" on the end card opens a modal dialog on Chalked Concrete. It has the image preview with the story card shadow, then three groups of choices: Card, Colors, and Size. Card and Size choices are chips with a 2px border in ink at 50%; the selected chip is black. The Card choice has two steps. The first step has a chip for each card, and the two PR kinds, Heaviest PRs and Set volume PRs, have their own line under the other chips. When the user picks a PR kind, a row of tiles opens under that line: "All" with the plates of all the PRs, then one tile for each PR with its rank plate, the lift on up to three lines, and the value. The selected tile is black, as a chip is. When the controls are narrower than 21.25rem, each tile is a row with the plate, the lift on up to two lines, and the value. Each color swatch is a 3.25rem tile of the palette ground with three concentric plates; the selected swatch has an ink ring. "Share image" sends the PNG to the share sheet of the device; "Save image" downloads it. On a phone, the actions are in a bar that is fixed to the bottom of the screen, and only the content above it scrolls. The status note, for example "Image saved.", sits beside "Save image". From 52rem, the preview and the choices sit side by side.

### Share Images
**A card that leaves the app.** The Worker renders each image (see ARCHITECTURE.md). Each image has the line "HEAVY ROTATION {year}" and the Hevy username as "@USERNAME" at the top, and "HEAVYROTATION.YARR.IS" at the bottom, both in Stamp type. On a story, these lines are 260px from the top and the bottom edges, clear of the controls of Instagram and TikTok. Between them are the same parts as the deck: plate stacks with rim text and kg stamps, mini plates, and the side-view barbell. The text is in the first person ("I trained to …"). A palette changes the ground, the text, and the five plate colors together, and each palette keeps text contrast at 4.5:1 or more. The default palette is Concrete, with the competition plate colors.

### Workout Images
**Square images for a Hevy post.** Each image is 1080 × 1080, in one of two layouts. The user picks the layout with the "Optimize for" control: two chips, "Feed" and "Sharing", with one sentence under them that tells what the selected layout is for.

The feed layout has a top line with "HEAVY ROTATION" and the workout title and date, and a bottom line with "HEAVYROTATION.YARR.IS" and "@USERNAME". Both lines are 30px, in Stamp type. The content is between the lines. The cards show the duration of the workout, the genres image adds the minutes and the sets, the setlist has the heading "THE SETLIST" in Display type, and the covers image has one line with the songs and the minutes under the wall.

The sharing layout is for the share screen of Hevy. Hevy writes the duration, the volume, and the records across the top of a shared image, and puts its logo and the username in the bottom corners. Thus the top 200px is empty ground, so that the numbers of Hevy stay readable. The content starts 36px below it and is 700px high. The only other line is "HEAVYROTATION.YARR.IS" at the bottom left, 24px, in Stamp type, with its centre 40px from the bottom edge. This position is below the logo of Hevy, so a long username does not cover the address. This layout does not show the workout title, the date, the duration, or the username.

The genres image has a plate stack with one plate for each genre, and the top genre in Display type. The lineup image sets the artist names in Display type. Without a headliner, the lines have almost the same size and fill the width. A headliner gets the first line at the full width; the lines under it are smaller, start at the left edge, and do not get larger. The setlist image has a maximum of 16 numbered rows, with the artist in Stamp type and the song in Body type. With 12 rows or fewer, the artist is 40px and the song is 30px. With 16 rows, the artist is 33px and the song is 25px.

The covers image is a wall of album art with an 8px gap. Each row fills the width of the wall, so a row with fewer covers has larger covers, and that row comes first. The wall shows a maximum of 12 covers. A song without album art has no cover. If no album art loads, each cover is a Hub Steel tile with the artist name, because a plate color means a rank. The images use the palettes of the share images.

### Workout Screen
**One workout, a column of squares.** The screen has the workout title in Display type, a "Home" text button, a strip of workout tiles, the color swatches in one row that scrolls to the side on a phone of the share screen, and each image with its name and two text buttons: "Add to Hevy" and "Save". "Add to Hevy" changes the row to a question with "Post" and "Cancel", because the post shows to other people. After Hevy gets an image, the button reads "Add again", and a status line under the image tells how much space the workout has. An image loads when it comes near the visible part of the screen. A bar fixed to the bottom has "Save all N images". A message about the save shows under the button. From 52rem, the images are in two columns.

The workout strip scrolls to the side, with the most recent workout first. Each tile is a field: Brushed Steel with a 2px ink line and a 6px radius. A tile has the day in Stamp type, the workout title, and the number of songs. The tile of the shown workout is Black Rubber with steel text. A workout with no songs has a tile with no fill and a rail line. The tile takes the keyboard focus, but the user cannot select it. The last tile has a dashed line and the text "Load older workouts". Above the strip, a row of text buttons has one button for each month in the list; a button moves the strip to that month. For a mouse, the row also has "Newer" and "Older", which move the strip by one page.
 The bar stays fixed at each width, and the text buttons of this screen are 44px high. On the home screen, the Build step has two bar buttons: the black button for the year and the outline button "My last workout". The outline button is the bar button with no fill and a 3px ink line inside its edge, for a second action on concrete.

### Setup Steps
**Three plates on the way to the bar.** Hevy, Last.fm, and Build each have a 0.75rem plate mark in rank color. The current step is black with a full plate. Future steps are Worn Rubber with the plate at 35% opacity. Done steps have a 2px line through them.

### Story Card and Deck
**Cards stack like plates.** Each card fills the deck with an 18px radius, the story card shadow, and one ground: Black Rubber, Chalked Concrete, Competition Green, Competition Yellow, or Brushed Steel. The next card sits 12px lower at 95.5% scale, and the card after it 22px lower at 92%. Under the deck, the space is the peek distance plus 4px, so these cards stay clear of Back and Next. A card that leaves turns -10 degrees and moves off to the left. Swipe, edge taps, Back and Next, and the arrow keys move through the deck. When the focus is in a card and the card changes, the new card gets the focus. Cards move in 460ms on the standard ease-out.

The two PR cards, Heaviest and Set volume, come after the top song card. Each card shows one PR, the hero, and starts with the first PR. The record takes the free space, as the stack on the end card does. It has the plate of the rank of the hero and the album art of its song. Under it are the PR value in lb as the name and a caption of short lines: the lift, the gain with an up arrow and the date, and the song. A set volume PR also shows its set, for example "Set 130 lb × 12". The rim says "New Heaviest" or "New Set volume". The up arrow is an SVG in the ink of the card, not a plate color.

When a card has more than one PR, a row of PR tabs is under the caption, one tab for each PR in rank order. A tab has the mini plate of its rank, the lift in List type at 0.875rem on up to three lines, and the value. Each tab has a 2px border in the card ink at 50%, and the 6px control radius. A long word breaks with a hyphen, so that it stays in the tab. When the card content is narrower than 17.25rem, each tab is a row with the plate, the lift on one line, and the value. Because the limit is in rem, a larger text size also gives rows. The pressed tab is the hero: it has a full-ink border and a 14% ink tint. A tap on a tab makes its PR the hero. The new record plays the drop motion again, and the caption rises 0.5rem and fades in over 360ms. A swipe that starts on a tab still moves the deck. With reduced motion, the record changes at once and the caption only fades in.

A tall card scrolls inside its frame. The card actions stay at the bottom of the card on the card ground. When the viewport is 820px high or less, the cards under the active card sit 8px and 14px lower, and the cards use smaller stacks, mini plates, and list rows, so that most cards fit without a scroll. On the end card, the plate stack takes the space that the heading, the summary, and the actions leave, with a minimum of 6.75rem. On the trend card, each month row is 27px high when there is space. The rows get smaller, to 24px at the minimum, when the card content is tall, for example for a three-line heading.

### Deck Progress
**Plates loaded onto a bar.** A 4px gray bar holds one 10 by 18px plate for each card. Past and current plates take their rank color. The current plate grows to 22px high. Future plates are concrete with a gray edge.

### Meter
**The sync progress bar.** A 10px Deep Concrete track with a Black Rubber fill that moves in 500ms. When the total is not known, a 30% fill sweeps across in 1.6s.

### Summary
**The final scorecard.** A list of terms and values with a rule under each row. Terms use Label type at 75% opacity. Values use Stat type.

## Do's and Don'ts

### Do:
- **Do** take every plate color from `plateFor(rank)`, in the order red 25, blue 20, yellow 15, green 10, white 5.
- **Do** keep the ground light: Chalked Concrete (#d8d5cf) for screens, and one of the five card grounds for story cards.
- **Do** set display text in Archivo 900 at 62% width, uppercase, with line height 0.86.
- **Do** use the paired on-plate ink for text on a plate color.
- **Do** put the unofficial note near each "Connect with Hevy" action.
- **Do** mark sample data with the SAMPLE tag.
- **Do** use `cubic-bezier(0.16, 1, 0.3, 1)` for movement, and stop all spin, drop, and sweep motion when the user prefers reduced motion.

### Do not:
- **Do not** use gradients, glass, glow, or neon colors on a dark ground.
- **Do not** make the deck look like a Spotify Wrapped copy, with full-bleed gradients and confetti.
- **Do not** use aggressive gym language or type, for example angry slogans, distressed textures, or slanted type.
- **Do not** add a typeface. Archivo carries all text.
- **Do not** use a plate color for decoration. Use it only for rank, a card ground, or a browser accent.
- **Do not** use a circle for anything that is not a plate.
- **Do not** put a small tracked caps label above a heading.
- **Do not** use hard offset shadows or colored shadows.
