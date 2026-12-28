---
name: Thơm Station
description: Fan-made shelf of JGKiD and Da LAB records, with a live board of the songs the fandom is streaming now.
colors:
  sky: "#0e4a57"
  sky-deep: "#0a3c47"
  sea: "#d8ecef"
  ink: "#0e2f38"
  ink-soft: "#3d5a63"
  cream: "#f5eedf"
  cream-soft: "#c9dfe2"
  coral: "#ff7a5c"
  coral-hover: "#ff9277"
  coral-on-sky: "#ff9a80"
  thread: "#e8462e"
  vinyl: "#141a1d"
typography:
  display:
    fontFamily: "Bricolage Grotesque, Be Vietnam Pro, sans-serif"
    fontSize: "clamp(44px, 7vw, 84px)"
    fontWeight: 800
    lineHeight: 0.9
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Bricolage Grotesque, Be Vietnam Pro, sans-serif"
    fontSize: "clamp(40px, 6vw, 64px)"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "-0.03em"
  number:
    fontFamily: "Bricolage Grotesque, Be Vietnam Pro, sans-serif"
    fontSize: "clamp(40px, 5.4vw, 60px)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum"
  title:
    fontFamily: "Bricolage Grotesque, Be Vietnam Pro, sans-serif"
    fontSize: "26px"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  title-sm:
    fontFamily: "Bricolage Grotesque, Be Vietnam Pro, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.6
  lyric:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 500
    lineHeight: 1.5
  label:
    fontFamily: "Be Vietnam Pro, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.45
rounded:
  focus: "6px"
  knot: "12px"
  pill: "999px"
  round: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "34px"
  section: "56px"
  gutter: "clamp(18px, 4vw, 48px)"
  container: "1200px"
components:
  button-primary:
    backgroundColor: "{colors.coral}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "46px"
  button-primary-hover:
    backgroundColor: "{colors.coral-hover}"
    textColor: "{colors.ink}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.cream}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "46px"
  button-line:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "46px"
  button-line-hover:
    backgroundColor: "{colors.cream}"
  tabs:
    backgroundColor: "{colors.sky-deep}"
    textColor: "{colors.cream-soft}"
    rounded: "{rounded.pill}"
    padding: "4px"
  tab-selected:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "44px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.cream}"
  input-search:
    backgroundColor: "{colors.cream}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 18px"
    height: "50px"
  footer:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.cream}"
---

# Design System: Thơm Station

## Overview

**Creative North Star: "Cá bay trên trời, chim bơi ngoài biển"**

Station is its own site, never the Playground notebook. The world is inverted: the sky is water-coloured and fish fly in it; the sea is air-coloured and birds swim in it. One wavy red thread is both the horizon between them and the progress line of every song being streamed. Every song is a vinyl record whose centre label carries its category colour.

Every view is split in two. A deep teal sky holds the brand, the three tabs and, on Đang cày, the live board; a pale sea below holds the catalogue and the year walk; the ink seabed is the footer. Type is loud and compact in the display face, quiet and readable in the text face. Everything you press is a pill. Surfaces are flat; depth comes only from the sky/sea split and the records' own drop shadow.

**Key Characteristics:**
- Sky over sea on every view, joined by a red thread horizon.
- Progress is drawn as the red thread pulled toward a target, the rest dotted.
- Songs are vinyl records, never cards or cover art.
- Big numbers in the display face at weight 800, tabular figures.
- Pill shapes (999px) for every button, tab, chip, search and select.

## Colors

A cool teal and pale-aqua world with one hot red thread and a coral for action.

### Primary
- **Rối Người Red** (thread): the horizon line, the done part of every progress thread, reached-target knots, focus rings on the sea, link hover, the search caret. It is a line, never a fill.
- **Coral** (coral): the main action button (with ink text), the flying fish, ::selection, footer links, focus rings on the sky, the spotlight row wash (coral at 28% fading out).

### Secondary
- **Coral Hover** (coral-hover): coral button hover only.
- **Coral On Sky** (coral-on-sky): small coral text on the sky (the +24 giờ / +7 ngày gain line, the demo notice). Lighter than coral so it holds contrast on sky teal at 13–15px.

### Neutral
- **Sky Teal** (sky): top band of every view; also the theme-color and the Da LAB record label.
- **Deep Sky** (sky-deep): the tab track sitting inside the sky.
- **Pale Sea** (sea): page background below the horizon; the record's spindle hole.
- **Seabed Ink** (ink): text on the sea, borders of inputs and line buttons, selected chip fill, footer background.
- **Soft Ink** (ink-soft): secondary text on the sea (meta, counts, year ticks, the lyric line); the Underground label.
- **Cream** (cream): text on the sky and footer, input and select fill, selected tab.
- **Mist** (cream-soft): secondary text on the sky (artist lines, unselected tabs, outbound links).
- **Vinyl Black** (vinyl): the record body only.

Category record labels reuse the palette: JGKiD coral with ink, Da LAB sky with cream, Underground soft ink with cream, SoundCloud cream with ink.

### Named Rules
**The One Thread Rule.** Red appears only as a stroked line: horizon, progress, timeline, knot, focus ring. Never as a fill, badge or background.

**The Coral-Lifts-On-Sky Rule.** Small coral text on the sky uses the lighter coral (#ff9a80); full coral is for fills and large shapes.

## Typography

**Display Font:** Bricolage Grotesque 700/800 (fallback Be Vietnam Pro, sans-serif)
**Body Font:** Be Vietnam Pro 400–700 and 400 italic (fallback system-ui)

**Character:** A chunky, slightly quirky grotesque, set tight, for headings and counts; a clean Vietnamese-first sans for everything read.

### Hierarchy
- **Display** (800, clamp(44px, 7vw, 84px), 0.9, -0.035em): the sky heading ("Đang cày").
- **Headline** (800, clamp(40px, 6vw, 64px), 0.95): sea headings; year headings at 40px.
- **Number** (800, clamp(40px, 5.4vw, 60px), 1, tabular): the view count on the board; Spotify count smaller (clamp(32px, 4.2vw, 44px)).
- **Title** (700, 26px, 1.15): pinned song titles; 22px on phones. Song-row titles 18px, timeline knots 16px.
- **Body** (400, 16px, 1.6): running text; notes capped at 46ch.
- **Lyric** (500 italic, 20px, 1.5): the one lyric line in the sea, max 26ch.
- **Label** (600, 12–14px): meta, counts, chip counts, outbound links. Sentence case, no tracking.

### Named Rules
**The Tabular Count Rule.** Every number that changes or gets compared (counts, gains, chip counts) uses tabular figures.

## Layout

Centred container (1200px max) with fluid gutters (clamp(18px, 4vw, 48px)). The sky band runs full width with 34px bottom padding; the sea section has 56px top and 64px bottom padding. The board is a list of pinned songs separated by faint cream hairlines (22% cream); from 900px each pin becomes two columns (title column up to 300px, then the YouTube and Spotify entries side by side with 40px gap). The song list is a three-column row (48px record, text, links on the right) that drops to two columns under 760px, with links below the title. Tabs stretch to full width on phones. The Theo năm timeline is a horizontal strip (min 860px, 1040px on phones) that scrolls and fades out at the right edge on small screens. Minimum target height is 44px for tabs, chips and knots, 46px for buttons.

## Elevation & Depth

Flat. Depth comes from the sky/sea split and the horizon thread overlapping the seam (it sits 14px below the sky's edge). The only shadow is on records in the sky.

### Shadow Vocabulary
- **Record lift** (`filter: drop-shadow(0 8px 10px rgba(4,20,26,.45))`): pinned records on the sky only.

### Named Rules
**The Flat Sea Rule.** No cards, no box shadows. Group with hairlines and space.

## Shapes

Pills (999px) for everything pressable or typed into. Circles for records and category dots (50%). Soft 12px corners only on timeline knot hit areas; 6px on focus rings. Borders are 1.5px (ink on the sea, 55% cream for ghost buttons on the sky). Lines are wavy and round-capped: the horizon, the progress thread and the timeline thread are all hand-drawn curves, never straight rules.

## Components

### Buttons
Rounded and solid, pressing down 1px.
- **Shape:** pill (999px), min height 46px, 15px bold text.
- **Primary:** coral fill, ink text, coral 1.5px border. One per pinned entry ("Xem trên YouTube").
- **Hover / Focus:** lighter coral on hover; 3px red focus ring at 3px offset (coral ring on the sky); translateY(1px) on press.
- **Ghost:** transparent with cream text and 55% cream border, for the sky. **Line:** transparent with ink text and ink border, cream fill on hover, for the sea.

### Tabs
- Three tabs (Đang cày, Kho bài, Theo năm) in a deep-sky pill track with 4px inset; selected tab is a cream pill with ink text; unselected is mist text.

### Chips
- **Style:** transparent pill, 1.5px ink border at 45%, ink bold text, a 12px category dot and a tabular count.
- **State:** hover fills cream with full ink border; selected fills ink with cream text.

### Inputs / Fields
- **Search:** cream pill, 1.5px ink border, 50px tall, inline stroked search icon, red caret; focus draws a 3px red ring around the whole pill.
- **Sort select:** cream pill, ink border, 46px tall.

### Song row
- Small record (48px, 40px on phones), title in display 18px, artist line (2-line clamp), meta in soft ink, platform links on the right. Rows divide with 18% ink hairlines under a 1.5px ink top rule. A linked-to row gets a coral wash and its record spins once.

### Vinyl record (signature)
- Vinyl-black disc with four faint cream grooves, one cream highlight arc, a category-coloured label at 40% of the diameter and a pale-sea spindle hole. Sizes: 64px pinned, 48px in rows.

### Red thread progress (signature)
- A wavy line across the entry: the remainder is a dotted cream line (62% cream, 2.5px); the done part is the red thread (5px) drawn to the song's share of its target; a knot marks the target, turning red and thicker when reached; the target number sits at the right end. On load the red part pulls in once over 1.6s with the ease-out curve after a 0.15s delay. With reduced motion it appears already drawn.

### Timeline
- The same red thread runs across the years with ink ticks; knots are tap targets with a display-face label and a small caption, alternating above and below the line.

### Footer
- Ink seabed, cream text at 82%, coral bold links with an outbound arrow icon.

## Do's and Don'ts

### Do:
- **Do** keep the sky (#0e4a57) on top and the sea (#d8ecef) below on every view, joined by the red horizon.
- **Do** show progress as the red thread toward a target, remainder dotted, with the knot at the target.
- **Do** represent every song as a vinyl record with its category label colour.
- **Do** use the lighter coral (#ff9a80) for small coral text on the sky.
- **Do** use pills (999px) for buttons, tabs, chips, search and select, at 44px minimum height.
- **Do** use tabular figures for every count and gain.
- **Do** honour reduced motion: the thread appears drawn and records do not spin.

### Don't:
- **Don't** use the Playground notebook look (ruled paper, handwriting, sticky notes) anywhere in Station.
- **Don't** use red as a fill or background; it is only a line.
- **Don't** lay songs out as a grid of identical cards with platform pills.
- **Don't** add box shadows; the record drop shadow on the sky is the only lift.
- **Don't** put an audio player or embed on any surface; every listen action opens the platform in a new tab.
