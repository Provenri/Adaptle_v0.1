# Premise puzzle mode

Premise selection replaced cast matching in daily play and Library Practice. See [Adaptle.md](./Adaptle.md) for the full gameplay and data overview and [DESIGN.md](./DESIGN.md) for the current layout.

## Current behavior

- The question uses a Library-style work card with a TMDB poster or fallback, book and film titles, and available author, years, director, and cast.
- Players choose the correct `premise_short` from three shuffled choices. Setting, character-role, and premise-keyword hints reduce the available points from 3 to 2 to 1; the third hint remains at 1 point. An incorrect answer earns 0.
- The work card and question remain visible after submission. The inline result shows the correct premise, available characters, and the longer `story_premise`; daily play also offers a Library save.
- Five daily rounds and the Common Thread bonus yield a maximum of 18 points. Practice uses the same question component and records separate practice points.
- Before submission, the longer story premise and an explicit indication of the correct choice are not shown.

## Content and choices

The offline seeding pipeline generates and reviews the short premise, two tailored false premises, longer story premise, hints, and keywords. Daily play and Practice prefer valid tailored decoys and use existing catalogue premises as a fallback for older or invalid entries. Practice skips the extra catalogue lookup when tailored decoys are valid. No live generation occurs during play.
