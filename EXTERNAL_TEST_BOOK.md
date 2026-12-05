# Adaptle External Test Book

## 1. Purpose

This test book is for external testers validating Adaptle before release. It covers the current
Android application, its standalone practice web links, offline behavior, privacy/legal surfaces,
and the data synchronization expected by the production service.

Do not test passwords or payments: this version uses anonymous sessions and has no purchase flow.

## 2. Build and test window

Record these details before starting:

- Tester name or initials:
- Test date:
- Build link/version:
- Device model:
- Android version:
- Network/carrier:
- Country/time zone:
- Screen size/DPI:
- Accessibility settings used, if any:

Use the named Android build supplied by the release coordinator:

- **Adaptle Dev** — internal development-client build using staging.
- **Adaptle Preview** — internal preview APK using staging.
- **Adaptle** — Google Play closed-test build using production.

All three are expected to coexist on one Android device. Confirm the launcher name before testing.
For shared-practice web checks, use a private browsing window where possible.

## 3. Test objectives

The test cycle should prove that:

- A new tester can install and use Adaptle without creating an account.
- The daily six-part flow can be completed and scored exactly once per day.
- Puzzle points, completed-puzzle count, and practice points are cumulative.
- The day streak follows Europe/Berlin calendar days and resets only after a missed day.
- Library data and scores survive restart, network loss, and later synchronization.
- Catalogue discovery, Library filters, and practice all behave clearly.
- Shared daily and practice content does not expose correct answers before play.
- Profile, contact, privacy, and Impressum surfaces are reachable and accurate.
- Buttons, cards, labels, navigation, and accessibility states remain usable at phone widths.
- No app crash, frozen screen, duplicate write, missing persisted result, or sensitive-data leak occurs.

## 4. Recommended device coverage

Use at least three physical Android devices where possible:

1. One smaller phone, approximately 5–6 inches.
2. One larger phone or tablet-sized device.
3. One device on an older supported Android release.

Also include:

- One stable Wi-Fi network.
- One mobile-data connection.
- One slow or intermittent connection.
- At least one device with TalkBack, large fonts, or reduced motion if available.

## 5. Severity and result values

Use one result for each case:

- **Pass** — behavior matches the expected result.
- **Pass with note** — core behavior works but usability or copy could improve.
- **Fail** — behavior differs from the expected result.
- **Blocked** — a service, permission, device, or build issue prevents testing.
- **Not applicable** — the device/build cannot exercise this case.

Severity:

- **S1 Critical:** crash, data loss, security/privacy exposure, corrupted score, or permanent blocker.
- **S2 Major:** primary flow cannot complete or a common feature is unusable.
- **S3 Minor:** incorrect state, layout problem, unclear copy, or limited workaround.
- **S4 Cosmetic:** low-impact visual inconsistency.

## 6. Test data

Use these where available:

- A published, playable book in the Adaptle catalogue, including its author and film title.
- A search term that is not in the published, playable catalogue.
- If supplied by the coordinator, a legacy saved unadapted book and a saved future-scheduled book.
- At least one long book title.
- At least one non-Latin title or author, if available.

Do not use real confidential information in the contact form or notes.

## 7. Installation and first launch

| ID      | Test            | Steps                                          | Expected result                                                                                           |
| ------- | --------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| INST-01 | Install preview | Open the EAS preview link and install the APK. | Installation completes from the provided build without package/signature errors.                          |
| INST-02 | Launch          | Open the app from the launcher.                | Splash appears once, followed by the Welcome screen; no blank/frozen screen.                              |
| INST-03 | Anonymous start | Continue without entering account details.     | No name, email, password, or public profile is requested.                                                 |
| INST-04 | Four tabs       | Inspect the bottom navigation.                 | Exactly Play, Library, Find, and Profile are visible.                                                     |
| INST-05 | Orientation     | Rotate the device if rotation is available.    | Content remains usable; app returns cleanly to portrait. Report severe clipping or inaccessible controls. |
| INST-06 | Return launch   | Kill and reopen the app.                       | Landing/progress state is stable and existing local data survives.                                        |
| INST-07 | Coexisting installs | Install Dev, Preview, and closed-test Adaptle on the same Android device. | All three launcher entries remain installed and keep separate local data and anonymous sessions. |
| INST-08 | Install isolation | Reinstall or update Preview while Dev and closed-test Adaptle remain installed. | Dev and the Play build are not replaced; Preview alone updates. |
| INST-09 | Variant link routing | Open a shared link and Continue in Adaptle from each internal variant. | The link opens the intended build scheme, not a different installed variant. |

## 7A. Book and movie adaptation comparisons

| ID       | Test                  | Steps                                                                 | Expected result                                                                                                      |
| -------- | --------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| COMP-01  | Approved comparison   | Open a Library or Find card known to have an approved comparison.    | A Book/Movie dialog shows one archetype badge, recommended order, read-first reason, watch-first reason, and verdict. |
| COMP-02  | Story-specific copy   | Read every comparison field for the test adaptation.                  | Copy describes actual story differences and avoids generic “books have depth/movies have visuals” statements.         |
| COMP-03  | Spoiler safety        | Read the comparison before finishing either version.                  | No deaths, twists, endings, secret identities, or other major outcomes are disclosed.                                |
| COMP-04  | Premise fallback      | Open an adapted card without an approved comparison.                  | The existing story premise remains available; the dialog never displays an empty or invented comparison.              |
| COMP-05  | Offline comparison    | Save a book with a comparison, disconnect, reopen, and tap its card.  | The previously approved comparison remains available from local Library data.                                       |
| COMP-06  | Recommendation split  | Open a comparison and then use the separate heart control.             | Opening the comparison does not change the recommendation or remove/save the book.                                   |
| COMP-07  | Accessibility         | Use TalkBack and enlarged text in the dialog.                         | Heading, labels, order, reasons, verdict, premise expansion, retry, and Close remain readable and actionable.         |
| COMP-08  | Long copy             | Open comparisons with long titles, reasons, and verdicts.              | Dialog scrolls within its viewport without clipping the Close control or overlapping the tab bar.                    |

## 8. Play — Welcome and daily puzzle

| ID      | Test                   | Steps                                                       | Expected result                                                                                                               |
| ------- | ---------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| PLAY-01 | Welcome copy           | Open Play on the first visit.                               | Welcome mark, ADAPTLE wordmark, statement, and primary action appear with the documented copy.                                |
| PLAY-02 | Instructions           | Expand/collapse “How to play.”                              | State expands and collapses; no layout jump traps or duplicate text.                                                          |
| PLAY-03 | Start daily puzzle     | Press the primary puzzle action.                            | Round 1 of 5 opens.                                                                                                           |
| PLAY-04 | Round header           | Inspect the active round header.                            | Header identifies the current round and exposes available potential accessibly.                                               |
| PLAY-05 | Work card              | Inspect the active Puzzle and Practice question cards.       | Each shows a poster or fallback, book and film titles, and available author, director, cast, and years, without Play or recommendation controls. |
| PLAY-06 | Premise concealed      | Inspect the active question before answering.               | The correct full premise is not exposed as an answer outside the selectable choices.                                          |
| PLAY-07 | Three choices          | Inspect A/B/C choices.                                      | Exactly three plausible choices are present and selectable.                                                                   |
| PLAY-08 | Clue collapsed         | Open a new round.                                           | “Need a clue?” starts collapsed for every round.                                                                              |
| PLAY-09 | Clue expansion         | Expand “Need a clue?”                                       | Expandable state updates accessibly and the current potential decreases as clues are unlocked.                                |
| PLAY-10 | Hint sequence          | Unlock setting, character, and final keyword clues.         | Hints appear in order and the round remains playable.                                                                         |
| PLAY-11 | Correct answer         | Select the correct answer without hints.                    | Result shows correct state and awards 3 points.                                                                               |
| PLAY-12 | Correct after one hint | Answer correctly after one hint.                            | Awards 2 points.                                                                                                              |
| PLAY-13 | Wrong answer           | Select a wrong answer.                                      | Awards 0 points and shows the correct reveal data.                                                                            |
| PLAY-14 | Reveal content         | Inspect a reveal.                                           | The work card remains visible; available characters, correct premise, story premise, attribution, and shelf controls appear inline without invented metadata. |
| PLAY-15 | Save book              | Save a revealed book to the library.                        | The book is saved once, without a reading status, and can be recommended in Library.                                         |
| PLAY-16 | Continue rounds        | Complete all five main rounds.                              | Progress reaches Common Thread after Round 5.                                                                                 |
| PLAY-17 | Common Thread          | Inspect and answer the bonus.                               | Two works appear with exactly three connection choices.                                                                       |
| PLAY-18 | Bonus scoring          | Answer bonus correctly and incorrectly.                     | Correct awards 3 points; incorrect awards 0.                                                                                  |
| PLAY-19 | Completion total       | Complete all six parts.                                     | Total is in the 0–18 range and matches the round breakdown.                                                                   |
| PLAY-20 | Score persistence      | Reopen or restart the app.                                  | Today is shown as completed and the same saved score remains.                                                                 |
| PLAY-21 | Cumulative history     | Complete puzzles on different dates if testing across days. | Total points and completed-puzzle count accumulate; they do not reset daily.                                                  |
| PLAY-22 | Streak                 | Complete on consecutive days, then skip a day.              | Streak increases on consecutive Europe/Berlin days and resets after a missed day.                                             |
| PLAY-23 | Daily boundary         | Test near midnight Europe/Berlin.                           | A new puzzle becomes available at that date boundary, not at local-device midnight elsewhere.                                 |
| PLAY-24 | Single completion      | Try to replay from normal production UI.                    | No production replay control is present; today’s saved result remains protected.                                              |

## 9. Daily scorecard and completion actions

| ID       | Test                 | Steps                                                     | Expected result                                                                                      |
| -------- | -------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| SCORE-01 | Score artwork        | Inspect the completion card.                              | Score, streak, emoji breakdown, date, and saved count when applicable render clearly and match actual results. |
| SCORE-02 | Completion actions   | Inspect the scorecard actions.                            | Share and Close are available; Like and Dislike are absent.                                         |
| SCORE-04 | Haptics              | Tap Share and Close on a supported phone.                 | Each press gives a short haptic selection response without delaying navigation.                      |
| SCORE-06 | Share score          | Tap Share.                                                | Generated score image opens the device share sheet or a clear supported fallback.                    |
| SCORE-07 | Shared content       | Inspect the shared text/image.                            | It contains the actual score and generic challenge text, not hidden solution details.                |
| SCORE-08 | Close                | Tap Close.                                                | User is taken to Library without a crash or modal trap.                                              |
| SCORE-09 | Helper copy          | Inspect the area below actions.                           | No redundant “Shares the generated…” helper sentence appears; errors appear only when sharing fails. |
| SCORE-10 | Share failure        | Cancel/fail a share flow.                                 | App remains usable and any error is explicit.                                                        |

## 10. Find an Adaptation

| ID      | Test                       | Steps                                            | Expected result                                                                               |
| ------- | -------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| FIND-01 | Header                     | Open Find.                                       | “Find an Adaptation” and the circular Surprise control are visible.                           |
| FIND-02 | Search input               | Tap the search field.                            | Keyboard opens only after tap; field does not autofocus on entry.                             |
| FIND-03 | Search submission          | Enter a title; submit using Search and the keyboard. | Both submit the trimmed query; the Search control is beside the field.                      |
| FIND-04 | Short query                | Enter fewer than two characters.                 | Search is disabled and no search request is made.                                             |
| FIND-05 | Exact title                | Search for a common adapted title.               | Relevant result appears in a compact Library-style card with poster, title, and film.           |
| FIND-07 | No result                  | Search for a term not in the playable catalogue. | “This item isn't in Adaptle yet” appears; no external lookup or preparation is offered.        |
| FIND-11 | Surprise                   | Press the gift icon.                             | A transient result appears above Popular on Adaptle.                                          |
| FIND-12 | Surprise instruction       | Inspect the surprise card.                       | Single-line instruction reads `Surprise pick, press [gift icon] to refresh` without clipping. |
| FIND-13 | Refresh surprise           | Press Surprise again.                            | The current surprise result is refreshed; dismissed state does not block a new result.        |
| FIND-14 | Swipe dismiss              | Swipe a transient result left.                   | Result dismisses but the saved Library does not change.                                       |
| FIND-19 | Popular                    | Inspect Popular on Adaptle.                      | Recommended/popular label and All time/This week selector work.                               |
| FIND-20 | Cold-start recommendations | Open on a user with no history.                  | Curated cards do not display fabricated reader counts.                                        |
| FIND-22 | Missing poster             | Inspect an adapted book with unavailable poster. | Poster placeholder shows `Screen poster unavailable`.                                          |
| FIND-23 | Add book                   | Add an unsaved Search, Surprise, or Popular result. | The circular add control saves it locally; confirmation appears and the user remains on Find. |
| FIND-24 | Duplicate book             | Find a saved work that is not eligible for update. | The Added control is disabled; no duplicate shelf row is created.                           |
| FIND-25 | Alternative edition        | Find an adapted edition of a saved unadapted work via Search, Surprise, or Popular. Cancel, then confirm Update. | Cancellation changes nothing. After sync the new edition replaces the old and keeps its recommendation. |
| FIND-26 | Recommend saved result     | Tap an unsaved result's heart, then save it and tap again. | Before saving, a prompt says to add it first; afterward the recommendation dialog opens. |
| FIND-27 | Same ISBN verification     | Find an adapted result matching a saved unadapted ISBN and confirm Update. | Server-verified facts appear after sync; an unverified result remains pending with an error and retry/cancel controls. |
| FIND-28 | Author and film search     | Search using a known author and film title.     | Published playable matches can be found by either term.                                       |
| FIND-29 | Best match                 | Search an exact book or film title.              | At most one search result appears; normalized exact book titles are preferred over exact film titles. |
| FIND-30 | Catalogue boundary         | Inspect Find and search for an unavailable title. | No scanner, adaptation filter, or runtime puzzle preparation is offered.                     |

Cases FIND-06, FIND-08–10, FIND-15–18, and FIND-21 are retired: ISBN scanning, broad external search, and the adaptation switch are no longer part of Find. Keep historical results under their original IDs.

## 11. Puzzle content quality

Runtime preparation cases PREP-01–10 are retired; puzzle content is prepared offline. Retain their IDs for historical reports.

| ID      | Test           | Steps                                     | Expected result |
| ------- | -------------- | ----------------------------------------- | --------------- |
| PREP-11 | Decoy quality  | Read daily and practice premise choices.  | Choices are distinct, similarly specific, comparable in length, and not obvious unrelated alternatives. |
| PREP-12 | Spoiler safety | Read hints, choices, and reveal.          | No major twist or ending is exposed; creators and characters appear only where intended in work details or the reveal. |

## 12. Library

| ID     | Test                     | Steps                                          | Expected result                                                                   |
| ------ | ------------------------ | ---------------------------------------------- | --------------------------------------------------------------------------------- |
| LIB-01 | Empty state              | Use a new anonymous profile.                   | Clear empty-shelf guidance appears.                                               |
| LIB-02 | Header search            | Press the magnifier.                           | Search field appears on demand; closing clears it.                                |
| LIB-03 | Filter counts            | Add unrated, Book, Movie, and Both books.       | All/Unrated/Book/Movie counts match; Both counts for Book and Movie.               |
| LIB-04 | Filter selection         | Select each filter.                            | Correct subset appears and selected state is clear.                               |
| LIB-05 | Shelf search             | Search within Library.                         | Matching title/author remains; clear search restores list.                        |
| LIB-06 | Compact card             | Inspect a saved list card.                     | Poster, book title, film title, recommendation heart, and vertical More control appear; Play and Where to start? are initially hidden. |
| LIB-07 | Recommendation dialog    | Press a recommendation heart.                  | Book, Movie, Both, clear, close, and removal actions are available.               |
| LIB-08 | Recommendation           | Choose or clear a recommendation.              | Choice persists after restart and remote sync without a reading status.           |
| LIB-09 | Long-press reorder       | Long-press a card and drag.                    | Card moves, auto-scroll works near list edges, order persists.                    |
| LIB-10 | Cancel drag              | Begin drag and release/cancel without a move.  | Scrolling is restored and no unexpected reorder occurs.                           |
| LIB-11 | Unadapted book           | Open the recommendation dialog for an unadapted book. | Movie and Both are disabled; Book remains available.                       |
| LIB-12 | Remove                   | Remove a book and confirm.                     | Personal shelf row disappears; confirmation protects against accidental deletion. |
| LIB-13 | Re-add                   | Re-add a removed book.                         | Book returns once without duplicate rows.                                         |
| LIB-14 | Action popover           | Tap a list card's vertical More control.       | An anchored popover shows Play and Where to start?; tapping More again closes it. |
| LIB-14A | Practice action         | Open More and press Play on a playable book.   | The popover closes and Practice launches.                                         |
| LIB-15 | Incomplete adaptation    | Open More for a book without full puzzle data. | Play is disabled until content is fully playable.                                 |
| LIB-16 | Long title               | Test the longest available title.              | Layout remains readable without obscuring controls.                               |
| LIB-17 | List and grid            | Toggle list/grid with filters and search applied. | Both show the same filtered books; list supports reordering. Grid shows translucent circular More at each poster's top-right and Heart at bottom-right. |
| LIB-18 | Comparison action        | Open More and press Where to start?.           | The popover closes and the Book/Movie comparison opens without changing the recommendation. |
| LIB-19 | Single open menu         | Open More for one card, then another card.     | Only one action popover remains open; opening or tapping another card closes the first. |
| LIB-20 | Premise fallback         | Tap a card with a story premise but no comparison. | The existing premise preview opens from the card; Where to start? is unavailable without a comparison. |

## 13. Library practice

| ID      | Test              | Steps                                               | Expected result                                                                             |
| ------- | ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| PRAC-01 | Open              | Press Practice from a saved playable book.          | Practice screen opens with three premise choices.                                           |
| PRAC-02 | Premise hidden    | Inspect before answering.                           | Correct full premise is not exposed outside the choices.                                    |
| PRAC-03 | Hint flow         | Unlock every clue.                                  | Setting, character, and keyword hints appear in order.                                      |
| PRAC-04 | Correct score     | Answer correctly at each potential level.           | 1–3 practice points are awarded according to hints used.                                    |
| PRAC-05 | Wrong score       | Answer incorrectly.                                 | 0 practice points and correct reveal appear.                                                |
| PRAC-06 | Completion reveal | Inspect result.                                     | Poster, cast, characters, correct premise, and story premise are consistent.                |
| PRAC-07 | Completion actions | Inspect the Practice result actions.               | Share and Close are available; Like and Dislike are absent.                                 |
| PRAC-09 | Haptics           | Tap Share and Close.                                | Supported devices produce a short selection haptic.                                         |
| PRAC-10 | Practice points   | Return to Profile.                                  | Practice total points increases and puzzle total remains unchanged.                         |
| PRAC-11 | Repeat practice   | Replay the same adaptation.                         | A new attempt can be scored; results do not overwrite older practice attempts.              |
| PRAC-12 | Close/cancel      | Cancel before answering and close after completion. | State returns safely to the originating Library screen.                                     |
| PRAC-13 | Saved future item | If the coordinator supplies a saved future-scheduled playable item, open Practice. | Practice opens; the item is not discoverable through Find before publication. |
| PRAC-14 | Recovery          | If the coordinator provides a local saved item missing from the current server session, open Practice online. | The saved item and its recommendation are restored as needed, or a sync error is shown. |

## 14. Shared practice links

| ID      | Test                     | Steps                                              | Expected result                                                                     |
| ------- | ------------------------ | -------------------------------------------------- | ----------------------------------------------------------------------------------- |
| LINK-01 | Create share             | Share a completed practice.                        | Universal URL includes only the challenge identity, never hints or correct premise. |
| LINK-02 | Clean browser            | Open the link in a private desktop/mobile browser. | Standalone practice opens without account creation.                                 |
| LINK-03 | Missing ISBN             | Open a malformed practice URL.                     | Clear unavailable-link state appears.                                               |
| LINK-04 | Mobile app               | Open a valid app deep link on Android.             | Installed app opens the focused practice screen.                                    |
| LINK-05 | Fallback                 | Open from Android without the app.                 | Store or approved fallback URL is offered when configured.                          |
| LINK-06 | Complete shared practice | Complete the standalone challenge.                 | Replay, Share, and Open/Continue in Adaptle actions are available.                  |
| LINK-07 | Privacy metadata         | Inspect shared-page title/preview.                 | No correct answer, hints, or premise are present in page metadata.                  |

## 15. Profile and cumulative counters

| ID      | Test             | Steps                                                 | Expected result                                                          |
| ------- | ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------ |
| PROF-01 | Identity         | Open Profile.                                         | Anonymous user appears as Guest with a book-inspired alias.              |
| PROF-02 | Alias            | Change alias to a valid value.                        | Name persists locally across restart.                                    |
| PROF-03 | Alias validation | Try fewer than 3, more than 24, or unsafe characters. | Invalid alias is rejected clearly.                                       |
| PROF-04 | Alias suggestion | Press suggestion.                                     | Valid book-inspired alias is generated.                                  |
| PROF-05 | User ID          | Inspect Supabase user ID.                             | ID is visible and selectable.                                            |
| PROF-06 | Puzzle points    | Compare with completed daily score history.           | “Puzzle total points” is cumulative and excludes practice points.        |
| PROF-07 | Puzzle count     | Complete new daily puzzles.                           | “Puzzles completed” is cumulative and not reset daily.                   |
| PROF-08 | Practice points  | Complete practices.                                   | “Practice total points” is cumulative and shown below the main counters. |
| PROF-09 | Streak           | Miss a daily puzzle after previous completion.        | Only Day streak resets to 0/appropriate chain.                           |
| PROF-10 | Restart          | Restart after edits and scores.                       | Alias and all cumulative counters survive.                               |

## 16. Offline, recovery, and synchronization

For offline puzzle or Practice checks, load the required content online first; uncached content may not be available offline.

| ID     | Test              | Steps                                                                    | Expected result                                                                 |
| ------ | ----------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| OFF-01 | Offline launch    | Disable network, then open the app.                                      | Locally cached Library/Profile data remains readable where available.           |
| OFF-02 | Offline add       | Add/remove a library item while offline.                                 | Local result is optimistic and a queued change remains pending.                 |
| OFF-03 | Offline score     | Complete a practice or daily action offline.                             | Local result is visible and not silently discarded.                             |
| OFF-04 | Reconnect         | Restore network.                                                         | Queued mutations flush in order without duplicates.                             |
| OFF-05 | App resume        | Put app in background, reconnect, resume.                                | Data synchronization retries when app becomes active.                           |
| OFF-06 | Interrupted write | Toggle network during save.                                              | Change remains queued and eventually reconciles.                                |
| OFF-07 | Reconnection      | Change a recommendation while offline, then reconnect.                    | The queued recommendation syncs without changing unrelated saved books.        |
| OFF-08 | Restart queue     | Queue offline writes, kill the app, reopen offline/online.               | Queue survives restart and resumes.                                             |
| OFF-09 | No false success  | Observe a failed remote operation.                                       | Error state/logging is explicit; UI does not claim durable sync when it failed. |
| OFF-11 | Update recovery   | Confirm a saved-book update offline, restart, then reconnect.             | Original and recommendation remain visible until sync completes; pending update can be retried. |
| OFF-12 | Cancel update     | Cancel a pending update, with and without a connection.                   | Cancellation requires a connection and safely reconciles an already-completed update. |

OFF-10 is retired because users no longer prepare puzzles at runtime.

## 17. Privacy, contact, and legal

| ID      | Test                    | Steps                                                                      | Expected result                                                                               |
| ------- | ----------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| PRIV-01 | Privacy route           | Open Profile → Privacy Policy.                                             | Standalone route opens, with no bottom tab shell.                                             |
| PRIV-02 | Public URL              | Open `https://adaptle.app/privacy`.                                        | HTTP 200, URL stays on `/privacy`, current copy loads.                                        |
| PRIV-03 | Effective date          | Inspect policy header.                                                     | Effective date matches the approved published revision.                                       |
| PRIV-04 | Legacy reactions        | Read local storage section and launch the updated app.                     | Old Like/Dislike values are removed on launch without clearing other local data.               |
| PRIV-05 | Catalogue search        | Read the catalogue search and retention sections.                          | Search stays within the backend catalogue; retired preparation-job records are described as removed by migration. |
| PRIV-06 | LLM providers           | Read third-party section.                                                  | Anthropic and OpenAI fallback are disclosed.                                                  |
| PRIV-07 | TMDB boundary           | Read LLM disclosure.                                                       | Policy states TMDB prose/poster data is not sent to LLM providers.                            |
| PRIV-08 | Deletion request        | Press Request data deletion.                                               | Mail app opens with the anonymous user ID when available.                                     |
| PRIV-09 | Contact                 | Submit a valid contact request.                                            | Submission succeeds and a clear acknowledgment appears.                                       |
| PRIV-10 | Contact validation      | Try missing subject, bad email, short message, no privacy acknowledgement. | Each invalid state is clearly blocked.                                                        |
| PRIV-11 | Privacy link in Contact | Open the acknowledgement link.                                             | Correct Privacy Policy route opens.                                                           |
| PRIV-12 | Impressum               | Open Profile → Impressum.                                                  | Real operator/postal/contact details appear with no “Not configured” placeholder.             |
| PRIV-13 | Privacy retention       | Review retention text.                                                     | Scores, library data, contact retention, local cache handling, and retired preparation jobs are described. |
| PRIV-14 | Browser storage         | Read local storage and deletion sections.                                  | Browser storage, clearing site data, and the risk of losing the anonymous session are described. |
| PRIV-15 | Sharing                 | Read the sharing disclosure.                                               | Practice-link details and shared score information are described.                             |
| PRIV-16 | Popular                 | Read how information is used.                                              | Aggregate Library saves, the five-user threshold, and the absence of individual identities in the ranking are described. |

## 18. Accessibility and responsive behavior

| ID      | Test            | Steps                                                    | Expected result                                                                |
| ------- | --------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------ |
| A11Y-01 | Tap targets     | Inspect compact icons and toolbar actions.               | Touch targets are usable; tiny visible icons still have larger hit areas.      |
| A11Y-02 | Labels          | Use TalkBack on Play, Find, Library, and Profile.        | Icon-only controls announce descriptive names.                                 |
| A11Y-03 | Selected states | Toggle filters and recommendations.                     | Screen reader receives selected/checked state changes.                         |
| A11Y-04 | Expanded states | Open Library search and clues.                           | Expanded state is announced correctly.                                         |
| A11Y-05 | Modal close     | Open/close practice, streak, alias, and preview surfaces. | Focus and navigation do not become trapped.                                   |
| A11Y-06 | Large text      | Increase Android font size.                              | Critical copy, buttons, and result actions remain readable; note any clipping. |
| A11Y-07 | Contrast        | Inspect icons/text in light and dark system mode.        | Controls remain distinguishable and readable.                                  |
| A11Y-08 | Keyboard        | Connect physical keyboard where possible.                | Search submit and navigation remain operable.                                  |
| A11Y-09 | Motion          | Enable reduced motion if available.                      | Presses/transitions do not depend on animation to communicate state.           |

## 19. Performance and stability

| ID      | Test              | Steps                                                                       | Expected result                                                 |
| ------- | ----------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- |
| PERF-01 | Launch time       | Time cold launch after install.                                             | Reasonable mobile startup; no persistent splash.                |
| PERF-02 | Main navigation   | Move rapidly among all four tabs.                                           | No crashes, stuck transitions, or repeated splash.              |
| PERF-03 | Long Library      | Add at least 20 books.                                                      | Scrolling remains smooth and drag ordering works.               |
| PERF-04 | Search repeated   | Run several searches rapidly.                                               | Correct latest query wins; stale results do not replace it.     |
| PERF-05 | Surprise repeated | Tap Surprise multiple times.                                                | No overlapping cards or duplicate button state.                 |
| PERF-06 | Low memory        | Background the app, open a browser, return.                                 | App state recovers without duplicate writes or frozen controls. |
| PERF-07 | Hydration/web     | Reload `/`, `/find`, and `/library` in a web browser with saved local data. | No React hydration overlay or hidden console error.             |

## 20. Exploratory prompts

Spend additional time testing:

- Very short and extremely long titles/authors.
- Same book across different ISBN editions.
- Rapid recommendation changes.
- Double-tapping Add and Share.
- Switching network while a cached puzzle or Practice is loading.
- Leaving and reopening during sharing.
- Dark mode versus light mode.
- Portrait screenshots and smaller-height phones.
- Deleting/reinstalling without server-side deletion, then comparing restored identity behavior.

## 21. Defect report template

```text
Title:
Severity: S1 / S2 / S3 / S4
Test case ID:
Build/version:
Device and Android version:
Network:
Anonymous user ID (if needed and safe to share privately):

Preconditions:

Steps to reproduce:
1.
2.
3.

Expected result:

Actual result:

Frequency: Always / Often / Intermittent

Screenshot/video attached: Yes / No
Console/log available: Yes / No

Workaround:

Additional notes:
```

Never post anonymous IDs, contact details, or screenshots containing private information in a public
issue. Send sensitive reproduction details privately.

## 22. Closed-test completion criteria

The external test should be considered complete when:

- At least the recommended device mix has run the core Play, Find, Library, Profile, and sharing flows.
- All S1 and S2 defects are fixed and retested.
- No open defect involves data loss, privacy exposure, scoring corruption, anonymous-session failure,
  or daily puzzle availability.
- All testers have completed a final cold launch and app restart.
- Daily and practice cumulative counters have been verified.
- At least one full offline/reconnect synchronization cycle has passed.
- Catalogue search, an unavailable-title search, Surprise, and Popular have been checked.
- At least one shared-practice web link has passed in a clean browser.
- Privacy, Impressum, contact, and production store-listing links have been reviewed.
- The release coordinator has archived tester names, dates, devices, results, and known limitations
  for Play Console review evidence.

## 23. Final tester sign-off

```text
Tester:
Device(s):
Build:
Test dates:
Core cases passed:
Core cases failed:
Open defects:
Known limitations:
Recommendation: Pass / Pass with listed issues / Do not release
Signature/date:
```
