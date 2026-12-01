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
  background-light: "#FFFFFF"
  background-dark: "#000000"
  surface: "#F8F4EE"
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
- White or black platform backgrounds carry the screen; warm parchment surfaces define content groups.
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

- Standard mobile page padding is 24px for general play/library content and 16px inside nested cards.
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
- Keep Play's streak control and Library's search control horizontally aligned with the title.
- Keep header additions aligned to the existing component rather than introducing a top navigation bar.

### Welcome mark

- Use the themeable open-book arch SVG at 88×88 on the Welcome card.
- Default mark color is `#143326`; keep the existing `Adaptle` accessibility label.
- The Welcome mark remains transparent and is not used for page headers, score sharing, or platform launcher icons.
- Place a forest ADAPTLE wordmark directly below the Welcome mark before the welcome eyebrow.
- Keep the Welcome statement followed directly by the primary puzzle button; do not add a separate play/book icon between them.
- Expo launcher, Android adaptive, and web favicon assets use the same rounded tile geometry and `#143326`/`#F5F2EB` palette. Splash artwork is managed separately.

### Bottom navigation

- Exactly four tabs: `Play`, `Library`, `Find`, and `Profile`.
- Tabs sit inside one elevated white floating capsule with a subtle warm-gray border and 8px inner padding.
- Each tab is a 56px-minimum pill with the icon above its 12px label and a 2px gap.
- Selected tab: soft mint `#E6F1ED` with forest `#163C32` icon/text and no elevation.
- Unselected tab: transparent within the white capsule with `#163C32` icon/text.
- Capsule shadow uses forest `#173E32`, 0.16 opacity, 4px vertical offset, 12px radius, and Android elevation 8.
- `Find a Book` is a dedicated catalog page that reuses the Add Book search, filters, surprise, scan, and result layout.
- The Find search field does not autofocus; the software keyboard opens only after the user taps it.
- Adding a book from `Find a Book` keeps the user on the catalog page.
- The Find catalog includes an `Adaptations only` switch. When enabled, the server first checks
  playable `catalog_items`, then searches external book sources and resolves confirmed
  adaptations before returning results.
- The Scan barcode action is a circular icon-only button aligned with the Find a Book header. The
  Surprise action is a circular terracotta gift-icon button aligned beside the search field.
- Completed shared practices offer replay, sharing, and a platform-aware Continue in Adaptle action; native external links fall back to the store when needed.
- Completed shared practice actions use a full-width primary Share button followed by equal-width secondary actions in one aligned action group.
- Find shows Popular on Adaptle as a horizontal Library-style compact-card row with All time and This week views. Cold-start cards are labeled recommended and show no fabricated reader count.
- Search and Surprise me results appear above the popular row, within the vertically scrollable Find page.
- Search, Scan, Surprise, and Popular results use the Library card's poster thumbnail, title, film line, Play icon, and recommendation heart, with an Add to library state. Recommendations are enabled only after saving.
- Find results and Popular cards share the same Add to library button and saved/update states.
- A saved match without adaptation details offers `Update saved book` when a result has an adaptation. Confirmation is required on every platform. Same-ISBN updates independently verify shared catalog facts; different-ISBN updates replace the edition only after sync and retain its recommendation. Pending updates can be retried or cancelled; changing the affected saved book is paused while an update is pending.
- Same-ISBN verification requires a Wikidata book-to-film relationship for the selected adaptation; a discovery result based only on title matching may therefore remain unverified. Cancellation of a queued update requires connectivity to prevent an in-flight request from applying afterward.
- Source-book artwork uses the existing typographic covers; do not request or display external publisher cover images.
- Search, barcode, and Surprise me result cards can be swiped left to dismiss without changing the saved Library.
- Search results with confirmed adaptation metadata but incomplete puzzle content offer `Prepare
  Puzzle` only when the work is not already in Adaptle's catalog. Catalog results offer `Add to
  library` without a puzzle action, so users save known works before playing from their Library.
  Preparation runs in the background, reports progress without blocking navigation, and becomes
  `Puzzle` only after all required hints, choices, and keywords pass validation.

### Primary button

- Full-width or section-width deep-forest pill with white 14px bold text and 16px vertical padding.
- Keep labels as implemented by the screen; do not rewrite behaviorally significant copy.
- Practice Share uses terracotta `#A84732` to distinguish it from mint premise feedback and forest close actions.
- Daily score and Practice result actions offer Share and Close without Like or Dislike buttons.

### Puzzle question

- Header: app icon, `Round <n> of 5` or `Common Thread`, and compact streak pill.
- The Puzzle does not show a progress bar during active play or the completed Daily complete state.
- Keep the round header as the visible round count and expose the actual `getRoundPotential()` value through its accessibility label.
- Daily Puzzle and Practice questions use an informational Library-style card with a poster thumbnail, book title, film title, author, publication year, director, and release year when available. It has no Play or recommendation controls.
- Hint cards and answer cards use parchment `#F4EEE6`, 14px corners, and 16px padding.
- The `Need a clue?` section is a collapsed-by-default, accessible expandable control and resets closed for each round.
- Answer badges are 30px terracotta circles.

### Puzzle reveal

- Correct result banner uses `#2F7D5D`; incorrect uses `#A84732`.
- Keep adaptation poster 112px wide at 2:3 ratio inside the reveal card.
- Show the repository-provided director, cast, characters, correct premise, story premise, TMDB attribution, a status-free library save action, and next-round label.
- Never replace these with invented dates, ranks, solve times, accuracy scores, or editorial metadata.

### Library

- Header uses the app icon and `Library`, with a magnifying-glass action that reveals the shelf search field on demand.
- Filters are four 48px pill buttons: All, Unrated, Book, and Movie. Counts reflect the whole library, and Both recommendations count under Book and Movie.
- Search is hidden by default and appears as a muted parchment 14px-radius field when the header magnifier is pressed.
- Add Book belongs to the `Find` tab's catalog page, not the Library header or empty state.
- Compact Library cards show a TMDB poster thumbnail or accessible placeholder, prominent book title, smaller `Film:` line, direct Practice icon, and recommendation heart. Align the film icon with the first line even when the title wraps. Keep the two controls close to the right edge to leave room for titles, with at least 44px touch targets.
- Recommendation hearts use forest for Book, terracotta for Movie, amber for Both, and an unfilled outline for Unrated. The heart has a minimum 44px touch target and an accessible label identifying the recommendation. The dialog saves Book, Movie, Both, or Clear immediately; Movie and Both are disabled without a known adaptation.
- Cards remain separated by a compact 8px list gap and can be long-pressed and dragged vertically to change shelf order. Dragging near the list edge scrolls the shelf, and the new local order is saved on drop.
- Removal remains available with confirmation in the recommendation dialog. The Practice icon is disabled when the adaptation is not playable.
- Books are saved without reading statuses. Players can recommend the book, movie, or both from the Library.
- Find results and Popular cards reuse the Library card; Puzzle and Practice questions reuse its compact work presentation without controls.
- Leave a small gap between the Library header and its four shelf filter pills.
- Profile presents anonymous users as Guest with a persisted, book-inspired alias, accumulated points, completed puzzles, current streak, and selectable Supabase user ID.
- Profile aliases can be customized locally, with a generated book-inspired suggestion and validation for 3–24 safe characters.
- Contact, Privacy Policy, and Impressum live on the Profile tab instead of the Library footer.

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
