# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Mobile web first (fans play on phones; Piano Tiles is tested on phones over LAN), also used on desktop with keyboard controls. Deployed on Vercel with Supabase.

## Users

Fans of JGKiD and of Thơm, the idol at the centre of the hub. They visit on their phones in short casual sessions, play a few games, unlock pictures for their collections, and compare scores with other fans. Vietnamese-speaking; the interface is in Vietnamese (`lang="vi"`).

A secondary audience is the site's admins, who upload and crop photos, manage albums, game assets, Piano Tiles songs and game visibility through the Admin area.

## Product Purpose

Thơm Playground is a fan hub of mini-games built around Thơm and JGKiD's music. It exists to keep fans engaged and coming back: every game puts Thơm's photos, voice or songs at the centre, and progress turns into something fans can collect and show.

Success means fans return to play, unlock albums and collections, climb leaderboards, earn achievements and listen to JGKiD songs through the games.

## Positioning

These are familiar game genres (minesweeper, whack-a-mole, sliding and jigsaw puzzles, Onet, Connect Four, Simon, gold miner, match-3, UNO, Piano Tiles) re-made entirely around one idol: Thơm's real photos are the tiles, pieces, cards and rewards, and JGKiD's real songs are the Piano Tiles tracks and the radio. A generic game portal cannot copy that, because the value is the idol and the fandom.

## Operating Context

- Players: open the home page, choose a game card, read the game intro, play, see an animated result screen, and unlock pictures or progress. Achievements, leaderboards (ranked boards), personal history, albums, and Thơm Radio sit around the games.
- Guests can play; progress is kept in local storage per device, with Supabase backing leaderboards, sessions and shared content.
- UNO is played online in private rooms of 2–4 friends.
- Piano Tiles uses JGKiD MP3s processed by an audio worker into beatmaps, with difficulty levels, hearts, stars and per-song rankings.
- Admins work in the Admin area: photo uploads and crops, game albums, Thơm Lấp Lánh crops, Piano song uploads and usage rights, worker status.

## Capabilities and Constraints

- 13 games are listed in `src/games/catalog.js`, each with a Vietnamese name, an English genre subtitle, a short playful description, a skill tag, a play time and a colour key.
- Shared sound set, a shared result screen, mascot/intro and game-frame components (`src/components/GameUI.jsx`, `src/components/NewGameUI.jsx`).
- Stack is fixed by the codebase: React 18 + Vite, Supabase, `motion`, `canvas-confetti`. CSS lives in ordered imports under `src/styles/`; that import order preserves the cascade and must not be reshuffled without checking desktop and mobile.
- Storage keys, Supabase schema and game rules are durable: visual work must not change them.
- Song usage rights are managed in Admin; only songs cleared for use are published.

## Brand Commitments

- Thơm is a real idol. Photos and likeness are central and used with affection: playful and celebratory, never mocking or demeaning.
- Copy voice: warm, playful Vietnamese that speaks to the fan directly ("chú Thơm", "nhé!", gentle challenges), as in the catalog descriptions.
- Names in use: "Thơm Playground", "JGKiD", "Thơm Radio", and the game names in the catalog.

## Evidence on Hand

- Real Thơm photos supplied through Admin and in `public/thom-kim-cuong/` (originals and optimized tiles).
- JGKiD song library for Piano Tiles (local test pack under `public/piano/`, production via Supabase Storage).
- No testimonials, player counts or press exist in the repo; do not invent them.

## Product Principles

1. Thơm first: every surface should feel like it belongs to Thơm and the fandom, not a generic game portal.
2. Progress is a keepsake: unlocks, albums and achievements are the reason to come back, so make them visible and satisfying.
3. Phone-first, short sessions: a game should be reachable and playable within seconds on a phone.
4. Respect the idol: likeness and music are used with care and with the rights the admins have cleared.
5. Don't break what fans have earned: saved progress, collections and rankings survive every change.

## Sibling site: Thơm Station

Confirmed with the user on 2026-12-17. Thơm Station is a separate website with its own name and its own look. It shares only infrastructure with Playground: the codebase, the domain (route `/station`, code in `src/station/`), Supabase, Admin and cross-links. None of the Playground facts above about games, progress or the notebook look apply to Station. The old standalone version in `ThomStation/` is reference for content only.

- **Users:** fans of JGKiD / Thơm Da LAB, mostly on phones, who want to find a song and, during release campaigns, know which songs the fandom should be streaming right now ("cày view"), and how far each one has come.
- **Purpose:** a non-commercial, fan-made archive of JGKiD's songs (categories JGKiD, Da LAB, Underground, SoundCloud), searchable, filterable and sortable by year, plus a streaming tracker for campaigns. It must not pass itself off as an official site; the existing copyright and fan-made notice stays.
- **No playback:** Station never plays, embeds or hosts audio. Every listen action opens the official platform in a new tab. YouTube and Spotify are the priority platforms, then Apple Music and SoundCloud.
- **Streaming tracker (new):**
  - Admins pin a few "Đang cày" songs, each with a target (for example 1 million views).
  - The site shows each pinned song's current count, its growth over the last 24 hours and 7 days, and how far it is from the target.
  - YouTube view counts come automatically from the YouTube Data API v3, fetched hourly on the server, with snapshots stored in Supabase.
  - Spotify stream counts are entered by hand by an admin each day, copied from the Spotify app. The official Spotify API gives no stream counts, and the user chose manual entry over paid data services or scrapers. Spotify numbers therefore show the date they were entered, and songs without a manual entry show YouTube numbers only.
- **Undecided:** who holds the YouTube API key and where the hourly job runs (a Vercel cron function or Supabase scheduled function). The key must stay on the server.
- **Evidence on hand:** the real catalog (`src/station/catalog.json`, 162 tracks with platform links) and the career milestones in `src/station/stationCatalog.js`. There are no real view histories yet; never show invented numbers.
