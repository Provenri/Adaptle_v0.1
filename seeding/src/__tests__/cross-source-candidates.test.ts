import { describe, expect, it } from "vitest";

import { CrossSourceCandidateSchema } from "../types.js";

describe("cross-source candidate evidence", () => {
  it("requires exact ISBN, identity fields, and an independent relationship source", () => {
    const candidate = CrossSourceCandidateSchema.parse({
      bookTitle: "Dune Messiah",
      author: "Frank Herbert",
      isbn13: "9780593548448",
      movieTitle: "Dune: Part Three",
      releaseYear: 2026,
      tmdbId: 1170608,
      relationshipSourceUrls: ["https://www.penguinrandomhouse.com/books/dune-messiah/"],
    });

    expect(candidate.editorialStatus).toBe("DRAFT");
    expect(candidate.verificationMethod).toBe("REJECTED_UNVERIFIED");
    expect(candidate.relationshipSourceUrls).toHaveLength(1);
  });

  it("rejects malformed ISBN and non-HTTPS evidence URLs", () => {
    expect(() => CrossSourceCandidateSchema.parse({
      bookTitle: "Dune Messiah",
      author: "Frank Herbert",
      isbn13: "8026907282",
      movieTitle: "Dune: Part Three",
      releaseYear: 2026,
      tmdbId: 1170608,
      relationshipSourceUrls: ["http://example.com/relationship"],
    })).toThrow();
  });
});
