# Adaptle — Implementation Plan

> **Historical implementation plan:** The Phase 0/1 tasks and assumptions below record the original approach, not the current app or deployment status. They include superseded two-tab navigation, reading statuses, scanning, external search, runtime preparation, and region/scheduler details. For current behavior see [Adaptle.md](./Adaptle.md) and [DESIGN.md](./DESIGN.md); use [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md) for current release checks. Phase 2/3 and branching sections below remain proposals, not implemented commitments.

## Problem & Approach

At the start of this plan, the repository contained only the product blueprint ([Adaptle.md](./Adaptle.md)). The original approach was to build the product from scratch:

- **Frontend:** Expo (Managed Workflow + Expo Router) + TypeScript, Android-first dev loop via Expo Go (tunnel mode from Codespaces), with iOS/Web builds kept green.
- **Backend:** Supabase (Frankfurt `eu-central-1`) — Postgres schema, RLS, anonymous auth, `pg_cron` daily publisher, Deno Edge Functions proxying TMDB/Open Library.
- **Content:** Real one-time offline seeding pipeline (Wikidata SPARQL → Open Library → TMDB → LLM hints) producing 250 puzzles + 50 common-thread pairs.
- **Roadmap:** Phase 1 MVP fully working; Phase 2 (retention) and Phase 3 (monetization) scaffolded behind feature flags.

Repository layout:

```
/app            Expo app (Expo Router, 2 tabs)
/supabase       migrations, RLS policies, pg_cron, edge functions (Deno)
/seeding        Node/TS offline seeding pipeline + prompts
```

---

## Phase 0 — Foundation

### 0.1 Scaffold Expo app
- `npx create-expo-app` (managed, TypeScript, Expo Router) in `/app`.
- 2-tab layout: `Play` and `My Library` (per wireframes §5).
- Deps: `react-native-svg`, `expo-linear-gradient`, `react-native-view-shot`, `expo-sharing`, `expo-camera`, `@tanstack/react-query`, `react-native-mmkv`, `@supabase/supabase-js`.
- Tooling: ESLint + Prettier, Jest + `@testing-library/react-native`, strict `tsconfig`.
- Android dev loop: Expo Go + `npx expo start --tunnel` (works from Codespaces).

### 0.2 Supabase project wiring
- `supabase init` in `/supabase`; link to the user's Frankfurt project (needs project ref + access token from user).
- `.env` handling: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`; server-side secrets (TMDB key, service role) only in Edge Function secrets / seeding `.env` (never committed).

---

## Phase 1 — MVP

### 1.1 Database schema & security (migrations)
- 4 tables per blueprint §6: `catalog_items`, `common_thread_pairs`, `user_library`, `daily_scores` (+ indexes on `scheduled_date`, FKs, unique constraints).
- RLS: `catalog_items`/`common_thread_pairs` readable by all authenticated (incl. anonymous) users **but only rows with `scheduled_date <= today`** (prevents puzzle leaks); `user_library`/`daily_scores` owner-only CRUD.
- Anonymous sign-in enabled; later account linking (Apple/Google) stubbed for Phase 2.
- `pg_cron`: the daily puzzle is selected purely by `scheduled_date`, so the cron job is a safety check/materializer (e.g., refresh a `daily_puzzle` view or notify); keep logic in SQL.

### 1.2 Edge Functions (Deno/TS)
- `tmdb-proxy`: movie details, posters, watch providers (keeps TMDB key server-side; adds attribution fields).
- `booksearch-proxy`: internal catalog-first search, then Open Library, then Google Books fallback for `+ Add Book` (strips `description`/`imageLinks` per copyright rules); supports independent **Adaptations only** and **Popular only** filters.
- Shared CORS/auth middleware; unit tests via `deno test`.

### 1.3 Offline seeding pipeline (`/seeding`, Node/TS CLI)
1. `fetch-wikidata`: SPARQL query for book→film pairs (`P144`, `P212` ISBN, `P50` author, `P4947` TMDB id); emits candidate list.
2. `enrich-openlibrary`: title/author/genre/pages from CC0 API (excluding `description`/covers); assign `cover_theme` from genre mapping (§3).
3. `enrich-tmdb`: movie title, year, director, poster path, lead cast → `lead_characters`.
4. `generate-hints`: LLM calls (OpenAI API — user already has a key; a mini-tier model is sufficient and cheap for ~500 short completions) using Prompt A (§7) — only book title+author as input, never TMDB text. Generates the correct short premise, two tailored false premises, keywords, and both existing hints; Structured Outputs + Zod enforce distinct comparable-length choices.
5. `generate-threads`: Prompt B (§7) for 50 common-thread pairs across the 3 pair modes, with decoys.
6. `schedule-and-upload`: assign `scheduled_date` sequence, shuffle decoy character pairs, upsert to Supabase via service role key.
- Each step writes JSON checkpoints to `/seeding/out/` so steps are re-runnable/resumable; include a small `--limit 10` dev mode for fast iteration.
- **User-provided keys needed:** TMDB API key, OpenAI API key, Supabase service role key.

### 1.4 Game engine & Play tab
- Pure-TS game state machine (unit-testable, no React): rounds 1–5 → bonus → summary; hint ladder scoring (3/2/1/1, wrong = 0); bonus +3; 18 max.
- Screens per wireframes: State A (question + hint ladder), State B (reveal card + 1-tap shelf saves), State C (common thread bonus), State D (summary + emoji share text + `view-shot` share card).
- Decoy answers: character pairs from two other adaptations (from puzzle payload), shuffled deterministically per day.
- Streak logic: computed from `daily_scores` history; local-first with MMKV, synced to Supabase.
- Hint 3 (masked movie title): client-side hangman masking of `movie_title`.

### 1.5 Typographic cover component
- `<TypographicCover>` SVG component rendering 2:3 covers from title/author/`cover_theme` using the 6 palettes + motifs table (§3): gradients + simple geometric motifs per theme; dynamic font sizing for long titles.
- Reused in Play prompt, bonus round, library cards, and share card.

### 1.6 My Library tab
- Shelf chips (`To be read` / `Reading` / `Finished`) with counts, search, status filter.
- Book cards: typographic cover, adaptation info (movie, year, streaming via `tmdb-proxy`), status dropdown.
- Library filter: toggle between all books and only books with screen adaptations; the adaptation toggle composes with shelf status and text search.
- **Play adaptation:** one-round practice quiz for saved adaptation books from the Library card; uses the same hints/reveal flow but never changes daily score or streak.
- `+ Add Book`: Open Library text search + `expo-camera` ISBN barcode scan → `booksearch-proxy`; manual books get `tmdb_id = null`.
- Future scheduling uses the full playable catalogue and enforces 3 recent films (1996+) + 2 older films each day, with one reviewed Common Thread per day. Historical/today dates remain immutable.
- Premise play uses two book-specific `premise_decoys` stored with each playable catalog item. A second-pass LLM editor rejects synonymous or unrelated candidates before upload. Daily and library practice share the same deterministic choice builder; legacy same-genre premises remain only as a fallback for incomplete historical rows.
- Add-book popularity: Open Library `readinglog_count`, `ratings_count`, `ratings_average`, and `edition_count` produce a logarithmic popularity score. A popular result requires at least 1,000 reading logs, 50 ratings, and 5 editions; the top 25% of qualifying relevant results are returned. Catalog matches are enriched with these factual metrics when the popular filter is enabled. Popularity metadata is response-only and is not saved to the user library.
- Book-search caching: server-only `book_search_cache` records normalized title, ISBN, adaptation, and popularity responses. TTLs are 6 hours for popular searches, 24 hours for ordinary searches/adaptation resolution, 7 days for ISBN lookups, and 5 minutes for empty results; expired rows are ignored and opportunistically deleted.
- Empty state onboarding screen (per wireframe).

### 1.7 Offline & data layer
- TanStack Query + MMKV persister: today's puzzle prefetched and playable offline; mutations (shelf saves, scores) queued and retried when online.
- Supabase client with anonymous session persistence in MMKV.

### 1.8 QA pass
- Jest unit tests: game engine, scoring, cover theme mapping, hangman masking, streaks.
- Manual E2E on Android (Expo Go): full daily loop, offline replay, library CRUD, share card.

---

## Phase 2 — Retention & Polish (proposed)

- **Push notifications:** `expo-notifications` daily reminder (local scheduled notification at launch; Expo Push via Supabase later).
- **Reader DNA:** attribute bars computed client-side from saved-book genres; new section in My Library.
- **Account linking:** Apple/Google sign-in linking to the anonymous user (Supabase `linkIdentity`).
- **Why read it?:** three pre-seeded factual editorial reasons plus up to three editable private user reasons per saved book. Editorial reasons are generated offline; user edits sync through MMKV and the mutation queue.
- **Archive replay:** a “Play another Adaptle” archive mode for past puzzles. Archived plays never reset today's result, never inflate today's daily score, and use separate replay history. Keep today's completed puzzle single-play in production; the development-only "Replay today" action remains QA-only.

## Phase 3 — Monetization (proposed)

- Feature-flag framework (`app_config` table + local overrides).
- **Adaptle Plus** gating: archive puzzle screen (locked state), streaming release alerts stub, paywall placeholder screen.
- TMDB commercial-license checklist documented in README; no payment SDK integration yet (needs store accounts).

## Proposed Branching Strategy After Phase 1

### Git

- Protect `main` as the production/release branch.
- Implement Phase 2 in `feature/*` branches.
- Merge through reviewed pull requests after tests and staging validation.
- Add a `develop` integration branch only if parallel Phase 2 work needs it.

### Supabase

- Use a separate preview branch or staging project for development.
- Never apply experimental migrations directly to production.
- Add new forward-only migrations; never rewrite migrations already deployed.
- Test schema, RLS, functions, and content in staging before production.

### Public privacy policy

- Host the Expo Router `/privacy` route publicly through EAS Hosting.
- Production URL: `https://adaptle.app/privacy`.
- Keep `/privacy` outside the Play/My Library tab navigator so browser hydration does not redirect it to `/`.
- Verify the public route remains on `/privacy`, returns HTTP 200, and exposes the current contact email before each Play Console submission.
- Redeploy after policy or disclosure changes.

### EAS environments

- `development`: development Supabase and local development builds.
- `preview`: staging Supabase and pre-release QA.
- `production`: live Supabase and release/store builds.

Match each build profile and Expo Update channel to its intended environment.

### Safe rollout rules

- Maintain compatibility with older and newer app versions during rollout.
- Add optional backend capabilities before client features require them.
- Preserve existing endpoints and avoid destructive schema/RLS changes.
- Gate incomplete Phase 2 functionality behind feature flags.
- Back up production data before content or schedule updates.

---

## Future Feature — Book vs. Movie Adaptation Comparison

> **Implementation status:** The v1 schema, offline generation/review workflow, app data layer, and Library/Find comparison UI are implemented on `staging`. Approved editorial content is still required before the feature is populated; production promotion remains gated on human review and preview QA.

### Goal

Offer a spoiler-aware, story-specific comparison between a book and its screen adaptation. The comparison should help users decide whether to read first, watch first, or use either order, while explaining meaningful differences in plot, tone, structure, themes, and omitted material.

Do not present subjective taste as objective fact. The feature should compare versions rather than simply declare that one medium is better.

### Product behavior

- Reuse card taps in Library and Find rather than add a new bottom tab.
- Show the comparison from Library, search, Surprise, and Popular result cards.
- Keep a comparison entry point secondary to active play; expose it only in completed Puzzle or Practice reveals if added there.
- Reuse the existing premise-dialog interaction for an `AdaptationComparisonDialog`, with the current premise preview retained as the fallback for records without approved comparison content.
- Preserve Play, recommendation, save, swipe-dismiss, and long-press reorder controls.

### V1 content model

Classify each adaptation into exactly one of six relationships:

1. `TWIST_TRAP` — one medium can spoil the other.
2. `GLOW_UP` — the film substantially streamlines or reworks the source.
3. `REMIX` — the versions share identity or premise but diverge substantially.
4. `LORE_ICEBERG` — the film helps orient viewers before dense world-building.
5. `FAITHFUL_CONDENSED` — the film follows the story while trimming subplots.
6. `VIBE_SHIFT` — similar story material is presented with a materially different tone or message.

Store a structured comparison containing:

- `archetype`
- `badge_label`
- `recommended_order` (`BOOK_FIRST`, `MOVIE_FIRST`, or `EITHER`)
- `read_first_if`
- `watch_first_if`
- `one_line_verdict`
- editorial status and content version

Use neutral user-facing labels and copy. Internal names such as `GLOW_UP` may remain stable while avoiding claims that an adaptation is objectively superior.
Internal enum names are database/generator concerns only and must never appear in the client UI.

### Database and security

- Add a forward-only Supabase migration for an `adaptation_comparisons` table keyed to `catalog_items.isbn13`.
- Include draft/approved/rejected editorial state, version, generation timestamp, and review timestamp.
- Permit authenticated reads for approved comparisons across the full catalogue, including future, unscheduled, and not-yet-played adaptations.
- Never expose future-scheduled puzzle hints or answers through comparison reads; comparison text is loaded independently from catalogue puzzle content.
- Keep generation and approval service-role-only; do not allow clients to generate, approve, or overwrite comparison text.

### Offline seeding and editorial review

- Add a dedicated `generate-adaptation-comparisons` command to `/seeding`.
- Reuse the provider-isolated LLM client, provide trusted book title, author, film title, and release year, and add a truncated book description plus TMDB overview as source evidence for factual grounding.
- Fetch book descriptions from Google Books, then Open Library, then ISBNdb as the final fallback; fetch movie synopsis text directly from TMDB during offline comparison generation.
- Send the raw source prose only to the offline generation provider. Do not persist it in the checkpoint or Supabase, display it in the app, or reuse it in other puzzle features.
- Require both a usable book description and TMDB overview; skip generation when either source is missing rather than falling back to LLM memory.
- Use structured JSON Schema plus Zod validation.
- Require the model to select one archetype and write story-specific comparisons.
- Ban generic medium clichés such as “internal monologue,” “deeper character development,” “faster pacing,” “visual spectacle,” and “imagination.”
- Validate field lengths, distinctness, neutral wording, spoiler risk, and the permitted enum values.
- Write candidates to reviewable checkpoints before upload.
- Require human review for factual accuracy, adaptation relationship, spoilers, archetype, ordering advice, and specificity.
- Upload only `APPROVED` records.

AI output is a draft, never directly publishable app content.

### App data layer

- Add shared comparison types to `app/src/data/library-data.ts`.
- Extend Supabase catalogue and Library mappings so approved comparisons travel with saved and discovered books.
- Preserve approved comparison data in local/MMKV state for offline use.
- Add a focused comparison fetch function and TanStack Query cache for records not already present locally.
- Do not require live generation or include third-party summaries in client requests.

### UI implementation

- Create reusable comparison-specific components within the existing React Native component system.
- Use `ThemedText`, `ThemedView`, `StyleSheet`, existing parchment surfaces, forest/teal/terracotta colors, and the repository spacing rules from [DESIGN.md](./DESIGN.md).
- Show:
  - work and film titles
  - archetype badge
  - recommended order
  - `Read first if…`
  - `Watch first if…`
  - short verdict
  - existing story premise where useful
- Handle loading, unavailable, error, retry, offline, long-copy, dark-mode, enlarged-text, TalkBack, and close-focus states.
- Keep all interactive touch targets and card behavior consistent with current Library and Find patterns.

### Testing and rollout

- Add seeding tests for schema, enum, length, banned-language, and output-validation failures.
- Add database tests for approved-only reads across all catalogue schedules and isolation of future puzzle hints/answers.
- Add app tests for data mapping, cached/offline behavior, modal accessibility, loading/error states, and fallback premise previews.
- Review a representative sample spanning every archetype before enabling the feature.
- Apply and validate the migration against the staging Supabase project first.
- Generate and approve 10–20 representative comparisons for preview QA.
- Test small phones, long titles and copy, dark mode, TalkBack, offline access, and cards with missing comparison data.
- Add external QA cases to `EXTERNAL_TEST_BOOK.md`.
- Match the EAS preview profile to staging Supabase and promote to production only after backend, editorial, client, and release checks pass.

### V1 exclusions

- No live generation from a user device.
- No user-generated comparison drafts.
- No voting on accuracy or subjective ranking.
- No archetype filtering or browsing.
- No comparison of multiple adaptations for one book.
- No replacement of the existing recommendation heart with a quality score.

---

## Historical Todos

These are the original planning dependencies, not a live task list or evidence of current completion.

| # | ID | Depends on |
|---|----|------------|
| 1 | scaffold-expo-app | — |
| 2 | supabase-setup | — |
| 3 | db-schema-rls | supabase-setup |
| 4 | edge-functions | supabase-setup |
| 5 | seeding-wikidata-ol | — |
| 6 | seeding-tmdb-llm | seeding-wikidata-ol |
| 7 | seeding-upload | seeding-tmdb-llm, db-schema-rls |
| 8 | cover-component | scaffold-expo-app |
| 9 | game-engine | scaffold-expo-app |
| 10 | play-tab-screens | game-engine, cover-component |
| 11 | reveal-share | play-tab-screens, edge-functions |
| 12 | library-tab | cover-component, edge-functions |
| 13 | offline-data-layer | scaffold-expo-app, db-schema-rls |
| 14 | streaks-scores | offline-data-layer, game-engine |
| 15 | qa-mvp | play-tab-screens, reveal-share, library-tab, streaks-scores, seeding-upload |
| 16 | phase2-notifications | qa-mvp |
| 17 | phase2-reader-dna | qa-mvp |
| 18 | phase2-account-linking | qa-mvp |
| 18b | phase2-why-read-it | qa-mvp |
| 18c | phase2-archive-replay | qa-mvp |
| 19 | phase3-scaffolding | qa-mvp |

## Notes & Considerations

- **Secrets:** TMDB key, OpenAI key, Supabase service-role key, and Supabase project ref must come from the user; I'll pause and ask when wiring them. Nothing secret gets committed.
- **LLM provider:** OpenAI instead of Gemini (user already has a key). The seeding LLM step is provider-isolated behind a small interface, so swapping providers later is a one-file change.
- **Copyright guardrails baked in:** no Open Library `description`, no publisher cover images, TMDB text never sent to LLM, TMDB attribution shown on reveal cards. Popularity uses only aggregate numeric Open Library metadata.
- **Codespaces + Android:** Expo tunnel mode lets a physical Android device with Expo Go connect to the Codespace dev server.
- **pg_cron nuance:** since content is pre-scheduled by `scheduled_date`, "publishing at midnight" is enforced by RLS date filtering rather than a cron mutation; cron used for housekeeping (e.g., leaderboard/streak maintenance) only if needed.
- **Blueprint ambiguity (resolved in-plan):** blueprint says each round shows 3 character pairs "from three adaptations" — decoys will be drawn from other catalog items' adaptations in the same day's payload.
