import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { z } from "zod";

import { checkpointPath, writeCheckpoint } from "../lib/checkpoint.js";
import { requireEnv } from "../lib/env.js";
import { fetchJson, sleep } from "../lib/http.js";
import { createLlmClient, type LlmJsonClient } from "../lib/llm.js";

const PAGE_SIZE = 1_000;
const MAX_CATALOG_ROWS = 50_000;
const MAX_DOWNLOAD_BYTES = 5 * 1024 * 1024;
const MODEL_DELAY_MS = 250;
const MIN_CONFIDENCE_FOR_AUTO_CLEAR = 0.8;
export const MIN_SEEDED_COVER_CONFIDENCE = 0.8;

const CoverClassificationSchema = z.enum([
  "publisher_cover_candidate",
  "user_photo",
  "screenshot_or_composite",
  "other_non_cover",
  "placeholder_or_unreadable",
  "uncertain",
]);

const ReviewPrioritySchema = z.enum(["high", "medium", "low"]);

const CoverAuditAssessmentSchema = z
  .object({
    classification: CoverClassificationSchema,
    confidence: z.number().min(0).max(1),
    visual_evidence: z.string().trim().min(1),
    title_matches: z.boolean().nullable(),
    author_matches: z.boolean().nullable(),
    review_priority: ReviewPrioritySchema,
  })
  .strict();

export type CoverAuditAssessment = z.infer<typeof CoverAuditAssessmentSchema>;

export type BookCoverProvider = "GOOGLE_BOOKS" | "ISBNDB" | "OPEN_LIBRARY";

export type CatalogCoverRow = {
  isbn13: string;
  book_title: string;
  author: string;
  book_cover_url: string;
  book_cover_storage_path: string | null;
  book_cover_content_hash: string | null;
  book_cover_provider: BookCoverProvider | null;
  book_cover_publisher: string | null;
  book_cover_source_variant: string | null;
  google_books_source_isbn13: string | null;
  book_cover_fetched_at: string | null;
};

type StoredAuditResult = {
  key: string;
  isbn13: string;
  bookTitle: string;
  author: string;
  coverUrl: string;
  storagePath: string | null;
  sourceContentHash: string | null;
  downloadedContentHash: string | null;
  provider: CatalogCoverRow["book_cover_provider"];
  publisher: string | null;
  sourceVariant: string | null;
  sourceIsbn13: string | null;
  fetchedAt: string | null;
  status: "audited" | "failed";
  assessment: CoverAuditAssessment | null;
  error: string | null;
  auditedAt: string;
  model: string;
};

type CoverAuditReport = {
  version: 1;
  scope: "catalogue" | "libraries";
  model: string;
  effort: "low";
  createdAt: string;
  updatedAt: string;
  matched: number;
  reused: number;
  results: StoredAuditResult[];
  reviewRequired: StoredAuditResult[];
  counts: Record<string, number>;
};

const StoredAuditResultSchema = z.object({
  key: z.string(),
  isbn13: z.string(),
  bookTitle: z.string(),
  author: z.string(),
  coverUrl: z.string(),
  storagePath: z.string().nullable(),
  sourceContentHash: z.string().nullable(),
  downloadedContentHash: z.string().nullable(),
  provider: z.enum(["GOOGLE_BOOKS", "ISBNDB", "OPEN_LIBRARY"]).nullable(),
  publisher: z.string().nullable(),
  sourceVariant: z.string().nullable(),
  sourceIsbn13: z.string().nullable(),
  fetchedAt: z.string().nullable(),
  status: z.enum(["audited", "failed"]),
  assessment: CoverAuditAssessmentSchema.nullable(),
  error: z.string().nullable(),
  auditedAt: z.string(),
  model: z.string(),
});

const StoredAuditReportSchema = z.object({
  version: z.literal(1),
  scope: z.enum(["catalogue", "libraries"]),
  model: z.string(),
  effort: z.literal("low"),
  createdAt: z.string(),
  updatedAt: z.string(),
  matched: z.number(),
  reused: z.number(),
  results: z.array(StoredAuditResultSchema),
  reviewRequired: z.array(StoredAuditResultSchema),
  counts: z.record(z.string(), z.number()),
});

export const COVER_AUDIT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    classification: {
      type: "string",
      enum: CoverClassificationSchema.options,
    },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    visual_evidence: { type: "string" },
    title_matches: { type: ["boolean", "null"] },
    author_matches: { type: ["boolean", "null"] },
    review_priority: {
      type: "string",
      enum: ReviewPrioritySchema.options,
    },
  },
  required: [
    "classification",
    "confidence",
    "visual_evidence",
    "title_matches",
    "author_matches",
    "review_priority",
  ],
  additionalProperties: false,
};

const COVER_AUDIT_SYSTEM_PROMPT = `You audit book-cover images for a catalogue.
Classify the visible image; do not claim that it proves legal, publisher, or edition provenance.
Use publisher_cover_candidate only for a clean, intentional book-front cover design with no visible physical-book photograph or webpage/screenshot context.
Use user_photo when a physical book is photographed and its surroundings, hands, table, shelf, pages, glare, or camera perspective are visible.
Use screenshot_or_composite for retail screenshots, app/UI capture, collages, added text panels, or a cover embedded in another image.
Use other_non_cover for a distinct image such as a movie poster, illustration, portrait, logo, or unrelated picture that is not presented as a book cover.
Use placeholder_or_unreadable for blank/placeholder art, generic icons, or an image too degraded to classify.
Use uncertain when evidence is genuinely ambiguous.
Base title and author matches only on readable text. Be concise and factual.`;

export type PreparedImage = {
  bytes: Uint8Array;
  contentHash: string;
  width: number;
  height: number;
};

export async function auditBookCovers(options: {
  limit?: number;
  isbn13?: string;
  libraries?: boolean;
  client?: LlmJsonClient;
}): Promise<string> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const client = options.client ?? createLlmClient();
  const limit = Math.min(options.limit ?? 5_000, MAX_CATALOG_ROWS);
  const scope = options.libraries ? "libraries" : "catalogue";
  const rows = await readCoverRows(
    baseUrl,
    serviceKey,
    scope,
    limit,
    options.isbn13,
  );
  return auditRows(rows, { scope, client, limit });
}

export async function auditRows(
  rows: readonly CatalogCoverRow[],
  options: {
    scope: "catalogue" | "libraries";
    client: LlmJsonClient;
    limit: number;
    checkpointName?: string;
    dependencies?: {
      prepareImage?: (url: string) => Promise<PreparedImage>;
    };
  },
): Promise<string> {
  const checkpointName =
    options.checkpointName ??
    (options.scope === "catalogue"
      ? "book-cover-audit-catalogue"
      : "book-cover-audit-libraries");
  const previous = readExistingReport(checkpointName, options.scope);
  const previousByKey = new Map(
    previous?.results
      .filter((result) => result.status === "audited")
      .map((result) => [result.key, result] as const) ?? [],
  );
  const now = new Date().toISOString();
  const report: CoverAuditReport = {
    version: 1,
    scope: options.scope,
    model: options.client.model,
    effort: "low",
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    matched: rows.length,
    reused: 0,
    results: [],
    reviewRequired: [],
    counts: {},
  };

  for (const [index, row] of rows.entries()) {
    const key = auditKey(row);
    const existing = previousByKey.get(key);
    if (existing?.model === options.client.model) {
      report.results.push(existing);
      report.reused++;
      continue;
    }

    let image: PreparedImage | null = null;
    try {
      image = await (options.dependencies?.prepareImage ?? prepareCoverImage)(
        row.book_cover_url,
      );
      const assessment = await auditPreparedCover(options.client, row, image);
      report.results.push(
        buildResult(row, key, options.client.model, image, assessment, null),
      );
    } catch (error) {
      report.results.push(
        buildResult(
          row,
          key,
          options.client.model,
          image,
          null,
          coverAuditError(error),
        ),
      );
    }
    refreshDerivedReport(report);
    writeCheckpoint(checkpointName, report);
    if (index < rows.length - 1) await sleep(MODEL_DELAY_MS);
  }

  refreshDerivedReport(report);
  const outputPath = writeCheckpoint(checkpointName, report);
  const humanReportPath = writeHumanReadableReport(checkpointName, report);
  console.log(
    JSON.stringify(
      {
        scope: report.scope,
        matched: report.matched,
        audited: report.results.filter((result) => result.status === "audited")
          .length,
        reused: report.reused,
        failed: report.results.filter((result) => result.status === "failed")
          .length,
        reviewRequired: report.reviewRequired.length,
        counts: report.counts,
        model: report.model,
        effort: report.effort,
        report: outputPath,
        humanReport: humanReportPath,
      },
      null,
      2,
    ),
  );
  return outputPath;
}

export function buildCoverAuditPrompt(row: CatalogCoverRow): string {
  return [
    "Classify the attached image using the supplied catalogue facts.",
    `ISBN-13: ${row.isbn13}`,
    `Expected title: ${row.book_title}`,
    `Expected author: ${row.author}`,
    `Stored cover publisher: ${row.book_cover_publisher ?? "unknown"}`,
    `Stored cover provider: ${row.book_cover_provider ?? "unknown"}`,
    `Source ISBN-13: ${row.google_books_source_isbn13 ?? row.isbn13}`,
    "Do not search or infer hidden provenance. Report only what is visible and how directly it supports the classification.",
  ].join("\n");
}

export async function prepareCoverImage(url: string): Promise<PreparedImage> {
  const response = await fetch(url, {
    headers: { "User-Agent": "AdaptleCoverAudit/0.1" },
  });
  if (!response.ok) {
    throw new Error(`Cover download failed (HTTP ${response.status})`);
  }
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("Cover download exceeds the 5 MiB audit limit");
  }
  const contentType = response.headers.get("content-type");
  if (contentType && !contentType.startsWith("image/")) {
    throw new Error(`Cover URL returned non-image content type ${contentType}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("Cover download was empty");
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("Cover download exceeds the 5 MiB audit limit");
  }
  return prepareCoverBytes(bytes);
}

export async function prepareCoverBytes(
  bytes: Uint8Array,
): Promise<PreparedImage> {
  if (bytes.byteLength === 0) throw new Error("Cover download was empty");
  if (bytes.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error("Cover download exceeds the 5 MiB audit limit");
  }
  const contentHash = createHash("sha256").update(bytes).digest("hex");
  const source = sharp(bytes, {
    failOn: "error",
    limitInputPixels: 40_000_000,
  });
  const metadata = await source.metadata();
  if (!metadata.width || !metadata.height) {
    throw new Error("Cover image has no readable dimensions");
  }
  const prepared = await source
    .rotate()
    .resize(768, 1_152, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
  return {
    bytes: prepared,
    contentHash,
    width: metadata.width,
    height: metadata.height,
  };
}

export async function auditPreparedCover(
  client: LlmJsonClient,
  row: CatalogCoverRow,
  image: PreparedImage,
): Promise<CoverAuditAssessment> {
  const raw = await client.completeJson({
    system: COVER_AUDIT_SYSTEM_PROMPT,
    prompt: buildCoverAuditPrompt(row),
    schemaName: "book_cover_audit",
    jsonSchema: COVER_AUDIT_JSON_SCHEMA,
    effort: "low",
    images: [{ bytes: image.bytes, mediaType: "image/jpeg" }],
  });
  const parsed = CoverAuditAssessmentSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Cover audit returned invalid JSON: ${parsed.error.message}`);
  }
  return parsed.data;
}

export function coverAuditApproval(
  assessment: CoverAuditAssessment,
): { approved: true } | { approved: false; reason: string } {
  if (assessment.classification !== "publisher_cover_candidate") {
    return {
      approved: false,
      reason: `Visual classification is ${assessment.classification}`,
    };
  }
  if (assessment.confidence < MIN_SEEDED_COVER_CONFIDENCE) {
    return {
      approved: false,
      reason: `Visual confidence ${assessment.confidence.toFixed(2)} is below ${MIN_SEEDED_COVER_CONFIDENCE.toFixed(2)}`,
    };
  }
  if (assessment.title_matches === false) {
    return { approved: false, reason: "Expected title is not visible on the cover" };
  }
  if (assessment.author_matches === false) {
    return {
      approved: false,
      reason: "Expected author is not visible on the cover",
    };
  }
  if (assessment.review_priority !== "low") {
    return {
      approved: false,
      reason: `Visual review priority is ${assessment.review_priority}`,
    };
  }
  return { approved: true };
}

async function readCoverRows(
  baseUrl: string,
  serviceKey: string,
  scope: "catalogue" | "libraries",
  limit: number,
  isbn13?: string,
): Promise<CatalogCoverRow[]> {
  return scope === "libraries"
    ? readLibraryCoverRows(baseUrl, serviceKey, limit, isbn13)
    : readCatalogueCoverRows(baseUrl, serviceKey, limit, isbn13);
}

async function readCatalogueCoverRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
  isbn13?: string,
): Promise<CatalogCoverRow[]> {
  const rows: CatalogCoverRow[] = [];
  for (
    let offset = 0;
    offset < MAX_CATALOG_ROWS && rows.length < limit;
    offset += PAGE_SIZE
  ) {
    const page =
      (await fetchJson<CatalogCoverRow[]>(
        `${baseUrl}/rest/v1/catalog_items?select=${encodeURIComponent(coverSelect())}&book_cover_url=not.is.null${isbn13 ? `&isbn13=eq.${encodeURIComponent(isbn13)}` : ""}&order=isbn13.asc&limit=${Math.min(PAGE_SIZE, limit - rows.length)}&offset=${offset}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE || isbn13) break;
  }
  return rows.slice(0, limit);
}

async function readLibraryCoverRows(
  baseUrl: string,
  serviceKey: string,
  limit: number,
  isbn13?: string,
): Promise<CatalogCoverRow[]> {
  type LibraryRow = {
    isbn13: string;
    catalog_items:
      | Omit<CatalogCoverRow, "isbn13">
      | Omit<CatalogCoverRow, "isbn13">[]
      | null;
  };
  const byIsbn = new Map<string, CatalogCoverRow>();
  for (
    let offset = 0;
    offset < MAX_CATALOG_ROWS && byIsbn.size < limit;
    offset += PAGE_SIZE
  ) {
    const rows =
      (await fetchJson<LibraryRow[]>(
        `${baseUrl}/rest/v1/user_library?select=isbn13,catalog_items(${encodeURIComponent(coverSelect(false))})${isbn13 ? `&isbn13=eq.${encodeURIComponent(isbn13)}` : ""}&order=isbn13.asc&limit=${PAGE_SIZE}&offset=${offset}`,
        { headers: serviceHeaders(serviceKey) },
      )) ?? [];
    for (const row of rows) {
      const item = Array.isArray(row.catalog_items)
        ? row.catalog_items[0]
        : row.catalog_items;
      if (!item?.book_cover_url || (isbn13 && row.isbn13 !== isbn13)) continue;
      byIsbn.set(row.isbn13, { isbn13: row.isbn13, ...item });
      if (byIsbn.size >= limit) break;
    }
    if (rows.length < PAGE_SIZE || isbn13) break;
  }
  return [...byIsbn.values()].slice(0, limit);
}

function coverSelect(includeIsbn = true): string {
  return [
    ...(includeIsbn ? ["isbn13"] : []),
    "book_title",
    "author",
    "book_cover_url",
    "book_cover_storage_path",
    "book_cover_content_hash",
    "book_cover_provider",
    "book_cover_publisher",
    "book_cover_source_variant",
    "google_books_source_isbn13",
    "book_cover_fetched_at",
  ].join(",");
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}

function buildResult(
  row: CatalogCoverRow,
  key: string,
  model: string,
  image: PreparedImage | null,
  assessment: CoverAuditAssessment | null,
  error: string | null,
): StoredAuditResult {
  return {
    key,
    isbn13: row.isbn13,
    bookTitle: row.book_title,
    author: row.author,
    coverUrl: row.book_cover_url,
    storagePath: row.book_cover_storage_path,
    sourceContentHash: row.book_cover_content_hash,
    downloadedContentHash: image?.contentHash ?? null,
    provider: row.book_cover_provider,
    publisher: row.book_cover_publisher,
    sourceVariant: row.book_cover_source_variant,
    sourceIsbn13: row.google_books_source_isbn13,
    fetchedAt: row.book_cover_fetched_at,
    status: assessment ? "audited" : "failed",
    assessment,
    error,
    auditedAt: new Date().toISOString(),
    model,
  };
}

function auditKey(row: CatalogCoverRow): string {
  return [
    row.isbn13,
    row.book_cover_url,
    row.book_cover_content_hash ?? "",
    row.book_cover_fetched_at ?? "",
  ].join("|");
}

function needsReview(result: StoredAuditResult): boolean {
  if (result.status === "failed" || !result.assessment) return true;
  return (
    result.assessment.classification !== "publisher_cover_candidate" ||
    result.assessment.confidence < MIN_CONFIDENCE_FOR_AUTO_CLEAR ||
    result.assessment.review_priority !== "low"
  );
}

function refreshDerivedReport(report: CoverAuditReport): void {
  report.updatedAt = new Date().toISOString();
  report.reviewRequired = report.results.filter(needsReview);
  report.counts = report.results.reduce<Record<string, number>>(
    (counts, result) => {
      const classification =
        result.assessment?.classification ?? "failed";
      counts[classification] = (counts[classification] ?? 0) + 1;
      return counts;
    },
    {},
  );
}

function readExistingReport(
  checkpointName: string,
  scope: "catalogue" | "libraries",
): CoverAuditReport | null {
  const path = checkpointPath(checkpointName);
  if (!existsSync(path)) return null;
  const parsed = StoredAuditReportSchema.safeParse(
    JSON.parse(readFileSync(path, "utf8")),
  );
  if (!parsed.success || parsed.data.scope !== scope) {
    throw new Error(
      `Existing cover audit checkpoint at ${path} is invalid or belongs to a different scope.`,
    );
  }
  return parsed.data;
}

function coverAuditError(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown cover audit failure";
  if (error.message.startsWith("Cover audit returned invalid JSON:")) {
    return error.message;
  }
  if (error.message.startsWith("Cover ")) return error.message;
  if (error.message.includes("LLM refused")) return "LLM refused the cover audit";
  if (error.message.includes("LLM returned")) return error.message;
  const requestStatus = error.message.match(/HTTP (\d{3})/)?.[1];
  if (requestStatus || error.message.includes("Failed after")) {
    return requestStatus
      ? `LLM cover request failed (HTTP ${requestStatus})`
      : "LLM cover request failed after retries";
  }
  return "Cover audit processing failed";
}

function writeHumanReadableReport(
  checkpointName: string,
  report: CoverAuditReport,
): string {
  const path = checkpointPath(checkpointName).replace(/\.json$/, "-human.md");
  const heading = [
    "# Book cover audit",
    "",
    `- Scope: ${report.scope}`,
    `- Model: ${report.model} (effort: ${report.effort})`,
    `- Updated: ${report.updatedAt}`,
    `- Matched: ${report.matched}`,
    `- Reused from checkpoint: ${report.reused}`,
    `- Needs human review: ${report.reviewRequired.length}`,
    "",
  ];
  const counts = Object.entries(report.counts)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([classification, count]) => `- ${classification}: ${count}`);
  const rows = report.results.map((result) => {
    const assessment = result.assessment;
    return [
      `[${escapeTableCell(result.bookTitle)}](${escapeLinkTarget(result.coverUrl)})`,
      escapeTableCell(result.author),
      escapeTableCell(result.isbn13),
      escapeTableCell(assessment?.classification ?? "failed"),
      assessment ? assessment.confidence.toFixed(2) : "—",
      escapeTableCell(assessment?.review_priority ?? "high"),
      formatBoolean(assessment?.title_matches),
      formatBoolean(assessment?.author_matches),
      escapeTableCell(result.provider ?? "unknown"),
      escapeTableCell(result.publisher ?? "unknown"),
      escapeTableCell(result.error ?? assessment?.visual_evidence ?? "No evidence"),
    ].join(" | ");
  });
  const content = [
    ...heading,
    ...(counts.length ? ["## Classification counts", "", ...counts, ""] : []),
    "| Book | Author | ISBN-13 | Classification | Confidence | Review priority | Title matches | Author matches | Provider | Publisher | Visual evidence / error |",
    "| --- | --- | --- | --- | ---: | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => `| ${row} |`),
    "",
  ].join("\n");
  writeFileSync(path, content, "utf8");
  return path;
}

function formatBoolean(value: boolean | null | undefined): string {
  if (value === null || value === undefined) return "unknown";
  return value ? "yes" : "no";
}

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

function escapeLinkTarget(value: string): string {
  return value.replace(/\(/g, "%28").replace(/\)/g, "%29");
}
