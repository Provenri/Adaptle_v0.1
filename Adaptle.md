# Adaptle — Product & Technical Architecture

This document describes the current implementation and separately identifies future plans. See [DESIGN.md](./DESIGN.md) for the UI specification and [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) for deployment checks.

## 1. Core Concept & Product Strategy

**Adaptle** is a mobile-first, Wordle-style daily book-to-movie trivia game paired with a personal library of optional book and movie recommendations. Instead of confronting new players with an empty shelf or copyrighted book summaries, users immediately play a **5-round daily story-premise challenge** plus a **Round 6 Common Thread Bonus**—saving books from reveal cards.

Completed library adaptation practices can also be shared as a universal
`https://adaptle.app/practice?...` challenge. The recipient can play the
same spoiler-safe premise round directly on web without logging in or
installing Adaptle; installed native builds can hand the challenge into the app
through the `adaptle://` deep link.

### Key Differentiators

- **Game-First Organic Library:** Solves the cold-start problem by letting users discover books through daily gameplay and save them directly from reveal cards.
- **3-Tier Progressive Hint Ladder:** Turns blind guesses into deduction with a risk-reward **15-point daily scoring system** (plus a **+3-point Common Thread Bonus** for an **18-point daily max**).
- **Catalogue-first discovery:** Uses seeded book and screen-adaptation facts, original premise choices, and no live generation during play.

---

## 2. Tech Stack & Offline AI Architecture

### Frontend: React Native + Expo (TypeScript)

- **Framework:** **Expo + Expo Router** with **TypeScript** for iOS, Android, and web.
- **Auto-Generated Covers & Visual Share Cards:** `react-native-svg` + `expo-linear-gradient` to render crisp 2:3 typographic book covers in code; `react-native-view-shot` + `expo-sharing` to generate shareable daily score cards.
- **Offline Caching & Local State:** **TanStack Query** and **MMKV** persist selected successful queries and local library, scores, and pending mutations. Offline access depends on data already being cached.
- **Catalogue discovery:** Find an Adaptation searches existing published, playable catalogue entries by book title, author, or film title. Surprise and Popular use the same catalogue; no scanner or live content preparation is used.

### Backend: Supabase

- **Database:** **Supabase PostgreSQL**; the production project is in `eu-west-1`.
- **Authentication:** **Supabase Auth** anonymous sessions. Linking Apple/Google accounts is a future plan.
- **Daily Puzzle Scheduler:** Seeded catalogue rows become available according to `scheduled_date` and row-level security using the `Europe/Berlin` puzzle date. No cron mutation is required for daily publication.
- **Edge Functions (Deno / TypeScript):** Serve catalogue discovery, securely proxy **TMDB**, verify legacy saved-book updates, and handle contact submissions so provider secrets stay hidden from the client bundle.

### AI Strategy: Offline LLM Seeding

- **No Live LLM During Play:** Premises, hints, and common threads are generated and reviewed offline, then stored in Supabase.
- **Offline Seeding:** The `seeding/` pipeline generates and reviews puzzle content before uploading it. Provider, model, and costs depend on the configured seeding run.
- **Hybrid future scheduling:** The full playable catalogue is planned with exactly **3 recent adaptations (1996+) + 2 older/classic adaptations per day**. Future dates receive only reviewed Common Threads; historical/today dates are protected.

---

## 3. Copyright-Safe Book Sources & Typographic Covers

### Official Book Metadata Sources (100% CC0 Public Domain)

1. **Wikidata (Primary Adaptation Linker — CC0):**
   - Uses structured property **`P144` ("based on")** alongside book ISBN (`P212`), author (`P50`), and movie TMDB ID (`P4947`) via free SPARQL queries to pull verified book-to-movie pairs under **CC0 Public Domain**.
2. **Open Library (Primary Bibliographic Catalog — CC0):**
   - Pulls strictly factual bibliographic metadata from Open Library's dumps/API for offline catalogue seeding, not user searches.
   - Find searches only the internal published, playable adaptation catalogue. There is no external fallback.
   - **Strict Exclusion:** Ignore Open Library's `description` field.
   - **Cover fallback:** After ISBNdb and Google Books, the offline cover backfill may use an Open Library cover image. It is fetched by cover ID, must pass the visual audit, and is optimized and served from Adaptle's Supabase Storage; clients never load Open Library URLs. Cover images are not covered by Open Library's CC0 data dedication.

### Catalogue discovery and popularity

The security-invoker `discoverable_adaptations` view exposes only published catalogue entries with a playable quiz and adaptation metadata. Search, Surprise, and the `get_popular_books` RPC share this eligibility. Popular ranks actual Adaptle Library saves with a five-reader minimum and uses curated catalogue seeds as a cold-start fallback; it does not use external readership metrics.

Users can access and practise future-scheduled catalogue items saved in their own Library before publication. This can reveal their future daily puzzle content; unsaved future items remain hidden and discovery still excludes all future items. A signed-in client that knows an ISBN can save it and gain the same early access.

When a saved Library item is missing from the current server session, Library practice attempts to restore its shelf entry and any local recommendation without overwriting existing server values, then retries the practice lookup. Sync failures are shown instead of being reported as a missing adaptation.

Practice uses a book's stored, distinct tailored false premises when available. Older or invalid entries fall back to other catalogue premises.

The app caches successful catalogue searches under a separate `catalogue-search` query key. The current client no longer uses external search or runtime premise/puzzle preparation. The migration removes the corresponding caches and jobs; retiring previously deployed functions is a separate rollout step in the release checklist. Catalogue expansion and generated content remain part of the offline seeding pipeline.

### Auto-Generated Typographic Book Covers

Typographic covers are rendered in React Native SVG using book title, author, and genre theme:

| Theme ID (`cover_theme`)  | Target Genres                     | Visual Palette & Motif                                |
| :------------------------ | :-------------------------------- | :---------------------------------------------------- |
| **`scifi_teal`**          | Sci-Fi, Cyberpunk, Space          | Deep Teal & Amber gradient with orbital ring geometry |
| **`thriller_navy`**       | Mystery, Crime, Suspense          | Midnight Navy & Gold gradient with sharp grid lines   |
| **`fantasy_plum`**        | Fantasy, Magical Realism          | Royal Plum & Silver gradient with crescent/star motif |
| **`literary_terracotta`** | Literary Fiction, Drama, Classics | Warm Terracotta & Cream with minimalist frame border  |
| **`romance_rose`**        | Romance, Contemporary             | Dusty Rose & Warm Sand with soft overlapping circles  |
| **`nonfiction_forest`**   | Biography, History, Psychology    | Forest Green & Sage with structured editorial stripes |

The Library, Find, and daily/practice question cards display the TMDB screen poster when available, with an accessible fallback when it is not. Typographic book covers are used in book Common Thread tiles and other existing cover contexts. TMDB attribution appears in the daily reveal; usage remains subject to TMDB's terms.

---

## 4. Daily Gameplay Loop, Hints & Scoring

### Part 1: 5-Round Book-to-Movie Premise Match (15 Points Max)

1. **The Prompt:** Displays a work card with the adaptation poster, book and film titles, and available author, year, director, and cast. The player selects the correct one-line premise from **3 shuffled choices**. The same mode powers library adaptation practice.
2. **The 3-Tier Progressive Hint Ladder:**
   - **Start (0 Hints Used):** **3 Points** potential.
   - **Hint 1 — Setting:** Drops round potential to **2 Points** (e.g., _"Dystopian 2019 Los Angeles"_).
   - **Hint 2 — Character Roles:** Drops round potential to **1 Point** (e.g., _"A weary detective and an experimental android"_).
   - **Hint 3 — Premise Keywords:** Stays at **1 Point** as a final rescue clue (e.g., _"humanity · engineered fugitives"_).
   - **Wrong Guess:** **0 Points** (still displays the Reveal Card).
3. **The Reveal:** Keeps the question and work card visible and displays the result, available characters, correct premise, longer story premise, TMDB attribution, a status-free library save action, and a next-round action.

### Part 2: Round 6 — Common Thread Bonus (+3 Points Max)

After Round 5, players unlock a side-by-side bonus round (**18-point daily max**) supporting three rotating formats:

- **`BOOK_PAIR`:** Two auto-generated typographic book covers side by side.
- **`MOVIE_PAIR`:** Two TMDB movie posters side by side when available.
- **`CROSSOVER`:** One typographic book cover paired with a TMDB movie poster when available.

A typographic cover is used for a bonus item without a poster path.

Players choose what both works share out of **3 choices** across `The Setting`, `The Plot`, `The Characters`, `The Director`, or `The Author` (**+3 pts** for a correct match, **0 pts** for a wrong guess). The result remains inline until the player opens the daily score.

---

## 5. App Navigation & Current Screens

The app has four tabs:

- **Play:** A daily welcome opens five premise rounds and the Common Thread bonus. Each answer reveals the result inline; regular-round reveals offer a Library save. The scorecard shows the 18-point total, breakdown, streak, and saved count, and can be shared as an image or, where image sharing is unavailable, as text.
- **Library:** Saved books appear in list or grid view. Users can search, filter by All, Unrated, Book, or Movie, set an optional Book, Movie, or Both recommendation, preview premises, practise an adaptation, reveal a Book or Movie Common Thread to another catalogue book (and save it), remove books, and reorder the list. Reading statuses are no longer used.
- **Find:** Search the published playable catalogue by title, author, or film title; at most one best match is shown, with exact book-title matches preferred over exact film-title matches. Surprise and Popular offer additional discovery. Results can be saved to the Library.
- **Profile:** Shows the guest alias, daily and practice points, completed puzzles, streak, user ID, and links to Privacy, Contact, and Impressum.

Shared Practice and the Privacy, Contact, and Impressum pages are standalone routes. See [DESIGN.md](./DESIGN.md) for layouts and interaction details.

---

## 6. Supabase Data Overview

The following is an overview, not an exhaustive schema; the migrations in [supabase/migrations](./supabase/migrations/) are authoritative.

- **`catalog_items`:** Book and adaptation metadata, artwork paths, hints, correct and tailored false premises, and optional publication schedule.
- **`common_thread_pairs`:** Scheduled work pairs, the correct connection, and decoys.
- **`book_connections`:** Up to three ranked Common Thread partners per book and mode (`BOOK` for book-to-book, `MOVIE` for movie-to-movie) with a category and short detail. Service-role only; `get_unified_book_connections` returns distinct partners from both modes for any catalogue book, released or scheduled, using Find's catalogue visibility (including pairs that are also a future daily bonus). The lowest rank wins for duplicates, with Book first on ties; the client includes the original scope in the detail sentence rather than a separate Books/Movies label. The older `get_book_connections` RPC remains available to existing clients. Seeded offline with `generate-connections` (dry-run report) and `upload-connections`; LLM prompts use only our own catalogue fields, never TMDB text. `EXCLUDED_PAIRS` in `generate-connections.ts` lists pairs removed after editorial review so they are never re-seeded. When a book has a thread in only one mode, the generator offers that partner as a hint for the empty mode (`generate-connections --one-sided` fills just these gaps).
- **`user_library`:** A user's saved ISBNs and save timestamps. The former reading-status column was removed.
- **`library_recommendations`:** Optional per-user Book, Movie, or Both recommendations, associated with saved entries.
- **`daily_scores` and `practice_scores`:** User-owned daily results and completed practice scores.
- **Discovery and puzzle access:** The `discoverable_adaptations` view and `get_popular_books` RPC enforce published, playable discovery. `get_daily_puzzle` returns a day's books and a Common Thread, with a latest-available thread fallback. RLS controls access, including the saved-future-item exception described above.

---

## 7. Offline Seeding Prompt Examples

These are illustrative summaries; the seeding pipeline source contains the current prompts, validation, and review steps. Seeding can be run again when expanding or updating the catalogue.

### Prompt A: Generate premise choices and hints

_Input strictly factual Book Title + Author from Wikidata/Open Library—never pass TMDB text into an LLM._

```text
You are creating factual, spoiler-free trivia hints for the book "{{book_title}}" by {{author_name}} and its screen adaptation.

Generate original, spoiler-free puzzle content:
1. story_premise: A 14-to-24-word central premise.
2. setting_hint: A 4-to-8-word factual when/where description.
3. character_hint: A 6-to-12-word factual description of the lead roles.
4. premise_short: The correct one-line answer, at most 70 characters.
5. premise_decoys: Exactly two false premises, each at most 70 characters, plausible for the same book and genre and comparable to the correct answer in length, structure, and specificity.
6. premise_keywords: Two to four spoiler-free words or phrases from the correct premise.

STRICT RULES:
- Use completely original, neutral wording—never copy publisher blurbs or movie synopses.
- Keep every field strictly spoiler-free and exclude titles, creator names, character names, outcomes, twists, and endings.
- Make the decoys genuinely false by changing the central conflict, role, setting, or objective; never borrow an unrelated book's premise.
- Return three distinct premise labels.

After generation, a strict second-pass editor reviews the decoys for semantic
equivalence with the correct premise, unrelated story drift, spoilers, and
unlike-length wording. Only the reviewed pair is eligible for upload.
```

### Prompt B: Generate Round 6 Common Thread Pairs

```text
Given two works ({{pair_mode}}: BOOK_PAIR, MOVIE_PAIR, or CROSSOVER):
Item A: "{{item_a_title}}" ({{item_a_creator_and_year}})
Item B: "{{item_b_title}}" ({{item_b_creator_and_year}})

Identify ONE genuine, spoiler-free commonality they share from these categories:
"The Setting", "The Plot", "The Characters", "The Director", or "The Author".

Provide:
1. connection_category: The matching category name.
2. connection_detail: A 3-to-6-word factual summary of the shared trait (e.g., "Hostile desert worlds" or "Directed by Denis Villeneuve").
3. Two plausible but FALSE decoy pairs (category + 3-to-6-word detail) that do NOT apply to both works.

STRICT RULES:
- Use completely original, factual phrasing—never copy publisher blurbs or TMDB movie overviews.
- Keep all details strictly spoiler-free.
```

---

## 8. Compliance & Phased Roadmap

### Legal & API Compliance

- **Book Data (100% CC0):** Sourced strictly from **Wikidata (`P144` / `P212`)** and **Open Library** CC0 datasets; zero publisher blurbs or copyrighted book covers stored.
- **TMDB Rules:** TMDB overview text and other movie prose are not passed into LLM prompts. Cast ordering sends only TMDB credit character names, never actor names, so cast members playing characters named in the premise appear first, followed by TMDB billing order. The daily reveal and privacy policy include TMDB attribution. Review TMDB's current terms and any commercial licensing requirements before introducing paid subscriptions or ads.

### Launch Phases

1. **Phase 1 (MVP):** The four-tab app, anonymous accounts, catalogue-backed daily puzzles, Library, Find, and Practice are implemented. Deployment and release verification remain subject to the [release checklist](./RELEASE_CHECKLIST.md).
2. **Phase 2 (planned — Retention & Polish):** Add daily push notifications, Reader DNA attribute bars (computed from saved book genres), account linking that preserves the anonymous user's library, scores, and streak, and a **“Why read it?”** feature with three factual editorial reasons plus up to three private user reasons per saved book.
3. **Phase 3 (planned — Monetization):** Obtain any required TMDB commercial license and launch **Adaptle Plus** (unlimited archive puzzles, streaming release alerts for books users want to read, and optional V2 "What Would I Do" AI playbooks). The alert feature would need a way to identify those books; reading statuses are not currently available.

### Why Read It? — Phase 2

- Show three short, factual, spoiler-free **editorial reasons** on seeded book reveal/library cards.
- Generate editorial reasons once during offline seeding; no live AI calls are triggered by users.
- Let each user add, edit, and remove up to **three private personal reasons** for each saved book.
- Store editorial reasons on `catalog_items` and personal reasons on `user_library`.
- Support offline optimistic edits through MMKV and the existing mutation queue.
- Include the new personal reason text in the privacy policy and deletion/export handling.

### Archive Replay — Phase 2

- Add a **“Play another Adaptle”** action after daily completion to play a past puzzle.
- Archive plays use separate replay history and must never delete or replace today's daily result.
- Archived puzzles do not increase today's score or streak.
- Keep today's completed puzzle single-play in production; `Replay today (development)` remains a QA-only control.

### Proposed Branching Strategy After Phase 1

The following is a proposed workflow for isolating production from ongoing Phase 2 development, not a claim about current branch protections or environments.

#### Git

- Protect `main` as the production/release branch.
- Develop each Phase 2 feature in a `feature/*` branch.
- Merge through pull requests after automated and staging validation.
- Add a `develop` integration branch if multiple large features need to land together.
- Never rewrite production history or commit directly to `main` after launch.

#### Supabase

- Use a separate Supabase preview branch or staging project for Phase 2 work.
- Never test migrations directly against production.
- Add one new forward-only migration per schema change; do not edit migrations already applied to production.
- Validate migrations, RLS, functions, and seeded data in staging before deployment.
- Preserve backward compatibility because old and new app versions overlap during rollout.

#### EAS Environments

- `development`: developer tooling and development Supabase.
- `preview`: staging Supabase and pre-release QA.
- `production`: live Supabase and store/release builds.

Build profiles and Expo Update channels must match their intended environment so Phase 2 code cannot accidentally receive production configuration.

#### Compatibility & Feature Flags

- Add optional columns, tables, and endpoints before making the client depend on them.
- Keep existing endpoints working during staged rollouts.
- Avoid destructive schema, RLS, or data changes.
- Gate unfinished Phase 2 behavior behind remote or local feature flags.
- Take a database backup or export before production content/schedule changes.
