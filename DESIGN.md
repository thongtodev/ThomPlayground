---
name: Thơm Playground
description: Sổ ô ly của fan, a fan's Vietnamese school notebook written in purple ink and marked with highlighters.
colors:
  paper: "#fafaf6"
  ink-purple: "#3a2f96"
  ink-purple-pressed: "#2b2279"
  graphite: "#29243d"
  graphite-soft: "#5c5777"
  oly-line: "rgba(108, 116, 214, .12)"
  oly-square: "rgba(108, 116, 214, .28)"
  margin-pink: "#ea8fab"
  ink-rule: "rgba(58, 47, 150, .3)"
  tape: "rgba(255, 244, 190, .78)"
  tape-edge: "rgba(150, 130, 60, .18)"
  sticker-edge: "#ffffff"
  paper-shadow: "rgba(40, 32, 90, .24)"
  hover-wash: "rgba(255, 228, 92, .42)"
  hl-yellow: "#ffe45c"
  hl-pink: "#ff9ec7"
  hl-green: "#a6ec8a"
  hl-blue: "#8fd0ff"
  hl-orange: "#ffb877"
  hl-lilac: "#cdb0ff"
  paper-lamp-off: "#16213f"
  ink-lavender-lamp-off: "#cbc2ff"
  ink-lavender-pressed-lamp-off: "#ddd7ff"
  text-lamp-off: "#ece9f6"
  text-soft-lamp-off: "#b0b8dc"
  oly-line-lamp-off: "rgba(160, 180, 255, .07)"
  oly-square-lamp-off: "rgba(160, 180, 255, .17)"
  margin-pink-lamp-off: "rgba(234, 143, 171, .42)"
  focus-lamp-off: "#ffe45c"
  scrim: "rgba(24, 22, 40, .62)"
typography:
  display:
    fontFamily: "Playpen Sans, Be Vietnam Pro, cursive"
    fontSize: "clamp(44px, 5.8vw, 76px)"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Playpen Sans, Be Vietnam Pro, cursive"
    fontSize: "clamp(34px, 6vw, 52px)"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "0em"
  section:
    fontFamily: "Playpen Sans, Be Vietnam Pro, cursive"
    fontSize: "clamp(30px, 3.6vw, 40px)"
    fontWeight: 700
    letterSpacing: "0em"
  title:
    fontFamily: "Playpen Sans, Be Vietnam Pro, cursive"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "0em"
  body:
    fontFamily: "Be Vietnam Pro, DM Sans, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: "28px"
  body-sm:
    fontFamily: "Be Vietnam Pro, DM Sans, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  button:
    fontFamily: "Be Vietnam Pro, DM Sans, sans-serif"
    fontSize: "15px"
    fontWeight: 700
  label:
    fontFamily: "Be Vietnam Pro, DM Sans, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    letterSpacing: "0.08em"
rounded:
  sheet: "4px"
  nav: "8px"
  sticker: "10px"
  sticker-icon: "14px"
  hand: "16px 20px 14px 22px / 20px 14px 22px 16px"
spacing:
  oly-fine: "7px"
  oly-square: "28px"
  row: "14px"
  gutter: "clamp(32px, 5vw, 72px)"
  hero-top: "44px"
components:
  button-primary:
    backgroundColor: "{colors.ink-purple}"
    textColor: "{colors.paper}"
    typography: "{typography.button}"
    rounded: "{rounded.hand}"
    padding: "0 24px"
    height: "50px"
  button-primary-hover:
    backgroundColor: "{colors.ink-purple-pressed}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink-purple}"
    typography: "{typography.button}"
  button-secondary-hover:
    backgroundColor: "{colors.hover-wash}"
  game-row:
    textColor: "{colors.graphite}"
    rounded: "{rounded.sticker}"
    padding: "14px 4px 16px 0"
  game-row-name:
    textColor: "{colors.ink-purple}"
    typography: "{typography.title}"
  intro-sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.sheet}"
    padding: "46px clamp(20px, 5vw, 44px) 32px clamp(42px, 7vw, 66px)"
  result-note:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.graphite}"
    rounded: "{rounded.sheet}"
  sticker:
    backgroundColor: "{colors.sticker-edge}"
    rounded: "{rounded.sticker}"
    size: "64px"
---

# Design System: Thơm Playground

## Overview

**Creative North Star: "Sổ ô ly của fan"**

The hub is one sheet of a Vietnamese school notebook kept by a fan. Ô ly paper is the ground, headings are handwritten in mực tím (purple ink), body copy is printed graphite, and the games are the notebook's mục lục: a list of written names, each marked with a highlighter in its own colour. Thơm's pictures are die-cut stickers held on by translucent tape. Nothing is a floating card. Everything is written on, stuck to, or taped over the page.

Density is that of a notebook page: generous line height on the ruling, two columns of entries on desktop, one on phones. Colour is mostly paper and ink. The six highlighters carry the hue, and only as marker strokes under words. Depth comes from physical paper things (a sticker's white edge and soft shadow, a sheet lifted off the page, a strip of tape), never from glow.

Two lighting states share one system. By day the paper is light. When the lamp is off ("tắt đèn": `html[data-theme="dark"]`, set by `src/theme.js` and an inline script in `index.html`; the default "Tự động" follows the device, and the top-bar theme button cycles Tự động → Sáng → Tối, stored under `thom-theme`): the paper turns deep ink blue, the ruling fades, and the ink turns pale lavender. The sheet the fan is actively reading (a game intro, a result note) stays lit. Confirmed rejections: no red-pen grading or teacher stamps, no casino or neon cues, no cold corporate look on fan pages.

**Scope today.** This system covers every route, Admin included: home, top bar, shared game intro and result dialog, every game screen (headers, stats, HUDs, hints, lobbies, level maps, song list), Thành tựu, Bảng xếp hạng and Bộ sưu tập. The shell carries `.app-shell.nb-world` on all non-admin routes; Admin keeps its own console layout (`.adm`, `src/styles/admin-shell.css`) and is re-inked by `src/styles/admin-notebook.css`, which points the `--a-*` console tokens (and, inside `.adm`, the `--ds-*` tokens the Piano and Đêm Diễn editors paint with) at the notebook tokens. Inside that scope `src/styles/19-notebook.css` remaps the legacy `--ds-*` tokens (`--ds-text`, `--ds-text-muted`, `--ds-border`, `--ds-font-heading`, `--ds-font-body`, `--line`, `--muted`) to notebook values, so older game CSS that reads those tokens speaks ink on paper. Game boards that are physical objects keep their own material and sit on the page: the Tặng dép wooden board, the Bốn Quân blue board, the Đào Dép landscape, the Thơm Lấp Lánh gem tray (a fixed deep-ink tray, `#2c2560`, in both lights), the UNO play table and the Piano stage. The Piano stage, `.piano-stage`, restores the old light-on-dark tokens locally because it is a lit stage, not paper. The Đêm Diễn stage, `.nh-stage`, is a fans' concert at night, not a neon club: Thơm's photos on the LED screens, two warm follow-spots, a crowd waving highlighter-yellow and lilac lightsticks on the beat and hand-lettered paper banners. Colours there are solid (the five rank colours are the notebook highlighters); no glows, laser fans or floating shards. Lit sheets that sit on lamp-off paper (intro, result, UNO lobby, and every after-game or pause note: Thơm Lấp Lánh result/pause, Đào Dép pause and reward, the achievement toast, ranking detail) redefine the light paper and action tokens locally. Several of these notes are portalled to `<body>`, outside `.nb-world`, so their rules are written on their own class, not under the shell. Results written on the page itself (Piano, Note Highway, Nhớ Lời Thơm) use the page tokens: a dashed frame, ink-ruled stats. In Admin the page is the ruled grid, the sidebar is the left page with the double margin rule, panels are loose sheets with a ruled edge, the chosen nav item, tab or song is a full yellow highlight with dark ink, and the crop dialog (portalled to `<body>`) is a lit sheet written on its own class. Editor canvases (waveforms, note charts) keep their own drawing colours.

**Key Characteristics:**
- Ô ly ruling (fine line every 7px, square every 28px) with a double pink margin line.
- Purple-ink handwriting for anything written; printed graphite for anything read.
- Six highlighters, one per catalog colour key, used as strokes under words.
- Stickers with white die-cut edges, slight tilts, held by translucent tape.
- Lamp-off dark mode; the active sheet stays lit.
- Lines of writing, not boxes: dashed and dotted rules separate content.

## Colors

Paper and ink, with six highlighters as the only saturated hues.

### Primary
- **Mực Tím (Purple Ink)** (ink-purple): every handwritten heading, game names, the brand wordmark, links, and the filled action button. Hovered actions deepen to **Pressed Ink** (ink-purple-pressed).

### Secondary
- **The Six Highlighters** (hl-yellow, hl-pink, hl-green, hl-blue, hl-orange, hl-lilac): marker strokes under words. They map one-to-one to the catalog colour keys: yellow to yellow, pink to pink, mint to green, blue to blue, peach to orange, lavender to lilac. Pink marks the hero phrase; yellow marks personal bests, text selection and the active toolbar button. They are applied through `color-mix` at the highlighter alpha (85% by day, 92% with the lamp off), never as opaque card fills.

### Tertiary
- **Margin Pink** (margin-pink): the double margin line only, a 2px and a 1px stroke 3px apart.
- **Tape Butter** (tape, tape-edge): translucent tape strips with dashed torn ends.

### Neutral
- **Notebook Paper** (paper): the page ground and the face of every lit sheet.
- **Graphite** (graphite): body text on paper. **Soft Graphite** (graphite-soft): meta lines, genre subtitles, descriptions, counts.
- **Ô Ly Blue** (oly-line, oly-square): the fine and square ruling, lavender-blue at low alpha.
- **Ink Rule** (ink-rule): the header rule under the top bar, section rules, dotted leaders, dashed dividers, outline buttons.
- **Sticker White** (sticker-edge) and **Paper Shadow** (paper-shadow): the die-cut edge and the soft contact shadow of stickers.
- **Hover Wash** (hover-wash): a pale yellow wash for hover on nav links, outline buttons and record rows.
- **Lamp-off set** (paper-lamp-off, ink-lavender-lamp-off, ink-lavender-pressed-lamp-off, text-lamp-off, text-soft-lamp-off, oly-line-lamp-off, oly-square-lamp-off, margin-pink-lamp-off): the same roles with the lamp off, switched by `prefers-color-scheme: dark`. Focus turns highlighter yellow (focus-lamp-off) so it stays visible on ink-blue paper.
- **Scrim** (scrim): the dim behind the result note.

### Night stage
Đêm Diễn's play screen is a fans' concert at night, outside the notebook: the notebook's own highlighters and paper under stage lights. Declared once on `.nh-stage` (src/styles/note-highway.css) as `--nh-*`; the canvas (src/features/note-highway/renderer.js) draws the sky, the LED wall and the seasonal stages' art.
- **Night Panel** (`--nh-night`, rgb 10 8 26): the backing of the score, the title, the buttons and the Fever bar, at 0.6 to 0.9 alpha so the stage shows through.
- **Stage Yellow** (`--nh-yellow`, = hl-yellow #ffe45c): the score's highlights, Perfect, the progress line, the Fever bar filling.
- **Stage Pink** (`--nh-pink`, #ff9ec7): Fever on (with "×2"), Miss and Wrong, the fanchant.
- **Stage Paper** (`--nh-paper`, = paper #fafaf6): photo frames, the Fever track, words on the dark.
- **Stage Ink** (`--nh-ink`, #1a1030): text on a yellow or pink fill (rank letters, the main pause button).
- HUD text sizes follow the screen (`clamp(…, vmin, …)`) rather than the notebook's type ramp: the same stage plays on a phone held sideways and on a TV.

### Named Rules
**The Highlighter Rule.** Colour lives under words, not behind boxes. A game's catalog colour key appears only as its highlighter stroke; no surface is filled with a highlighter hue.

**The Lamp-Off Rule.** Dark mode is the same notebook with the lamp off, not a new palette: paper, ink and ruling switch to their lamp-off values through the same `--nb-*` tokens. The active sheet (intro sheet, result note) re-declares the light tokens on its own scope and stays lit.

**The Marker-On-Dark Rule.** With the lamp off a translucent highlighter turns muddy, so at rest it is a thin bright stroke under the word (0.14em at the baseline), and a full highlight covers the whole line box and flips the text to the lamp-off paper colour, like marker on paper.

## Typography

**Display Font:** Playpen Sans (with Be Vietnam Pro, cursive)
**Body Font:** Be Vietnam Pro (with DM Sans, sans-serif)

**Off-page font:** Baloo 2 (with DM Sans) stays loaded only for surfaces outside the paper: the lit Piano stage (`.piano-stage`). Never use it on the notebook.

**Character:** Two hands on one page. Playpen Sans is the fan's handwriting, rounded and legible with full Vietnamese diacritics; Be Vietnam Pro is the notebook's printed text, plain and well spaced.

### Hierarchy
- **Display** (700, clamp(44px, 5.8vw, 76px), 1.1; phones clamp(40px, 11.5vw, 52px)): the hero line on the home page, purple ink, one phrase highlighted pink.
- **Headline** (700, clamp(34px, 6vw, 52px), 1.12): the game name at the top of an intro sheet; the result note heading uses the same hand.
- **Section** (700, clamp(30px, 3.6vw, 40px)): section headings on the sheet; record headings at 28px.
- **Title** (700, 24px, 1.3; phones 20px): game names in the mục lục, each on its highlighter stroke. Personal-best numbers (22px) and ranks (18px) are also handwritten.
- **Body** (400, 16px / 28px, max 30em; phones 15px / 26px): hero copy, sitting on the 28px ruling. Intro copy is 15px / 1.65, max 52ch. **Body-sm** (14px, 1.55, max 46ch): game descriptions and rules lines.
- **Button** (700, 15px): every button and nav label is printed, never handwritten.
- **Label** (600, 11px, 0.08em tracking): genre subtitles under game names and under the intro title, counts and meta (play time and skill at 12px).

### Named Rules
**The Two Hands Rule.** Playpen Sans is for words someone wrote: headings, game names, scores, ranks, the name entry field. Everything that is read or pressed (body, buttons, nav, labels, meta) is Be Vietnam Pro. Never set body copy or buttons in the hand.

**The Subtitle-Follows Rule.** A game's genre line sits under its handwritten name as a subtitle, never above it as a kicker.

## Layout

The page is one sheet. Content sits inside a 1240px column; the pink margin line tracks the column's left edge (max(12px, (100vw - 1240px) / 2 + 12px)), and the top bar's padding follows the same edge plus 28px. The ruling repeats every 7px with a square every 28px, and the hero body uses a 28px line height so print sits on the squares.

- **Home, desktop:** hero copy on the left, the banner sticker taped on the right; below it the mục lục in two columns (column gap clamp(32px, 5vw, 72px), row gap 4px). Each entry is a three-column grid: 64px sticker; name, genre subtitle and description; right-aligned meta (play time over skill). From 1100px a dotted leader runs from the name to the meta; below that the name wraps and the leader is dropped.
- **Home, phones (600px and below):** single column, sheet padding 26px left and 18px right so the margin stays clear, 54px stickers, 20px names, descriptions hidden, the hero sticker sized min(86%, 340px) wide.
- **Intro sheet:** centred, max 600px, the back link aligned to the sheet's left edge above it. The sheet carries its own ruling and margin at 27px, so the page underneath drops its margin line. Rules are lines on the ruling: a 22px ink icon column and text, 7px vertical padding, no boxes.
- **Result note:** a lit note over a scrim; heading first, the game name under it, then lines separated by dashed rules (personal best, eligibility, recent history), then the ranking table on fine rules. The action bar keeps a paper background.

## Elevation & Depth

Depth is physical paper, nothing else. Surfaces on the page are flat; only things that are stuck on or lifted off cast a shadow, and the shadow is soft and short.

### Shadow Vocabulary
- **Sticker contact** (`box-shadow: 1px 3px 5px var(--nb-shadow)` with a 2-3px white edge): game stickers, the brand mark, the intro icon. The hero sticker uses four 3px white `drop-shadow`s for a die-cut edge plus `drop-shadow(2px 6px 7px var(--nb-shadow))`.
- **Lifted sheet** (`box-shadow: 0 1px 1px rgba(40,32,90,.1), 0 18px 34px -16px rgba(20,16,50,.45)`): the intro sheet.
- **Taped note** (`box-shadow: 0 1px 1px rgba(40,32,90,.1), 0 22px 44px -18px rgba(10,8,30,.6)`): the result note over the scrim.
- **Ink button** (`box-shadow: 0 5px 12px -5px var(--nb-shadow)`): the primary button; removed on press.
- **Tape** (`box-shadow: 0 1px 2px rgba(40,32,90,.08)`): tape strips.

### Named Rules
**The Taped-Not-Floated Rule.** Nothing hovers. A picture is a sticker or is taped; a sheet is lifted or taped. No glows, no coloured shadows, no hard offset block shadows.

## Shapes

Paper geometry with a hand-made wobble. Sheets are near-square (4px). Stickers have soft 10px corners (14px for the intro icon, round for the brand mark) and sit tilted: -5 and +4 degrees alternating in the list, -6 for the brand mark, +4 for the hero sticker. Tape strips are 104 by 26px, rotated -3 to -7 degrees, with dashed ends. The primary button has an uneven hand-cut radius. Dividers are strokes, not containers: a 2px solid ink rule under the top bar and above records, 1px dashed rules between lines of a note, 2px dotted leaders in the mục lục. The name field in the result note is a 2px underline, not a box.

## Components

### Buttons
- **Shape:** hand-cut uneven radius (16px 20px 14px 22px / 20px 14px 22px 16px), 50px tall, 24px side padding.
- **Primary:** purple ink fill, paper text, printed 15px / 700, soft ink shadow. With the lamp off the fill is pale lavender with ink-blue text.
- **Hover / Focus:** hover deepens the ink and lifts the button 1px with a -1 degree tilt; press drops it 1px and removes the shadow (0.15s ease-out). Focus everywhere on the notebook is a 2.5px dashed outline at 3px offset in ink (highlighter yellow with the lamp off).
- **Secondary:** transparent with a 1.5px ink-rule border and ink text; hover fills with the yellow wash.
- **Text action:** small actions such as "Chi tiết" are ink text with a dotted underline at 3px offset.

### Mục lục entry (signature)
The game list is a table of contents, not a card grid. Each entry is a tilted 64px sticker, the game name handwritten in purple ink on a low highlighter stroke in its catalog colour (0.34em tall at 90% height), the genre as a printed label subtitle, a soft graphite description, and right-aligned meta joined by a dotted leader on wide screens.
- **The highlighter interaction:** hover or focus sweeps the stroke up to a full 0.95em highlight (0.3s cubic-bezier(.2,.8,.2,1)), the row nudges 3px right and the sticker straightens and grows to 1.06. Press holds the full highlight and drops the row 1px. With the lamp off the rest stroke is 0.14em at the baseline and the full highlight covers the line box with dark text. Reduced motion removes the sweep, the nudge and the tilt change.

### Stickers and tape
Pictures of Thơm are die-cut stickers: white edge, soft contact shadow, a slight tilt, often a strip of tape. They are shown whole and with affection; never cropped for a joke, distorted or defaced.

### Navigation
The top bar is the notebook's header band: paper background with a 2px ink rule underneath. The brand mark is a round tilted sticker; the wordmark is Playpen 21px / 700 in ink with a printed soft subtitle. Nav links are printed 600 graphite with an 8px-radius yellow wash on hover. Icon buttons are transparent with a 1.5px rule border; the active one takes a yellow highlighter fill.

### Intro sheet
A lit ô ly sheet lifted off the page and taped at the top centre. Order: tilted sticker icon, handwritten headline, genre subtitle, body copy, rules written on the ruling with ink icons, then the primary start button left-aligned.

### Result note
A lit note taped over a dim scrim, fine ruling on its face. The heading is handwritten (soft graphite on a loss), the game name follows in printed ink as its subtitle, the personal best is handwritten on a yellow highlighter, sections are separated by dashed rules, ranks are handwritten in the ranking table, and the name field is written on an underline.

### Inputs / Fields
On the notebook a field is a line to write on: transparent, no box, a 2px ink-rule underline, entry text in Playpen 18px ink.

## Do's and Don'ts

### Do:
- **Do** draw every notebook surface from the `--nb-*` tokens so day and lamp-off modes stay in step.
- **Do** keep the ô ly ruling at 7px fine and 28px square, and the double pink margin line at the column edge.
- **Do** mark a game with its catalog colour key's highlighter (peach to orange, yellow to yellow, lavender to lilac, mint to green, blue to blue, pink to pink).
- **Do** handwrite headings, names and scores in Playpen Sans and print everything else in Be Vietnam Pro.
- **Do** present Thơm's photos as whole, tilted die-cut stickers with tape: affectionate and celebratory.
- **Do** keep the active sheet (intro, result note) lit when the lamp is off.
- **Do** separate content with ink rules, dashed lines and dotted leaders instead of boxes.
- **Do** box each region (mục lục, records, stats strip, play area, achievement group, leaderboard, album, level map, song list, HUD panels) in one dashed frame: `var(--nb-dash)` (2px dashed, ink at 62%) with `var(--nb-dash-radius)` (10px), the way a student marks a section in the notebook. One frame per region, never a frame inside a frame; a finished state (e.g. a completed objective) turns its frame solid ink.
- **Do** scope new game or page styles under `.app-shell.nb-world` and read `--nb-*` tokens; a new physical board may keep its own material, but its labels, stats and hints are written in ink on the page.

### Don't:
- **Don't** use red-pen grading, red ticks and crosses, circled scores, or teacher stamps.
- **Don't** add casino or neon cues: glows, chrome, flashing lights, slot-machine gold.
- **Don't** give fan pages a cold corporate look: grey dashboards, uniform card grids, stock icons in tiles.
- **Don't** crop, distort, deface or caption Thơm's photos in a mocking way.
- **Don't** fill cards or panels with a highlighter colour; highlighters go under words.
- **Don't** extend the previous dark-plum tokens or Baloo 2 on any surface that has moved to the notebook.
- **Don't** reshuffle the CSS import order in `src/styles.css`; the notebook stylesheet loads last on purpose.
