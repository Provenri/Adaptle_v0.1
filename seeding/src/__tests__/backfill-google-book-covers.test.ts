import { describe, expect, it } from "vitest";

import {
  googleBooksCoverAtZoom,
  googleBooksCoverCandidates,
  isQuotaError,
  chunkIsbn13s,
  reportableCover,
} from "../steps/backfill-google-book-covers.js";

describe("Google Books cover backfill", () => {
  it("promotes a returned thumbnail URL to a secure zoom-3 cover URL", () => {
    expect(
      googleBooksCoverAtZoom({
        items: [
          {
            volumeInfo: {
              imageLinks: {
                thumbnail:
                  "http://books.google.com/books/content?id=example&printsec=frontcover&img=1&zoom=1&source=gbs_api",
              },
            },
          },
        ],
      }),
    ).toBe(
      "https://books.google.com/books/content?id=example&printsec=frontcover&img=1&zoom=3&source=gbs_api",
    );
  });

  it("returns null when Google Books has no cover", () => {
    expect(googleBooksCoverAtZoom({ items: [{ volumeInfo: {} }] })).toBeNull();
  });

  it("selects a matching title and author from a title-search fallback", () => {
    const result = googleBooksCoverAtZoom(
      {
        items: [
          {
            volumeInfo: {
              title: "Other Book",
              authors: ["Someone Else"],
              imageLinks: { thumbnail: "http://books.google.com/wrong?zoom=1" },
            },
          },
          {
            volumeInfo: {
              title: "The Martian",
              authors: ["Andy Weir"],
              imageLinks: { thumbnail: "http://books.google.com/right?zoom=1" },
            },
          },
        ],
      },
      3,
      { title: "The Martian", author: "Andy Weir" },
    );

    expect(result).toBe("https://books.google.com/right?zoom=3");
  });

  it("builds a deduplicated descending fallback ladder from imageLinks", () => {
    const candidates = googleBooksCoverCandidates({
      volumeInfo: {
        imageLinks: {
          thumbnail:
            "http://books.google.com/books/content?id=example&printsec=frontcover&img=1&zoom=1&source=gbs_api",
          medium:
            "http://books.google.com/books/content?id=example&printsec=frontcover&img=1&zoom=3&imgtk=temporary&source=gbs_api",
          large:
            "http://books.google.com/books/content?id=example&printsec=frontcover&img=1&zoom=4&source=gbs_api",
        },
      },
    });

    expect(candidates.map((candidate) => candidate.variant)).toEqual([
      "imageLinks:medium",
      "imageLinks:large",
      "zoom:2",
      "zoom:1",
      "zoom:0",
    ]);
    expect(candidates.map((candidate) => candidate.url)).not.toContain(
      "http://books.google.com",
    );
    expect(candidates.every((candidate) => !candidate.url.includes("imgtk="))).toBe(true);
  });

  it("detects Google Books quota errors without parsing secrets", () => {
    expect(
      isQuotaError(new Error("HTTP 429 from https://www.googleapis.com/books/v1/volumes")),
    ).toBe(true);
    expect(isQuotaError(new Error("HTTP 500 from Google Books"))).toBe(false);
  });

  it("chunks ISBNdb exact lookups to the Basic plan bulk limit", () => {
    const chunks = chunkIsbn13s(
      Array.from({ length: 205 }, (_, index) =>
        String(9780000000000 + index),
      ),
    );
    expect(chunks.map((chunk) => chunk.length)).toEqual([100, 100, 5]);
  });

  it("removes downloaded bytes from dry-run reports", () => {
    const report = reportableCover({
      url: "https://example.invalid/cover.webp",
      volumeId: null,
      sourceIsbn13: "9780000000001",
      variant: "image_original",
      provider: "ISBNDB",
      publisher: "Test Publisher",
      width: 600,
      height: 900,
      imageBytes: new Uint8Array([1, 2, 3]),
    });
    expect(report).not.toHaveProperty("imageBytes");
  });
});
