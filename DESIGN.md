---
version: alpha
name: Adaptle
colors:
  primary: "#173E32"
  primary-strong: "#163C32"
  secondary: "#117579"
  tertiary: "#A84732"
  amber: "#F2A65A"
  success: "#2F7D5D"
  background-light: "#FBF9F5"
  background-dark: "#000000"
  surface: "#F5F0E8"
  surface-muted: "#F4EEE6"
  surface-selected: "#E0E1E6"
  surface-highlight: "#EDF3EC"
  border: "#D9DFDB"
  border-warm: "#E0D8CF"
  text-primary: "#000000"
  text-primary-dark: "#FFFFFF"
  text-secondary: "#60646C"
  text-secondary-dark: "#B0B4BA"
  text-forest: "#173E32"
typography:
  title:
    fontFamily: Spline Sans
    fontSize: 48px
    fontWeight: 600
    lineHeight: 52px
  subtitle:
    fontFamily: Spline Sans
    fontSize: 32px
    fontWeight: 600
    lineHeight: 44px
  body:
    fontFamily: Spline Sans
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
  small:
    fontFamily: Spline Sans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  small-bold:
    fontFamily: Spline Sans
    fontSize: 14px
    fontWeight: 700
    lineHeight: 20px
  cover-serif:
    fontFamily: Georgia
    fontWeight: 700
rounded:
  sm: 8px
  card: 14px
  progress: 16px
  panel: 18px
  welcome: 24px
  full: 999px
spacing:
  half: 2px
  one: 4px
  two: 8px
  three: 16px
  four: 24px
  five: 32px
  six: 64px
components:
  primary-button:
    backgroundColor: "#173E32"
    textColor: "#FFFFFF"
    rounded: 999px
    padding: 16px
  secondary-button:
    backgroundColor: "#FFFFFF"
    textColor: "#163C32"
    rounded: 999px
    padding: 8px 16px
  hint-card:
    backgroundColor: "#F4EEE6"
    rounded: 14px
    padding: 16px
  answer-card:
    backgroundColor: "#F4EEE6"
    rounded: 14px
    padding: 16px
  result-correct:
    backgroundColor: "#2F7D5D"
    textColor: "#FFFFFF"
    rounded: 12px
    padding: 16px
  result-incorrect:
    backgroundColor: "#A84732"
    textColor: "#FFFFFF"
    rounded: 12px
    padding: 16px
---

# Adaptle visual system

## Platform

- Adaptle is an Expo Router + React Native application for mobile, with a React Native Web build.
- Use portrait-mobile layouts as the primary design target unless a request explicitly targets web-only desktop.
- Implement designs with existing React Native primitives, `StyleSheet`, Expo Router, and repository components.
- Do not introduce Tailwind, shadcn/ui, DOM elements, CSS-in-JS, or React web assumptions into the app.

## Visual atmosphere

- Warm, restrained, literary-cinematic, and clear rather than gamified or dashboard-like.
- Warm off-white or black platform backgrounds carry the screen; darker warm parchment surfaces define content groups. White remains reserved for controls and intentionally raised white surfaces.
- Deep forest green anchors actions and navigation. Teal marks active progress and labels. Terracotta is reserved for adaptation prompts, answer markers, removal, and incorrect states.
- Favor clear editorial hierarchy over decorative flourishes, hero photography, invented statistics, or extra marketing copy.
- Use restrained forest-tinted shadows to give collectible and interactive surfaces a physical hierarchy. Reserve the strongest elevation for floating actions and navigation; keep form fields and reading surfaces visually calm.
- Pressable raised surfaces should compress slightly when pressed without changing copy, geometry, or accessibility state.

## Typography

- On web, the display stack begins with Spline Sans, then Inter/system sans-serif.
- On native platforms, use the platform sans family through `Fonts.sans`.
- Georgia/serif typography is reserved for generated typographic book-cover artwork.
- Match the repository's `ThemedText` sizes: `small`/`smallBold` at 14/20, `default` at 16/24, `subtitle` at 32/44, and `title` at 48/52.
- Do not replace the implemented sans-serif app hierarchy with a Newsreader or other editorial serif treatment.

## Layout

- Standard mobile page horizontal padding is 16px. The Puzzle welcome and puzzle scorecard retain 24px page padding; nested card padding is unchanged.
- The shared spacing scale is 2, 4, 8, 16, 24, 32, and 64px.
- Major screen content gaps are 16–24px; controls and list rows commonly use 8px.
- Keep interactive content clear of the floating tab bar: use the existing `BottomTabInset` plus 64px or an equivalent safe bottom inset.
- Maximum content width is 800px.

## Existing components to preserve

### Header

- Use the 48×48 dark-green rounded `OpenBookArchAppIcon` tile centered in a 56px header slot in Play, Library, and Profile headers.
- Use the same tile at context-specific sizes elsewhere outside Welcome (52px in Privacy Policy and 34px in shared score artwork).
- On the dark-green shared score card, invert the 34px tile to a cream `#FFF8E7` background with a forest `#173E32` glyph for contrast.
- Default tile colors are `#143326` for the background and `#F5F2EB` for the glyph.
- Align Play and Library headers to the same three-part geometry: logo at the content's left edge, title after the 56px logo and 8px gap, and action centered in a 56px slot at the right edge.
- Use compact 24px/32px semibold, single-line titles for `Round <n> of 5`, `Common Thread`, `Library`, `Profile`, and `Daily complete`.
- Keep Play's streak control and the Library and Find search controls horizontally aligned with the title.
- Keep header additions aligned to the existing component rather than introducing a top navigation bar.

### Welcome mark

- Use the themeable open-book arch SVG at 88×88 on the Welcome card.
- Default mark color is `#143326`; keep the existing `Adaptle` accessibility label.
- The Welcome mark remains transparent and is not used for page headers, score sharing, or platform launcher icons.
- Place a forest ADAPTLE wordmark directly below the Welcome mark before the welcome eyebrow.
- Keep the Welcome statement followed directly by the primary puzzle button; do not add a separate play/book icon between them.
- Expo launcher, Android adaptive, and web favicon assets use the same rounded tile geometry and `#143326`/`#F5F2EB` palette. Splash artwork is managed separately.

### Bottom navigation

- Exactly four tabs: `Wall`, `Library`, `Find`, and `Profile`.
- Tabs sit inside one elevated white floating capsule with a subtle warm-gray border and 8px inner padding.
- Each tab is a 56px-minimum pill with the icon above its 12px label and a 2px gap.
- Selected tab: soft mint `#E6F1ED` with forest `#163C32` icon/text and no elevation.
- Unselected tab: transparent within the white capsule with `#163C32` icon/text.
- Capsule shadow uses forest `#173E32`, 0.16 opacity, 4px vertical offset, 12px radius, and Android elevation 8.
- The daily Play page is available from the first `Play today's puzzle` link on Profile and renders without the tab capsule. Its welcome screen has the same `← Back` link as the other Profile pages, top left, returning to Profile before the puzzle starts.
- The Wall header uses the same 48px app icon geometry as Library and Profile, with `New updates every 30 minutes` under its `Wall` title. Below the header, the same centred muted helper as Library reads `Tap a card to flip the artwork. Long-press to enlarge.`
- Wall cards are shared across users and ordered by each pair's newest published snippet. A card starts on the movie poster and tapping the artwork flips it to the book cover while replacing the title, creator, and year below in the same action. Long-pressing the banner opens Library's centred enlarge popup for the visible face, with `Book`/`Movie`, title, creator, year and source attribution.
- Wall artwork uses movie `Title · Director · Year` metadata on the front and book `Title · Author · Publication year` metadata on the back. Attribution remains tied to the visible face.
- Wall artwork uses a 5:2 landscape banner inside each card. A blurred, lightly misted copy of the visible artwork fills the banner background, and the sharp portrait movie poster or book cover sits centred at full banner height on top. The banner has no overlaid text. Library and Find retain their portrait presentation.
- Every Wall snippet comes from reviewed catalogue copy: adaptation comparisons supply `Why read the book first`, `Why watch the movie first`, and `A main difference` copy; Library `book_connections` supply Common Thread copy and the connected book/movie identity. Daily `common_thread_pairs` are never used, to protect future puzzle answers.
- Below the identity block, each Wall card ends with a Facebook-style action bar under a hairline divider: three equal icon-only buttons (open book for Premise, balance scale for Comparison, linked rings for Threads), with the names kept as accessibility labels. There is no inline snippet text on the card. `Premise` opens the existing catalogue premise dialog. `Comparison` and `Threads` show a teal count badge of the snippets of that kind already published to the Wall (comparison parts 1–3; Common Threads up to the published count); a zero count is hidden and the button is disabled. `Comparison` opens Library's `Which first?` dialog unchanged in wording and layout (`Book ↔ Movie`, `Read first if…` with the book cover, `Watch first if…` with the poster, `Adaptation takeaway`), showing only the parts already published to the Wall. `Threads` opens a scrollable centred popup listing the published Common Threads newest first. Each Common Thread is labelled `In common with <partner title>`, with the partner title in terracotta italics, using the partner's book title for book connections and its film title for movie connections, followed by a single parchment container holding the partner thumbnail on the left and, beside it, the connection category above the snippet text. The 44px portrait thumbnail starts on the movie poster, tapping flips it to the book cover, and long-pressing opens the same centred enlarge popup used by Library and Find, showing the visible face with `Book`/`Movie`, title, creator, year and source attribution. A circular add-to-Library control closes the container on the right and saves the partner work. Snippets do not repeat a timestamp; the card header's publish time is that of the newest snippet.
- Wall cards are compact: 12px horizontal and 8px top padding, 6px gaps, a 19px title, and a 40px action bar. They reuse Find's circular add-to-Library control, reduced to 32px with a 44px touch target, at the right of the card header, with the publish time on the left. Cards carry no per-card flip hint; the page helper covers tapping and long-pressing. It shows `+`, `✓` once saved, an update arrow when a saved edition lacks adaptation details (with the same confirmation as Find), and a clock while that update is pending.
- Supabase publishes at most one shared Wall snippet per UTC half-hour slot. The client treats a cached feed as fresh for one minute, refreshes when the Wall mounts after that, at each slot boundary, on foreground, and on pull-to-refresh. It retains the last successful feed and distinguishes stale/error data from an initial unavailable state.
- `Find an Adaptation` is a catalogue-only discovery page. Search by book title, author, or film title; all catalogue adaptations are eligible regardless of puzzle schedule. Future-scheduled adaptations expose their complete premise package alongside bibliographic and screen metadata. No external book search, barcode scanner, adaptation filter, or runtime content preparation is available.
- Find uses compact vertical rhythm so Surprise results stay high on the page: 8px between page sections, 4px inside the daily picks and Surprise sections, and no empty search-results slot when no search is active.
- Below the Find header, a muted helper reads `Tap a card to flip the artwork. Long-press to enlarge. Add it to library to explore.`
- Find search mirrors Library: the field is hidden by default and a header magnifier beside `Find an Adaptation` reveals it with autofocus. The field submits from the keyboard Search action once it has at least two characters. Its × control, or pressing the magnifier again, clears the query and results and hides the field.
- Development builds expose a circular Filter control in the Find header before the magnifier. It opens a modal with `Has book cover` and `In my library` filters; each offers Any, Yes, or No and composes with Search, Surprise, and daily picks. Daily filters only hide nonmatching cards from the shared selection; they never select replacement picks. `Results at a time` offers 25, 50, or 100 rows, starts a filtered browse at the selected batch size, and provides a Show more action for later batches. It is absent from preview and production builds.
- Adding a book from `Find an Adaptation` keeps the user on the catalogue page.
- Successful local saves from search and Surprise cards show a brief, accessible, secondary-colour `Added to Library` text directly below the card in a reserved message row. Daily picks show the same confirmation inline in their existing section header instead, so saving never expands the daily shelf. This feedback has no background, pill, or shadow and does not imply server sync has completed.
- Find cards omit recommendation hearts. Recommendations remain available after saving a book and opening it from the Library.
- The circular Surprise gift button floats at the lower right above the four-tab navigation capsule, with safe-area clearance and floating elevation. It uses a white surface, subtle border, and terracotta `#A84732` gift icon for visibility. Surprise measures 48×48.
- Surprise selects from the full playable catalogue, including future-scheduled adaptations. Every catalogue adaptation must have a story premise; a search miss says `This item isn't in Adaptle yet` without offering external lookup or generation.
- Surprise batches are sampled in one database call, returning only the three selected adaptations. Cover and saved-edition filters, previous-batch avoidance, and smaller eligible catalogues retain the same behavior.
- Surprise stays disabled and busy until its request settles. Failures retain the previous batch and show an error; empty responses clear the batch and show the unavailable message. Retrying clears the previous error immediately. Keep async orchestration and its `finally` cleanup outside the Find render function so it remains React Compiler eligible.
- Completed shared practices offer replay, sharing, and a platform-aware Continue in Adaptle action; native external links fall back to the store when needed.
- Development and preview builds share clickable public Supabase bridge links for their app variant. The bridge opens the matching `adaptle-dev://` or `adaptle-preview://` route without attempting production catalogue playback; production shares the normal `adaptle.app` web challenge.
- Shared practice links resolve against the full Find catalogue, so recipients can open playable future-scheduled adaptations without having saved the book first.
- Completed shared practice actions use a full-width primary Share button followed by equal-width secondary actions in one aligned action group.
- Find shows `Today's picks` below the search bar: six distinct works from the full Find catalogue, three cards across in one horizontal row. The former Getting started / Popular shelf and All time / This week controls are replaced, not supplemented. There are no popularity claims or reader-count annotations.
- The server publishes one shared selection and frozen catalogue payload on the first request of each Europe/Berlin day. It avoids the previous published set when enough other works exist, backfills only as needed, and shows fewer than six only for a smaller eligible catalogue. Picks and their order remain unchanged throughout the day, across restarts and saves; saved cards remain visible. The client reuses Adaptle's day-change/foreground checks and retains only the newest two daily snapshots in persisted cache.
- Keep the daily shelf no taller than the former populated shelf at matching viewport/text scale. Reuse artwork sizing and section gaps; six cards never become two rows. A single header accommodates `New picks every day`, save feedback, or refresh/retry status, without an extra subtitle, banner, or navigation row. Its 44px retry target uses space freed by removing the old per-card popularity labels. Do not clip text or shrink artwork to achieve the height limit.
- When today's picks cannot load, keep the last cached set with its actual date (`Picks · <month> <day>`, full date accessible) and an explicit refresh/unavailable/offline status with Retry. Never call an older set today's picks. Without cached data, show loading, a retryable error, or an honest empty state. A new successful day resets only this shelf's horizontal scroll.
- Active search results appear directly below the search bar, before daily picks. Surprise me results appear below daily picks in a three-column artwork grid. Each press replaces the row with three distinct eligible catalogue items, preferring items outside the previous batch; smaller eligible catalogues show all available distinct items without duplicates.
- Surprise results show no per-card footnote; the header helper covers adding to Library. The existing save confirmation appears directly below the card after adding.
- Each Find search shows at most one best-match card: prefer a case/accent/punctuation-normalized exact book title, then an exact film title, otherwise keep the first matching catalogue result. Dismissing it does not reveal additional matches; daily picks remain a list.
- Search results retain the Library list card's poster, title, and film line with two right-side controls. Daily picks and Surprise cards use Library-grid artwork, with a direct Premise book control followed by the circular Add to Library control below the image instead of a heart. The add control also indicates saved, update, and pending states.
- Compact Find and Library cards keep artwork attribution out of the card layout.
- Long-pressing Find, daily-pick, or Library artwork opens a centred popup (256px maximum width) with the currently visible movie poster or book cover at 192px wide. Library, Find and the Wall share this size. Tapping the enlarged image flips it between poster and cover, with a `Tap to see…` hint below it; the details and the card behind stay on the same face. Below the image it identifies `Book` or `Movie`, shows the respective title, and lists author plus publication year for books or director plus release year for movies. The popup shows `Source: TMDB` for movie artwork and `Publisher: <catalogue publisher>` for book artwork; the Publisher line is omitted when that metadata is unavailable. Closing it restores the unchanged card state.
- Find and daily-pick cards replace the More menu and recommendation heart with an always-active direct icon-only open-book Premise control followed by the library action. Premise opens its loading/unavailable dialog state in one tap when premise content is not already in the catalogue payload; Play and Which first? remain available only from Library list/grid cards.
- Enabled circular library actions, Library Play buttons, recommendation hearts, and card taps that open premise previews provide light selection haptics where supported.
- Tapping an available Puzzle, Practice, or Library-grid poster rotates it between the TMDB movie poster and its Google Books cover. The front shows `Tap to see book cover`; the back shows `Tap to see movie poster`. Library list summaries use the same rotation without the compact-view footnote. Hearts remain dedicated recommendation controls; long-press Library reordering is unchanged.
- A Library card's More menu contains `Premise`, `Play`, `Which first?`, and `Common Thread`, in that order. Premise opens only the small centred terracotta story-premise dialog. The explicit `Which first?` action opens the separate comparison dialog with a compact Book/Movie heading and work/film identity, followed by an open-book icon for `Read first if…` and a clapperboard icon for `Watch first if…`. Available book and movie artwork appears as small images beside the respective reason, followed by a sparkle icon for the concise verdict. The internal archetype badge and recommended-order row remain omitted.
- The Library Common Thread action opens a centred dialog showing one distinct catalogue partner at a time, released or scheduled. Repeated editions of a partner with the same title and author are shown once; a work is not paired with itself. It opens on the Library card's artwork face; tapping either image flips both without changing the partner or connection. The heading reads `Common Thread`, and multiple partners have a counter, swipe guidance and accessible previous/next controls. There is no separate Books/Movies label: the detail sentence identifies its scope, for example `Movies directed by Michael Mann` or `In both books: Victorian London`. Book covers use a typographic fallback. `Save to Library` saves the current partner and becomes a disabled `In your Library` state once saved. Loading, retry, and unavailable states are shown in place.
- Common Thread swipes give drag feedback without per-move React state updates. A deliberate horizontal drag or short flick changes one partner on release; small movements, vertical scrolling, cancellation and end-of-list swipes do not advance. Source artwork is reused across partner changes, and only the immediate neighboring partners' current-face artwork is prefetched into the memory-and-disk cache.
- Library owns its Common Thread dialog outside the virtualized shelf. Saving a partner must not close or remount the dialog, reset its partner, or flip its artwork when grid rows shift; saved state still updates immediately.
- Find-to-Library matching reuses ISBN and normalized title/author indexes per immutable shelf snapshot, preserving exact-ISBN priority and the first matching edition in shelf order. The default Library filter and candidates rejected by the cover filter do not perform membership lookups.
- Unchanged pending-update snapshots and merged score histories retain their references to avoid unnecessary context updates and score-storage writes. Score merges still sort and deduplicate the final result before deciding whether it is unchanged.
- Ordinary sync may reuse a validated full Library snapshot from an edition/adaptation update only while it covers the last attempted Library write and the local shelf revision is unchanged. Later Library attempts, including permanently rejected writes, invalidate it; score-only writes do not. Reused snapshots still pass through the canonical merge and current pending overlays, with the revision checked again after other refreshes settle. Ordinary saves retain their canonical metadata refresh, including writes queued during authentication; launch, foreground, explicit refresh, failure recovery, and cancellation retain fresh reads.
- Reuse lazily created, fixed-zone date formatters: Europe/Berlin for puzzle-day calculations and UTC for dated cached-pick labels. Caching must not freeze the date or change midnight and daylight-saving behavior.
- Internal archetype names such as `REMIX` and `FAITHFUL_CONDENSED` are never shown to users. The database may retain those enums for classification and generation, while the UI shows only the human-readable badge label.
- Adaptation comparison copy is generated offline from a book description and TMDB synopsis, then reviewed before use. Raw source prose remains offline-only; clients can read approved comparison rows for every catalogue adaptation regardless of puzzle schedule, while future puzzle hints and answers remain protected.
- Daily-pick cards use the same artwork-grid presentation as Surprise results: Premise followed by a circular library action, no heart, Play icon, or Add to library pill, and the same saved/update states, haptics, and premise previews.
- A saved match without adaptation details offers `Update saved book` when a result has an adaptation. Confirmation is required on every platform. Same-ISBN updates independently verify shared catalog facts; different-ISBN updates replace the edition only after sync and retain its recommendation. Pending updates can be retried or cancelled; changing the affected saved book is paused while an update is pending.
- Same-ISBN verification requires a Wikidata book-to-film relationship for the selected adaptation; a discovery result based only on title matching may therefore remain unverified. Cancellation of a queued update requires connectivity to prevent an in-flight request from applying afterward.
- Book-cover URLs are provider-neutral. ISBNdb `image_original` files are downloaded by the offline backend, optimized, and served from public Supabase Storage; Google Books is the secondary source. Open Library is the third source: covers are fetched by cover ID, cached in Supabase Storage like ISBNdb originals, and attributed only to the publisher of the Open Library edition that lists that cover ID. Hardcover is the fourth source: matching edition images are visually audited, optimized, cached, and attributed to their edition's publisher. Every provider's publisher attribution must come from the same edition record as its image. Missing or failed covers fall back to the existing typographic or unavailable treatment; clients never receive ISBNdb signed URLs or request source-provider artwork dynamically.
- Search and Surprise me result cards can be swiped left to dismiss without changing the saved Library.
- Existing saved unadapted books and recommendations remain intact, but are not discoverable through Find. Catalogue expansion and premise/puzzle generation belong to the offline seeding workflow.

### Primary button

- Full-width or section-width deep-forest pill with white 14px bold text and 16px vertical padding.
- Keep labels as implemented by the screen; do not rewrite behaviorally significant copy.
- Practice Share uses terracotta `#A84732` to distinguish it from mint premise feedback and forest close actions.
- Daily score and Practice result actions offer Share and Close without Like or Dislike buttons.
- Unanswered Practice uses the same subtle Close icon-and-label action as the Daily complete scorecard instead of a Cancel practice pill.

### Puzzle question

- Header: app icon, `Round <n> of 5` or `Common Thread`, and compact streak pill.
- The Puzzle does not show a progress bar during active play or the completed Daily complete state.
- Keep the round header as the visible round count and expose the actual `getRoundPotential()` value through its accessibility label.
- Daily Puzzle and Practice questions use an informational Library-style card with a poster thumbnail and prominent book title. A small open-book icon marks the muted author/publication-year line, while a clapper icon marks one compact Film line. The Film line omits a duplicated title when the book and film names match. The director appears as muted supporting copy, followed by up to three tightly grouped 48px cast-avatar buttons in 48px touch targets. The avatars remain on one line. Cast members playing characters named in the book premise appear first, and remaining slots are filled in TMDB billing order. Each avatar opens a small, accessible popup with the actor and character names and a 72px portrait. It has no Play or recommendation controls.
- Question cards keep the poster beside the details but use a 120px poster and 8px card padding. Artwork attribution sits directly below the image (`Artwork: TMDB` or `Cover: <publisher>`), followed by the tap-to-rotate hint; Compact Library list cards remain unchanged. Allow long titles and enlarged text to wrap.
- Hint cards and answer cards use parchment `#F4EEE6`, 14px corners, and 16px padding.
- The `Need a clue?` section is a collapsed-by-default, accessible expandable control and resets closed for each round.
- Answer badges are 30px terracotta circles.
- After answering, keep the work card and question visible, and replace clues and choices with inline result details and manual continuation actions. Common Thread likewise retains its work pair and question.
- Common Thread shows each work's actual book cover with a very small `Cover: <publisher>` line below it. Typographic covers are fallbacks only when a real book cover is unavailable.

### Puzzle reveal

- Correct result banner uses `#2F7D5D`; incorrect uses `#A84732`.
- Reuse the question card's poster, director, and cast without repeating them. Character details remain available by tapping the cast avatars. Show the correct premise and story premise, TMDB attribution, a status-free library save action, and next-round label inline.
- Practice results similarly retain the question card and offer Share and Close; the final daily score remains a separate completion view.
- Never replace these with invented dates, ranks, solve times, accuracy scores, or editorial metadata.

### Library

- Header uses the app icon and `Library`, with a magnifying-glass action that reveals the shelf search field on demand.
- Keep shelves virtualized and mount enlarged artwork only while its preview is open. While another tab is active, defer Library content updates until returning to Library so saves in Find do not rebuild the hidden shelf. Unchanged visible shelf items reuse their rendered cards.
- Grid rows use stable positional containers with ISBN-keyed cards so inserting a book does not remount every row's artwork. Cards moving across row boundaries can still remount; posters and book covers use Expo Image's memory-and-disk cache to reuse loaded artwork.
- Library sync reuses unchanged book objects and skips unchanged shelf commits. Offline persistence writes only changed book records and a compact shelf-order index, synchronously before confirming the local change. Legacy whole-shelf storage migrates automatically; records are staged in alternate slots before publishing the new index so interrupted writes retain the previous readable shelf.
- Library initially offers the first 12 books in the existing newest-first shelf order. A footer reveals another 12 with `Show 12 more` (or the remaining count for a smaller final batch), disappearing when all matches are shown. Search and filters run against the entire local Library before applying this limit, and filter counts always describe the full shelf. Changing or clearing search or changing the selected filter resets the limit to 12; switching tabs or grid/list views preserves expansion while the screen remains mounted. This is display-only pagination: offline storage and sync still cover the entire Library.
- A view toggle before the magnifier switches between the default three-column poster grid and the list. Each grid tile pairs the poster (or existing fallback), an `Artwork: TMDB` / `Cover: <publisher>` attribution, its tap-to-rotate footnote, and a cream action band directly below it; the poster's top corners stay rounded while its bottom corners are square so it joins the captions and band cleanly. The recommendation Heart sits on the left and the vertical More control sits on the right, each retaining a 44px hit area. More opens the same Premise, Play, Which first?, and Common Thread action Modal used in list view. Poster taps rotate between movie and book artwork; the premise remains available only through the explicit Premise action. Filters and search apply to both views. Long-pressing opens the enlarged artwork preview in both views.
- Filters are four compact 36px pill buttons with expanded touch areas: All, Unrated, Book, and Movie. The selected pill has a white background, forest border, and forest text; unselected pills retain their category colors. Counts reflect the whole library, and Both recommendations count under Book and Movie.
- A small muted helper directly below the four filter pills says `Tap a card to flip the artwork. Long-press to enlarge.` It remains visible in list and grid views.
- Search is hidden by default and appears as a muted parchment 14px-radius field when the header magnifier is pressed. It matches book titles, movie titles, and authors case-insensitively in both grid and list views.
- Add Book belongs to the `Find` tab's catalog page, not the Library header or empty state.
- Compact Library list cards show a TMDB poster thumbnail or accessible placeholder, prominent book title, smaller `Film:` line, recommendation heart, and a vertical three-dot action button. Keep the two collapsed controls close to the right edge with at least 44px touch targets. The three-dot button opens one anchored white action Modal with Premise, Play, Which first?, and Common Thread rows; rendering it above the FlatList prevents neighboring cards or the tab bar from covering it. A repeat tap, backdrop tap, or action closes it.
- Library grid cards expose Which first? through the More action alongside the recommendation heart controls.
- Recommendation hearts use forest for Book, terracotta for Movie, amber for Both, and an unfilled outline for Unrated. The heart has a minimum 44px touch target and an accessible label identifying the recommendation. The dialog saves Book, Movie, Both, or Clear immediately; Movie and Both are disabled without a known adaptation.
- Cards remain separated by a compact 8px list gap. List-card long press opens the enlarged artwork preview instead of reordering. List cards can also be swiped left to request removal; the terracotta Remove action reveals during the gesture and the existing confirmation must be accepted before the card is removed. Grid cards do not use the swipe gesture.
- Removal remains available with confirmation in the recommendation dialog. The Practice icon is disabled when the adaptation is not playable.
- Books are saved without reading statuses. Players can recommend the book, movie, or both from the Library.
- Find results and daily-pick cards reuse the Library card; Puzzle and Practice questions use a larger work presentation without controls.
- Leave a small gap between the Library header and its four shelf filter pills.
- Profile presents anonymous users as Guest with a persisted, book-inspired alias, accumulated points, completed puzzles, current streak, and selectable Supabase user ID.
- Profile aliases can be customized locally, with a generated book-inspired suggestion and validation for 3–24 safe characters.
- Contact, Privacy Policy, and Impressum live on the Profile tab instead of the Library footer.
- Profile legal links are ordered `Contact`, `Privacy Policy`, `Attributions`, then `Impressum`. The shared mobile/web Attributions page uses official TMDB branding, ISBNdb, Open Library, and Hardcover disclosures, and the official Powered by Google badge with accessible external links and the existing standalone back pattern.

## Typographic cover themes

Generated covers are 2:3 and use SVG motifs. Preserve the repository palettes:

- `scifi_teal`: `#082F34` → `#117579`, cream `#FFF6DE`, muted teal `#B8DDD5`, amber `#F2A65A`
- `thriller_navy`: `#071628` → `#183B56`, cream `#FFF8E7`, muted blue `#AEBFD0`, gold `#D7AA55`
- `fantasy_plum`: `#32133E` → `#74446D`, cream `#FFF8F1`, muted plum `#DFC7DF`, neutral accent `#D9D6C3`
- `literary_terracotta`: `#A84732` → `#D9825B`, cream `#FFF5E1`, muted peach `#F2D8C4`
- `romance_rose`: `#A95867` → `#D99A89`, cream `#FFF8EE`, muted blush `#F8DCD2`
- `nonfiction_forest`: `#173E32` → `#47765B`, cream `#FFF9E8`, muted green `#C9DCCB`

## Fidelity and accessibility rules

- Preserve exact UI copy and data from the relevant source component or fixture.
- Preserve accessibility labels, roles, expanded/selected/disabled states, and minimum touch targets.
- For visuals, use repository assets or documented external asset paths; do not silently substitute placeholders.
