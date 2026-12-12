# Phase 1 Release Checklist

## Required services

- Supabase project: `jjanptapcbijsdkdrvdy` (`eu-west-1`)
- Expo project: `@provenri/adaptle`
- Android application ID: `com.provenri.adaptle`
- iOS bundle ID: `com.provenri.adaptle`

## Preflight

Run from the repository root:

```bash
cd app
npm test -- --runInBand
npm run typecheck
npm run lint
npm run format:check
npx expo-doctor
cd ../seeding
npm test
npm run typecheck
cd ../supabase/functions
npx --yes deno test --allow-env
```

Verify:

- Today's puzzle has exactly five published `catalog_items`.
- Every published main-round item has `premise_short`, exactly two distinct plausible `premise_decoys`, at least two `premise_keywords`, `setting_hint`, and `character_hint`; run the premise-puzzle backfill before release if any are missing.
- Sample the daily and library-practice choices across several genres and verify all three premises are similarly specific, close in length/style, and not obvious cross-genre outliers.
- Confirm the second-pass decoy review has no known synonymous-answer cases in today's five rounds; reject and regenerate any ambiguous pair before release.
- Today's `common_thread_pairs` row exists and references published books.
- Apply `20261212090000_add_book_connections.sql` and `20261212100000_show_all_book_connections.sql` before deploying a client with the Library Common Thread action. After adding catalogue books, run `generate-connections` (dry run, fills only missing slots), review `seeding/out/book-connections-human.md`, then `upload-connections`. Verify the report's coverage table shows every playable book with at least one Book and one Movie connection, and spot-check `get_book_connections` for a released and an unreleased book. Review new pairs for political, racial, antisemitic or religious readings; delete any in both directions, keep ranks contiguous, and add them to `EXCLUDED_PAIRS`. Use `generate-connections --one-sided` to fill books that have a Book thread but no Movie thread (or the reverse).
- Apply `20261212110000_unified_library_connections.sql` before deploying the unified Common Thread client. Verify `get_unified_book_connections` returns distinct partners in ranked order, including scheduled catalogue titles, and that older clients can still call `get_book_connections`. Review newly generated details in their labelled Books or Movies scope before upload.
- Apply and verify `20261128180000_add_daily_puzzle_rpc.sql` on the target Supabase project before deploying a client that calls `get_daily_puzzle`; verify an authenticated call returns today's five books and bonus pair.
- Apply and verify `20261128210000_add_popular_books.sql` before deploying the Popular on Adaptle recommendation row; verify curated fallback and authenticated aggregate ranking.
- Apply and verify `20261128220000_add_practice_scores.sql` before deploying practice points in Profile totals; verify RLS for personal practice history.
- Apply `20261201090000_add_library_recommendations.sql` and `20261201100000_remove_library_reading_status.sql` for the status-free client. The latter permanently removes historical reading statuses and breaks older clients that read or write them: coordinate the rollout and upgrade or retire older clients first. Verify owner-only RLS, existing books remain saved and unrated unless already recommended, and recommendation changes survive offline sync.
- Before releasing the saved-book update client, apply `20261201113000_library_adaptation_updates.sql` and deploy `refresh-library-adaptation` with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `TMDB_API_KEY` available server-side. Verify authenticated ownership, Wikidata-backed verification, cancellation fencing for both update types, transactional recommendation transfer, and retry after interruption on a non-production project. Do not grant clients direct catalog updates. Deploy backend changes only with separate approval.
- Verify the public `book-covers` bucket contains only approved optimized WebP assets. Confirm the client never receives ISBNdb `image_original` signed URLs, and verify poster/typographic fallbacks for rows without a stored cover.
- Apply `20261212070000_add_open_library_cover_provider.sql` before running `backfill-book-covers --apply` with Open Library enabled. Review Open Library-cached covers like other stored covers; they are publisher artwork, not CC0 data.
- Before production release, retain approval evidence for caching ISBNdb originals and confirm the active subscription permits the stored derivatives. Verify the ISBNdb purge procedure and owner are documented; if the subscription lapses or terms change, run the ISBNdb-only purge and confirm no affected object or catalogue URL remains.
- The `20261129113000_remove_external_book_cover_storage.sql` migration removes the old cover metadata table and associated functions; it does not itself establish that old Storage objects, buckets, or deployed Edge Functions have been removed. Before release, inspect the target environment and verify any legacy cover assets remain inaccessible to clients. Plan and approve any necessary cleanup separately; do not delete stored objects or deployed functions without authorization.
- Every future scheduled day has exactly five playable books, a 3 recent / 2 older mix, and exactly one eligible Common Thread; use `hybrid-schedule` and `generate-schedule-threads` before any schedule apply.
- Anonymous authentication is enabled.
- `booksearch-proxy` and `tmdb-proxy` are active. Runtime Find no longer uses external book APIs or LLM services.
- Before releasing catalogue-only discovery, retire older clients' search/preparation flows, delete the deployed `prepare-premise` and `prepare-puzzle` functions, apply `20261201190000_catalogue_only_discovery.sql`, then deploy the updated `booksearch-proxy` before the new client. Backend deployments/deletions and public privacy-policy publication require separate approval. Removing source directories does not delete deployed Edge Functions.
- The forward migration removes only obsolete preparation jobs, their admission RPC, and the external-search cache. Preserve all catalogue books, stored premises, personal Library rows, recommendations, and scores; do not rewrite previously applied migrations.
- Verify Search matches catalogue book titles, authors, and film titles; Surprise and Popular must exclude unadapted, future-scheduled, and incomplete books. Check the header Surprise button, field-adjacent Search button, keyboard submission, single-result behavior, and empty/error states. Old external-search caches must not reappear after an app restart.
- Run `supabase/tests/catalogue_discovery.sql` against a disposable PostgreSQL database with prerequisite migrations, never production/shared databases. Verify published playable eligibility, RLS, organic and curated rankings, and preservation of legacy unadapted shelves.
- Apply `20261202060000_saved_future_catalog_access.sql` after the catalogue-only migration to allow early practice for saved future-scheduled titles. This deliberately reveals those titles' future puzzle content to their owners; clients that know an ISBN can save it to gain access. Run `supabase/tests/saved_future_catalog_access.sql` on a disposable database and verify owner access, removal, isolation, and exclusion from discovery. Backend deployment requires separate approval.
- Preserve `resolve-adaptation` for shared/legacy Practice links and `refresh-library-adaptation` for existing saved-book updates/offline queues. Catalogue content expansion remains an offline seeding operation.
- Verify a playable library practice exposes “Share practice” and its universal `/practice?isbn=...` URL works on a clean browser without exposing premises or hints in share metadata.
- RLS still limits personal tables to the authenticated user.
- The development-only replay control is absent from production behavior.
- No service-role, OpenAI, or TMDB key is in the client bundle.
- Do not publish `/impressum` until the real operator name, serviceable postal address, public email, and working `/contact` route are configured and reviewed. Entity/editorial fields should be omitted when not applicable. The placeholder warning and all “Not configured” text must be absent in release.
- Build and inspect the production web output locally before publishing the Impressum. Keep deployment approval separate from implementation, and confirm the rendered legal values with the operator.
- Contact notifications require server-side `RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, and `CONTACT_TO_EMAIL`; verify the sender domain and perform a real submission.
- Verify anonymous users cannot read or write `contact_requests` directly.

## Production build

The EAS production environment must contain only:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_IMPRESSUM_OPERATOR_NAME` (required before publishing `/impressum`)
- `EXPO_PUBLIC_IMPRESSUM_POSTAL_ADDRESS` (required before publishing `/impressum`)
- Public `EXPO_PUBLIC_IMPRESSUM_EMAIL` (defaults to `contact@adaptle.app`)
- Optional `EXPO_PUBLIC_IMPRESSUM_DIRECT_CONTACT`
- Optional `EXPO_PUBLIC_IMPRESSUM_ENTITY_DETAILS`
- Optional `EXPO_PUBLIC_IMPRESSUM_RESPONSIBLE_PERSON`

## Public privacy policy

- Production policy URL: `https://adaptle.app/privacy`
- Hosted through Expo Router Web on EAS Hosting.
- The `/privacy` route is standalone and must not render inside the Play/My Library tab navigator.
- Before Play Console submission, verify the URL returns HTTP 200, stays on `/privacy` after hydration, and displays `contact@adaptle.app`.
- Review Google Play Data safety and, if releasing on iOS, App Store privacy disclosures against the current data flows and public policy, including recommendations, anonymous identifiers, and third-party lookups.
- Review the privacy policy with appropriate legal guidance, confirm its effective date matches the approved rollout date, and verify the deployed policy matches the approved source. Check the browser-storage, sharing, and Popular disclosures against the target environment.
- Redeploy after policy-content changes:

```bash
cd app
npx expo export --platform web --output-dir dist --clear
npx eas-cli@latest deploy --prod --environment production --dev-domain adaptle --non-interactive
```

Build Android:

```bash
cd app
npx eas-cli@latest build --profile production --platform android
```

## Public Impressum

- Production URL: `https://adaptle.app/impressum`
- The `/impressum` route must remain outside the Play/My Library tab navigator.
- Required preview values are `EXPO_PUBLIC_IMPRESSUM_OPERATOR_NAME`,
  `EXPO_PUBLIC_IMPRESSUM_POSTAL_ADDRESS`, and the public contact email. The built-in
  `/contact` form is the configured direct-contact route.
- Before deployment, run a production web export with the intended environment
  and inspect the rendered page for exact operator details, no incomplete warning,
  no placeholder text, a working contact form link, and a working privacy link.
- After approval, redeploy the same web export used for preview and verify the
  public URL returns HTTP 200 without redirecting after hydration.

Optional Web verification:

```bash
npx expo export --platform web --output-dir /tmp/adaptle-release-web --clear
```

Optional iOS build requires Apple credentials and an active Apple Developer account:

```bash
npx eas-cli@latest build --profile production --platform ios
```

For an iOS Simulator-only build, which does not require device provisioning:

```bash
cd app
npx eas-cli@latest build --profile ios-simulator --platform ios
```

After the simulator build finishes, open its EAS build page, download the `.tar.gz`
artifact, extract it, and install the generated `.app` bundle into a booted
Simulator with:

```bash
xcrun simctl install booted /path/to/Adaptle.app
```

## Launch

1. Install and smoke-test the production artifact on a physical Android device.
2. Verify the anonymous sign-in succeeds.
3. Complete today's six-round flow.
   Confirm both the daily flow and library “Play adaptation” use premise selection, conceal the premise before answering, and show setting/character/keyword hints.
4. Test catalogue adaptation search, Surprise, saving, offline sync, and sharing.
   Test Library Book/Movie/Both recommendations, clearing, filters, disabled options for unadapted books, removal, and direct practice. Recommendations sync for the existing anonymous identity; separate installations cannot be linked without account linking.
5. Confirm today's score and library data survive a full app restart.
6. Publish the production artifact only after those checks pass.
7. Monitor Supabase Auth, database logs, and Edge Function logs during launch.

## Rollback

- **Client failure:** stop the release rollout and republish the previous known-good EAS artifact.
- **Edge Function failure:** redeploy the previous function revision from Git.
- **Schema failure:** do not drop tables or reset production; prepare a new forward-fix migration.
- **Bad puzzle content:** correct the affected `catalog_items` or `common_thread_pairs` row while preserving IDs and scheduled dates.
- **Auth/sync failure:** retain client-side MMKV data and offline queue; fix the remote issue without clearing user storage.

## Content backup

The reproducible content source is the versioned seeding pipeline plus Supabase checkpoints. Before a major schedule upload:

1. Export the `catalog_items` and `common_thread_pairs` production tables.
2. Keep the corresponding seeding checkpoint manifest.
3. Upload incrementally and verify row counts and scheduled dates.
4. Never upload service-role credentials or local `.env` files.
