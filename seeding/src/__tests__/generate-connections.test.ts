import { describe, expect, it } from "vitest";

import {
  ConnectionStore,
  acceptConnections,
  buildConnectionPrompt,
  buildShortlist,
  buildVectors,
  carriedAuthorProposals,
  summarizeCoverage,
  type ConnectionBook,
} from "../steps/generate-connections.js";


function book(overrides: Partial<ConnectionBook> & Pick<ConnectionBook, "isbn13">): ConnectionBook {
  return {
    bookTitle: `Book ${overrides.isbn13}`,
    author: `Author ${overrides.isbn13}`,
    publicationYear: 1990,
    genre: "Thriller",
    movieTitle: `Film ${overrides.isbn13}`,
    releaseYear: 1995,
    director: `Director ${overrides.isbn13}`,
    storyPremise: "A lawyer uncovers corruption.",
    settingHint: "Modern Chicago",
    characterHint: "A determined lawyer",
    scheduledDate: null,
    playable: true,
    ...overrides,
  };
}

const redDragon = book({
  isbn13: "1",
  bookTitle: "Red Dragon",
  author: "Thomas Harris",
  movieTitle: "Manhunter",
  releaseYear: 1986,
  director: "Michael Mann",
  storyPremise: "An FBI profiler hunts a serial killer with help from an imprisoned psychiatrist.",
});
const redDragonEdition = { ...redDragon, isbn13: "2", movieTitle: "Red Dragon", releaseYear: 2002, director: "Brett Ratner" };
const silence = book({
  isbn13: "3",
  bookTitle: "The Silence of the Lambs",
  author: "Thomas Harris",
  director: "Jonathan Demme",
  storyPremise: "An FBI trainee hunts a serial killer with help from an imprisoned psychiatrist.",
});
const heat = book({ isbn13: "4", director: "Michael Mann", storyPremise: "A gardener grows roses." });
const unpublished = book({
  isbn13: "5",
  scheduledDate: "2027-03-01",
  storyPremise: "An FBI agent hunts a serial killer.",
});
const unplayable = book({ isbn13: "6", playable: false, storyPremise: redDragon.storyPremise });
const books = [redDragon, redDragonEdition, silence, heat, unpublished, unplayable];
const vectors = buildVectors(books);

describe("buildShortlist", () => {
  it("puts shared creators first and excludes other editions and unplayable books", () => {
    const shortlist = buildShortlist(redDragon, books, "BOOK", vectors);
    const isbns = shortlist.map((entry) => entry.book.isbn13);
    expect(isbns[0]).toBe("3");
    expect(shortlist[0]).toMatchObject({ sameAuthor: true, sameDirector: false });
    expect(isbns).not.toContain("2");
    expect(isbns).not.toContain("6");
    expect(isbns.indexOf("5")).toBeGreaterThan(0);
  });

  it("marks shared directors only in movie mode", () => {
    const movie = buildShortlist(redDragon, books, "MOVIE", vectors);
    expect(movie.find((entry) => entry.book.isbn13 === "4")).toMatchObject({ sameDirector: true });
    const bookMode = buildShortlist(redDragon, books, "BOOK", vectors);
    expect(bookMode.find((entry) => entry.book.isbn13 === "4")?.sameDirector).toBe(false);
  });

  it("never offers an editorially excluded pair in either direction or mode", () => {
    const beloved = book({ isbn13: "9781400033416", storyPremise: redDragon.storyPremise });
    const uncleTom = book({ isbn13: "9780553212181", storyPremise: redDragon.storyPremise });
    const pool = [beloved, uncleTom, silence];
    const poolVectors = buildVectors(pool);
    for (const mode of ["BOOK", "MOVIE"] as const) {
      const fromBeloved = buildShortlist(beloved, pool, mode, poolVectors).map((e) => e.book.isbn13);
      const fromUncleTom = buildShortlist(uncleTom, pool, mode, poolVectors).map((e) => e.book.isbn13);
      expect(fromBeloved).toEqual(["3"]);
      expect(fromUncleTom).toEqual(["3"]);
    }
  });
});

describe("buildConnectionPrompt", () => {
  it("describes films without directors, actors or TMDB text", () => {
    const shortlist = buildShortlist(redDragon, books, "MOVIE", vectors);
    const prompt = buildConnectionPrompt(redDragon, shortlist, "MOVIE", 3);
    expect(prompt).toContain('Film "Manhunter" (1986), adapted from "Red Dragon" by Thomas Harris');
    expect(prompt).toContain("[same director]");
    expect(prompt).not.toContain("Michael Mann");
  });
});

describe("cross-mode hints", () => {
  it("pins the other side's partner first and flags it in the prompt", () => {
    const hints = new Map([["4", { category: "The Setting" as const, detail: "Modern Chicago courtrooms" }]]);
    const shortlist = buildShortlist(redDragon, books, "BOOK", vectors, new Set(), 20, hints);
    expect(shortlist[0]).toMatchObject({ book: { isbn13: "4" }, otherSide: hints.get("4") });
    expect(shortlist.slice(1).some((entry) => entry.otherSide)).toBe(false);
    const prompt = buildConnectionPrompt(redDragon, shortlist, "BOOK", 3);
    expect(prompt).toContain('[as films these share the setting: "Modern Chicago courtrooms"]');
    expect(prompt).toContain("write a new detail for the books");
    expect(buildConnectionPrompt(redDragon, buildShortlist(redDragon, books, "BOOK", vectors), "BOOK", 3))
      .not.toContain("as films these share");
  });

  it("carries only verified same-author threads across without the LLM", () => {
    const hints = new Map([
      ["3", { category: "The Author" as const, detail: "Written by Thomas Harris" }],
      ["4", { category: "The Author" as const, detail: "Written by someone" }],
    ]);
    const shortlist = buildShortlist(redDragon, books, "MOVIE", vectors, new Set(), 20, hints);
    const accepted = acceptConnections(redDragon, shortlist, "MOVIE", carriedAuthorProposals(shortlist), 3);
    expect(accepted.map((item) => [item.partner.isbn13, item.detail])).toEqual([
      ["3", "Adapted from Thomas Harris"],
    ]);
  });
});

describe("acceptConnections", () => {
  const shortlist = buildShortlist(redDragon, books, "MOVIE", vectors);
  const index = (isbn13: string) => shortlist.findIndex((entry) => entry.book.isbn13 === isbn13);

  it("uses fixed wording for verified creators and rejects unverified ones", () => {
    const accepted = acceptConnections(
      redDragon,
      shortlist,
      "MOVIE",
      [
        { candidateIndex: index("4"), category: "The Director", detail: "Same filmmaker" },
        { candidateIndex: index("3"), category: "The Director", detail: "Directed by someone" },
        { candidateIndex: index("3"), category: "The Author", detail: "Thomas Harris" },
      ],
      3,
    );
    expect(accepted.map((item) => [item.partner.isbn13, item.category, item.detail])).toEqual([
      ["4", "The Director", "Directed by Michael Mann"],
      ["3", "The Author", "Adapted from Thomas Harris"],
    ]);
  });

  it("rejects invalid indexes, duplicates, weak links, titles in the detail and over-long details", () => {
    const accepted = acceptConnections(
      redDragon,
      shortlist,
      "MOVIE",
      [
        { candidateIndex: 99, category: "The Plot", detail: "Serial killer manhunts" },
        { candidateIndex: index("5"), category: "The Plot", detail: "Manhunter style hunts" },
        { candidateIndex: index("5"), category: "The Plot", detail: "one two three four five six seven" },
        { candidateIndex: index("5"), category: "The Plot", detail: "Loose crime link", strength: "weak" },
        { candidateIndex: index("5"), category: "The Plot", detail: "FBI serial-killer manhunts." },
        { candidateIndex: index("5"), category: "The Setting", detail: "Duplicate pick" },
      ],
      3,
    );
    expect(accepted.map((item) => [item.partner.isbn13, item.detail])).toEqual([
      ["5", "FBI serial-killer manhunts"],
    ]);
  });
});

describe("ConnectionStore", () => {
  it("adds reverse pairs, keeps ranks contiguous and caps at three", () => {
    const store = new ConnectionStore([
      { isbn13: "3", mode: "BOOK", rank: 1, partnerIsbn13: "4", category: "The Plot", detail: "x y" },
    ]);
    expect(store.addPair("1", "BOOK", "3", "The Author", "Written by Thomas Harris")).toBe(true);
    expect(store.list("3", "BOOK").map((row) => [row.rank, row.partnerIsbn13])).toEqual([
      [1, "4"],
      [2, "1"],
    ]);
    expect(store.addPair("1", "BOOK", "3", "The Plot", "again")).toBe(false);
    store.add("1", "BOOK", "4", "The Plot", "a b");
    store.add("1", "BOOK", "5", "The Plot", "a b");
    expect(store.add("1", "BOOK", "6", "The Plot", "a b")).toBe(false);
    expect(store.count("1", "MOVIE")).toBe(0);
  });

  it("counts books with at least one connection, released or not", () => {
    const store = new ConnectionStore();
    store.addPair("1", "BOOK", "5", "The Plot", "FBI manhunts");
    store.add("3", "BOOK", "1", "The Author", "Written by Thomas Harris");
    expect(summarizeCoverage(books, store).BOOK).toEqual({ total: 6, withConnection: 3 });
  });
});
