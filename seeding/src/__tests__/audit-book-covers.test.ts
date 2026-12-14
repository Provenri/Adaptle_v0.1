import { rmSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkpointPath } from "../lib/checkpoint.js";
import {
  buildAnthropicJsonBody,
  buildOpenAiJsonBody,
  type LlmJsonClient,
} from "../lib/llm.js";
import {
  auditRows,
  buildCoverAuditPrompt,
  coverAuditApproval,
  prepareCoverImage,
  type CatalogCoverRow,
} from "../steps/audit-book-covers.js";

const image = new Uint8Array([1, 2, 3, 4]);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("multimodal LLM requests", () => {
  it("builds an Anthropic image request with a per-call effort override", () => {
    const schema = {
      type: "object",
      minItems: 1,
      properties: {
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
    };
    const body = buildAnthropicJsonBody({
      model: "claude-haiku-5-5",
      system: "Audit covers",
      prompt: "Classify this",
      effort: "low",
      images: [{ bytes: image, mediaType: "image/jpeg" }],
      jsonSchema: schema,
    });
    const messages = body.messages as Array<{ content: unknown[] }>;
    const content = messages[0]?.content;
    expect(body.output_config).toMatchObject({ effort: "low" });
    expect(content?.[0]).toMatchObject({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/jpeg",
        data: "AQIDBA==",
      },
    });
    expect(content?.at(-1)).toEqual({ type: "text", text: "Classify this" });
    expect(body.output_config).toMatchObject({
      format: {
        schema: {
          type: "object",
          properties: { confidence: { type: "number" } },
        },
      },
    });
  });

  it("builds an OpenAI image URL request while preserving strict JSON output", () => {
    const body = buildOpenAiJsonBody({
      model: "gpt-6.1-terra",
      system: "Audit covers",
      prompt: "Classify this",
      schemaName: "cover_audit",
      jsonSchema: { type: "object" },
      effort: "low",
      images: [{ bytes: image, mediaType: "image/jpeg" }],
    });
    expect(body.reasoning_effort).toBe("low");
    expect(body.messages).toEqual([
      { role: "system", content: "Audit covers" },
      {
        role: "user",
        content: [
          { type: "text", text: "Classify this" },
          {
            type: "image_url",
            image_url: { url: "data:image/jpeg;base64,AQIDBA==" },
          },
        ],
      },
    ]);
    expect(body.response_format).toMatchObject({
      json_schema: {
        name: "cover_audit",
        strict: true,
      },
    });
  });
});

describe("book cover audit", () => {
  const row: CatalogCoverRow = {
    isbn13: "9780000000001",
    book_title: "Example Book",
    author: "Example Author",
    book_cover_url: "https://covers.example/book.jpg",
    book_cover_storage_path: "9780000000001/cover.webp",
    book_cover_content_hash: "source-hash",
    book_cover_provider: "GOOGLE_BOOKS",
    book_cover_publisher: "Example Press",
    book_cover_source_variant: "large",
    google_books_source_isbn13: "9780000000001",
    book_cover_fetched_at: "2026-12-08T00:00:00.000Z",
  };

  it.each([
    [
      "accepts a clean cover at the confidence boundary",
      {
        classification: "publisher_cover_candidate",
        confidence: 0.8,
        visual_evidence: "Clean publisher front-cover design.",
        title_matches: true,
        author_matches: true,
        review_priority: "low",
      },
      true,
    ],
    [
      "rejects a non-cover image",
      {
        classification: "user_photo",
        confidence: 0.95,
        visual_evidence: "Hands and a table surround the book.",
        title_matches: true,
        author_matches: true,
        review_priority: "low",
      },
      false,
    ],
    [
      "rejects confidence below the threshold",
      {
        classification: "publisher_cover_candidate",
        confidence: 0.79,
        visual_evidence: "Likely a cover, but the text is degraded.",
        title_matches: true,
        author_matches: true,
        review_priority: "low",
      },
      false,
    ],
    [
      "rejects an elevated review priority",
      {
        classification: "publisher_cover_candidate",
        confidence: 0.9,
        visual_evidence: "A watermark makes the source ambiguous.",
        title_matches: true,
        author_matches: true,
        review_priority: "medium",
      },
      false,
    ],
    [
      "rejects a visible title mismatch",
      {
        classification: "publisher_cover_candidate",
        confidence: 0.9,
        visual_evidence: "The visible title differs from the catalogue title.",
        title_matches: false,
        author_matches: true,
        review_priority: "low",
      },
      false,
    ],
  ] as const)("%s", (_name, assessment, approved) => {
    expect(coverAuditApproval(assessment).approved).toBe(approved);
  });

  it("supplies provenance context without claiming definitive authenticity", () => {
    const prompt = buildCoverAuditPrompt(row);
    expect(prompt).toContain("Expected title: Example Book");
    expect(prompt).toContain("Stored cover publisher: Example Press");
    expect(prompt).toContain("Do not search or infer hidden provenance");
  });

  it("writes a review-only report and resumes audited images", async () => {
    const completeJson = vi.fn().mockResolvedValue({
      classification: "user_photo",
      confidence: 0.94,
      visual_evidence: "A hand and tabletop are visible around the book.",
      title_matches: true,
      author_matches: true,
      review_priority: "high",
    });
    const client: LlmJsonClient = {
      model: "claude-haiku-5-5",
      completeJson,
    };
    const checkpointName = `book-cover-audit-test-${process.pid}-${Date.now()}`;
    const options = {
      scope: "catalogue" as const,
      client,
      limit: 1,
      checkpointName,
      dependencies: {
        prepareImage: vi.fn().mockResolvedValue({
          bytes: image,
          contentHash: "downloaded-hash",
          width: 600,
          height: 900,
        }),
      },
    };
    const hardcoverRow: CatalogCoverRow = {
      ...row,
      book_cover_provider: "HARDCOVER",
    };

    try {
      const firstPath = await auditRows([hardcoverRow], options);
      const report = JSON.parse(readFileSync(firstPath, "utf8"));
      expect(report).toMatchObject({
        model: "claude-haiku-5-5",
        effort: "low",
        matched: 1,
        reused: 0,
        counts: { user_photo: 1 },
      });
      expect(report.reviewRequired).toHaveLength(1);
      const humanReport = readFileSync(
        firstPath.replace(/\.json$/, "-human.md"),
        "utf8",
      );
      expect(humanReport).toContain(
        "| Book | Author | ISBN-13 | Classification | Confidence | Review priority |",
      );
      expect(humanReport).toContain(
        "| [Example Book](https://covers.example/book.jpg) | Example Author |",
      );
      expect(completeJson).toHaveBeenCalledWith(
        expect.objectContaining({
          effort: "low",
          images: [{ bytes: image, mediaType: "image/jpeg" }],
        }),
      );

      const secondPath = await auditRows([hardcoverRow], options);
      const resumed = JSON.parse(readFileSync(secondPath, "utf8"));
      expect(resumed.reused).toBe(1);
      expect(completeJson).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(checkpointPath(checkpointName), { force: true });
      rmSync(
        checkpointPath(checkpointName).replace(/\.json$/, "-human.md"),
        { force: true },
      );
    }
  });

  it("records malformed model output as an explicit failure", async () => {
    const client: LlmJsonClient = {
      model: "claude-haiku-5-5",
      completeJson: vi.fn().mockResolvedValue({
        classification: "not-a-category",
      }),
    };
    const checkpointName = `book-cover-audit-invalid-${process.pid}-${Date.now()}`;
    try {
      const path = await auditRows([row], {
        scope: "catalogue",
        client,
        limit: 1,
        checkpointName,
        dependencies: {
          prepareImage: vi.fn().mockResolvedValue({
            bytes: image,
            contentHash: "downloaded-hash",
            width: 600,
            height: 900,
          }),
        },
      });
      const report = JSON.parse(readFileSync(path, "utf8"));
      expect(report.results[0]).toMatchObject({
        status: "failed",
        assessment: null,
      });
      expect(report.results[0].error).toMatch(/invalid JSON/);
      expect(report.reviewRequired).toHaveLength(1);
    } finally {
      rmSync(checkpointPath(checkpointName), { force: true });
      rmSync(
        checkpointPath(checkpointName).replace(/\.json$/, "-human.md"),
        { force: true },
      );
    }
  });

  it("rejects a non-image cover response before decoding", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response("<html>not an image</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      ),
    );
    await expect(prepareCoverImage(row.book_cover_url)).rejects.toThrow(
      /non-image content type/,
    );
  });
});
