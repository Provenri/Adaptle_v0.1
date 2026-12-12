import { requireEnv } from "../lib/env.js";
import { fetchJson } from "../lib/http.js";

type IsbnDbCoverRow = {
  isbn13: string;
  book_cover_storage_path: string | null;
  book_cover_url: string | null;
};

export async function purgeIsbnDbCovers(options: {
  apply: boolean;
  limit?: number;
  isbn13?: string;
}): Promise<void> {
  const baseUrl = requireEnv("SUPABASE_URL").replace(/\/$/, "");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  const limit = Math.min(options.limit ?? 5_000, 50_000);
  const filter = options.isbn13
    ? `&isbn13=eq.${encodeURIComponent(options.isbn13)}`
    : "";
  const rows =
    (await fetchJson<IsbnDbCoverRow[]>(
      `${baseUrl}/rest/v1/catalog_items?select=isbn13,book_cover_storage_path,book_cover_url&book_cover_provider=eq.ISBNDB&order=isbn13.asc&limit=${limit}${filter}`,
      { headers: serviceHeaders(serviceKey) },
    )) ?? [];
  const report = {
    matched: rows.length,
    storageDeleted: [] as string[],
    rowsCleared: [] as string[],
    failed: [] as { isbn13: string; error: string }[],
    applied: options.apply,
  };

  for (const row of rows) {
    try {
      if (options.apply) {
        if (row.book_cover_storage_path) {
          await deleteStoredCover(
            baseUrl,
            serviceKey,
            row.book_cover_storage_path,
          );
          report.storageDeleted.push(row.isbn13);
        }
        await clearIsbnDbCover(baseUrl, serviceKey, row);
        report.rowsCleared.push(row.isbn13);
      }
    } catch (error) {
      report.failed.push({
        isbn13: row.isbn13,
        error: error instanceof Error ? "ISBNdb cover purge failed" : "Unknown purge error",
      });
    }
  }

  console.log(JSON.stringify(report, null, 2));
}

async function deleteStoredCover(
  baseUrl: string,
  serviceKey: string,
  path: string,
): Promise<void> {
  const response = await fetch(
    `${baseUrl}/storage/v1/object/book-covers/${encodeObjectPath(path)}`,
    {
      method: "DELETE",
      headers: serviceHeaders(serviceKey),
    },
  );
  if (response.ok || response.status === 404) return;
  throw new Error(`Storage deletion failed (${response.status})`);
}

async function clearIsbnDbCover(
  baseUrl: string,
  serviceKey: string,
  row: IsbnDbCoverRow,
): Promise<void> {
  const storageFilter = row.book_cover_storage_path
    ? `&book_cover_storage_path=eq.${encodeURIComponent(row.book_cover_storage_path)}`
    : "&book_cover_storage_path=is.null";
  await fetchJson(
    `${baseUrl}/rest/v1/catalog_items?isbn13=eq.${encodeURIComponent(row.isbn13)}&book_cover_provider=eq.ISBNDB${storageFilter}`,
    {
      method: "PATCH",
      headers: {
        ...serviceHeaders(serviceKey),
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: {
        book_cover_url: null,
        book_cover_storage_path: null,
        book_cover_content_hash: null,
        book_cover_byte_size: null,
        book_cover_width: null,
        book_cover_height: null,
        book_cover_source_variant: null,
        book_cover_fetched_at: null,
        book_cover_provider: null,
        book_cover_checked_at: null,
        google_books_cover_url: null,
        google_books_cover_variant: null,
        google_books_cover_width: null,
        google_books_cover_height: null,
        google_books_cover_validated_at: null,
      },
    },
  );
}

export function encodeObjectPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };
}
