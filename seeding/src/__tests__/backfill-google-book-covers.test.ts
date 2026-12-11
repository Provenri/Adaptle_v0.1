import { randomBytes } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

import { checkpointPath } from "../lib/checkpoint.js";
import {
  backfillGoogleBookCovers,
  auditResolvedCover,
  googleBooksCoverAtZoom,
  googleBooksCoverCandidates,
  isQuotaError,
  chunkIsbn13s,
  catalogueCoverSelection,
  reportableCover,
} from "../steps/backfill-google-book-covers.js";

const TEST_SEEDING_REPORT = "book-cover-seeding-audit-test";

afterEach(() => {
  vi.unstubAllGlobals();
  cleanupSeedingAuditReports();
});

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

  it("orders recent-release cover candidates after excluding existing URLs", () => {
    expect(catalogueCoverSelection({ recentRelease: true })).toEqual({
      filter:
        "&and=(book_cover_url.is.null,google_books_cover_url.is.null)",
      order:
        "order=release_year.desc.nullslast,created_at.desc,isbn13.asc",
    });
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

  it.each(["ISBNDB", "GOOGLE_BOOKS"] as const)(
    "audits %s candidates from retained image bytes",
    async (provider) => {
      const imageBytes = await sharp({
        create: {
          width: 300,
          height: 450,
          channels: 3,
          background: { r: 30, g: 70, b: 110 },
        },
      })
        .png()
        .toBuffer();
      const completeJson = vi.fn().mockResolvedValue({
        classification: "publisher_cover_candidate",
        confidence: 0.9,
        visual_evidence: "Clean intentional front-cover layout.",
        title_matches: true,
        author_matches: true,
        review_priority: "low",
      });
      const result = await auditResolvedCover(
        { model: "claude-haiku-5-5", completeJson },
        {
          isbn13: "9780000000001",
          book_title: "Example Book",
          author: "Example Author",
        },
        {
          url: "https://example.invalid/cover",
          volumeId: provider === "GOOGLE_BOOKS" ? "volume-1" : null,
          sourceIsbn13: "9780000000001",
          variant:
            provider === "ISBNDB" ? "image_original" : "imageLinks:large",
          provider,
          publisher: "Example Press",
          width: 300,
          height: 450,
          storagePath:
            provider === "ISBNDB" ? "9780000000001/cover.webp" : undefined,
          imageBytes,
        },
      );
      expect(result.approved).toBe(true);
      expect(completeJson).toHaveBeenCalledWith(
        expect.objectContaining({
          effort: "low",
          images: [
            {
              bytes: expect.any(Uint8Array),
              mediaType: "image/jpeg",
            },
          ],
          prompt: expect.stringContaining(
            `Stored cover provider: ${provider}`,
          ),
        }),
      );
    },
  );

  it("fails closed when a resolved cover returns malformed audit JSON", async () => {
    const imageBytes = await sharp({
      create: {
        width: 300,
        height: 450,
        channels: 3,
        background: { r: 30, g: 70, b: 110 },
      },
    })
      .png()
      .toBuffer();
    await expect(
      auditResolvedCover(
        {
          model: "claude-haiku-5-5",
          completeJson: vi.fn().mockResolvedValue({
            classification: "invalid",
          }),
        },
        {
          isbn13: "9780000000001",
          book_title: "Example Book",
          author: "Example Author",
        },
        {
          url: "https://example.invalid/cover",
          volumeId: null,
          sourceIsbn13: "9780000000001",
          variant: "image_original",
          provider: "ISBNDB",
          publisher: "Example Press",
          width: 300,
          height: 450,
          imageBytes,
        },
      ),
    ).rejects.toThrow(/invalid JSON/);
  });

  it("falls through to a Google Books cover after rejecting ISBNdb", async () => {
    const imageBytes = await noisyCoverBytes();
    const patchBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      createCoverBackfillFetch(imageBytes, patchBodies),
    );
    const completeJson = vi
      .fn()
      .mockResolvedValueOnce(userPhotoAssessment())
      .mockResolvedValueOnce(publisherCoverAssessment());

    await backfillGoogleBookCovers({
      apply: true,
      isbn13: "9780000000001",
      catalogue: true,
      coverAuditClient: {
        model: "claude-haiku-5-5",
        completeJson,
      },
      reportName: TEST_SEEDING_REPORT,
    });

    expect(completeJson).toHaveBeenCalledTimes(2);
    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toMatchObject({
      book_cover_provider: "GOOGLE_BOOKS",
      book_cover_url: expect.stringContaining("books.google.com"),
    });
    const report = readFileSync(
      checkpointPath(TEST_SEEDING_REPORT),
      "utf8",
    );
    const parsed = JSON.parse(report);
    expect(parsed.rejected).toEqual([
      expect.objectContaining({
        isbn13: "9780000000001",
        provider: "ISBNDB",
      }),
    ]);
    expect(parsed.prepared).toEqual([
      expect.objectContaining({
        isbn13: "9780000000001",
        cover: expect.objectContaining({ provider: "GOOGLE_BOOKS" }),
      }),
    ]);
  });

  it("does not patch a cover when both provider paths are rejected", async () => {
    const imageBytes = await noisyCoverBytes();
    const patchBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      createCoverBackfillFetch(imageBytes, patchBodies, true),
    );

    await backfillGoogleBookCovers({
      apply: true,
      isbn13: "9780000000001",
      catalogue: true,
      coverAuditClient: {
        model: "claude-haiku-5-5",
        completeJson: vi.fn().mockResolvedValue(userPhotoAssessment()),
      },
      reportName: TEST_SEEDING_REPORT,
    });

    expect(patchBodies).toHaveLength(0);
    const parsed = JSON.parse(
      readFileSync(checkpointPath(TEST_SEEDING_REPORT), "utf8"),
    );
    expect(parsed.rejected.map((entry: { provider: string }) => entry.provider))
      .toEqual(expect.arrayContaining(["ISBNDB", "GOOGLE_BOOKS"]));
    expect(parsed.blocked).toEqual([
      expect.objectContaining({ isbn13: "9780000000001" }),
    ]);
    expect(parsed.updated).toEqual([]);
  });

  it("requires apply mode when a successful cover target is supplied", async () => {
    await expect(
      backfillGoogleBookCovers({
        apply: false,
        catalogue: true,
        targetCovers: 1,
      }),
    ).rejects.toThrow(/requires --apply/);
  });

  it("requires catalogue scope for recent-release cover selection", async () => {
    await expect(
      backfillGoogleBookCovers({
        apply: true,
        recentRelease: true,
        targetCovers: 1,
      }),
    ).rejects.toThrow(/requires --catalogue/);
  });

  it("does not count rejected candidates toward the applied target", async () => {
    const imageBytes = await noisyCoverBytes();
    const patchBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      createCoverBackfillFetch(
        imageBytes,
        patchBodies,
        false,
        3,
        false,
      ),
    );
    const completeJson = vi
      .fn()
      .mockResolvedValueOnce(userPhotoAssessment())
      .mockResolvedValueOnce(publisherCoverAssessment());

    await backfillGoogleBookCovers({
      apply: true,
      catalogue: true,
      targetCovers: 1,
      coverAuditClient: {
        model: "claude-haiku-5-5",
        completeJson,
      },
      reportName: TEST_SEEDING_REPORT,
    });

    expect(patchBodies).toHaveLength(1);
    expect(patchBodies[0]).toMatchObject({
      book_cover_provider: "ISBNDB",
    });
    const parsed = JSON.parse(
      readFileSync(checkpointPath(TEST_SEEDING_REPORT), "utf8"),
    );
    expect(parsed).toMatchObject({
      processed: 2,
      targetCovers: 1,
      targetApplied: 1,
      targetReached: true,
      targetShortfallReason: null,
    });
    expect(parsed.updated).toEqual(["9780000000002"]);
    expect(parsed.rejected[0]).toMatchObject({
      isbn13: "9780000000001",
      provider: "ISBNDB",
    });
  });

  it("reports a target shortfall when candidates are exhausted", async () => {
    const imageBytes = await noisyCoverBytes();
    const patchBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      createCoverBackfillFetch(
        imageBytes,
        patchBodies,
        false,
        2,
        false,
      ),
    );

    await backfillGoogleBookCovers({
      apply: true,
      catalogue: true,
      targetCovers: 3,
      coverAuditClient: {
        model: "claude-haiku-5-5",
        completeJson: vi.fn().mockResolvedValue(userPhotoAssessment()),
      },
      reportName: TEST_SEEDING_REPORT,
    });

    expect(patchBodies).toHaveLength(0);
    const parsed = JSON.parse(
      readFileSync(checkpointPath(TEST_SEEDING_REPORT), "utf8"),
    );
    expect(parsed).toMatchObject({
      processed: 2,
      targetCovers: 3,
      targetApplied: 0,
      targetReached: false,
      targetShortfallReason:
        "Candidate scan exhausted before the target was reached",
    });
  });
});

async function noisyCoverBytes(): Promise<Buffer> {
  return sharp(randomBytes(300 * 450 * 3), {
    raw: { width: 300, height: 450, channels: 3 },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
}

function publisherCoverAssessment() {
  return {
    classification: "publisher_cover_candidate",
    confidence: 0.9,
    visual_evidence: "Clean intentional front-cover layout.",
    title_matches: true,
    author_matches: true,
    review_priority: "low",
  };
}

function userPhotoAssessment() {
  return {
    classification: "user_photo",
    confidence: 0.92,
    visual_evidence: "A hand and tabletop surround the physical book.",
    title_matches: true,
    author_matches: true,
    review_priority: "high",
  };
}

function createCoverBackfillFetch(
  imageBytes: Buffer,
  patchBodies: unknown[],
  existingCover = false,
  rowCount = 1,
  googleAvailable = true,
): typeof fetch {
  return vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const isbns = Array.from(
      { length: rowCount },
      (_item, index) => String(9780000000001 + index),
    );
    if (url.includes("/rest/v1/catalog_items")) {
      if (method === "PATCH") {
        patchBodies.push(JSON.parse(String(init?.body)));
        return new Response(null, { status: 204 });
      }
      return Response.json(
        isbns.map((isbn13, index) => ({
          isbn13,
          book_title: `Example Book ${index + 1}`,
          author: `Example Author ${index + 1}`,
          book_cover_url: existingCover
            ? "https://covers.example/existing.webp"
            : null,
          book_cover_storage_path: existingCover
            ? `${isbn13}/existing.webp`
            : null,
          google_books_cover_url: null,
          google_books_cover_checked_at: null,
          book_cover_provider: null,
        })),
      );
    }
    if (url.includes("/rest/v1/google_books_cover_overrides")) {
      return Response.json([]);
    }
    if (url === "https://api2.isbndb.com/books" && method === "POST") {
      return Response.json({
        data: isbns.map((isbn13, index) => ({
            isbn13,
            title: `Example Book ${index + 1}`,
            authors: [`Example Author ${index + 1}`],
            image_original: "https://images.example/isbn-cover.jpg",
            publisher: "Example Press",
          })),
      });
    }
    if (url.startsWith("https://www.googleapis.com/books/v1/volumes")) {
      if (!googleAvailable) return Response.json({ items: [] });
      return Response.json({
        items: [
          {
            id: "google-volume",
            volumeInfo: {
              title: "Example Book",
              authors: ["Example Author"],
              publisher: "Example Press",
              industryIdentifiers: [
                { type: "ISBN_13", identifier: "9780000000001" },
              ],
              imageLinks: {
                thumbnail:
                  "https://books.google.com/books/content?id=example&zoom=1",
              },
            },
          },
        ],
      });
    }
    if (
      url === "https://images.example/isbn-cover.jpg" ||
      url.startsWith("https://books.google.com/books/content")
    ) {
      return new Response(imageBytes, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      });
    }
    if (url.includes("/storage/v1/object/public/book-covers/")) {
      return new Response(null, { status: 404 });
    }
    if (
      url.includes("/storage/v1/object/book-covers/") &&
      method === "PUT"
    ) {
      return new Response(null, { status: 201 });
    }
    return new Response(`Unexpected request: ${url}`, { status: 500 });
  }) as typeof fetch;
}

function cleanupSeedingAuditReports(): void {
  const path = checkpointPath(TEST_SEEDING_REPORT);
  rmSync(path, { force: true });
  rmSync(path.replace(/\.json$/, "-human.md"), { force: true });
}
