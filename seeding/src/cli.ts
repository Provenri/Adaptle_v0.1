import { parseArgs } from "node:util";

import { enrichOpenLibrary } from "./steps/enrich-openlibrary.js";
import { enrichTmdb } from "./steps/enrich-tmdb.js";
import { fetchWikidata } from "./steps/fetch-wikidata.js";
import { generateHints } from "./steps/generate-hints.js";
import { generateThreads } from "./steps/generate-threads.js";
import { scheduleAndUpload } from "./steps/schedule-upload.js";
import { backfillAdaptations } from "./steps/backfill-adaptations.js";
import { preparePopularCatalogBatch } from "./steps/popular-catalog-batch.js";
import { backfillPopularCastAvatars } from "./steps/backfill-popular-cast-avatars.js";
import { backfillPremiseCast } from "./steps/backfill-premise-cast.js";
import { generateConnections, uploadConnections } from "./steps/generate-connections.js";
import { reshuffleSchedule } from "./steps/reshuffle-schedule.js";
import { rebalanceThreads } from "./steps/rebalance-threads.js";
import { backfillPremisePuzzles } from "./steps/backfill-story-premises.js";
import { expandCatalog } from "./steps/catalog-expansion.js";
import { buildHybridSchedule } from "./steps/hybrid-schedule.js";
import { generateScheduleThreads } from "./steps/generate-schedule-threads.js";
import {
  generateAdaptationComparisons,
  uploadApprovedAdaptationComparisons,
} from "./steps/adaptation-comparisons.js";
import { backfillGoogleBookCovers } from "./steps/backfill-google-book-covers.js";
import { backfillBookCoverPublishers } from "./steps/backfill-google-book-covers.js";
import { purgeIsbnDbCovers } from "./steps/purge-isbndb-covers.js";
import { auditBookCovers } from "./steps/audit-book-covers.js";
import { prepareProductionPromotion } from "./steps/prepare-production-promotion.js";
import { reviewCrossSourceCandidates } from "./steps/cross-source-candidates.js";
import { prepareApprovedCoverBatch } from "./steps/approved-cover-batch.js";
import { stageApprovedCrossSourceBatch } from "./steps/stage-cross-source-batch.js";
import { previewAmericanPrometheus } from "./steps/stage-american-prometheus.js";
import { stageOneApproved } from "./steps/stage-one-approved.js";
import { bootstrapProductionLaunch } from "./steps/bootstrap-production-launch.js";

const USAGE = `Adaptle seeding pipeline

Usage: npm run seed -- <step> [options]

Steps:
  fetch-wikidata        Query Wikidata for verified book-to-movie pairs (CC0)
  enrich-openlibrary    Add CC0 bibliographic facts + cover themes from Open Library
  enrich-tmdb           Add movie facts + lead characters from TMDB (needs TMDB_API_KEY)
  generate-hints        Generate setting/character hints via LLM (needs ANTHROPIC_API_KEY)
  generate-threads      Generate Round 6 common-thread pairs via LLM (needs ANTHROPIC_API_KEY)
  schedule-and-upload   Assign scheduled dates (5 books + 1 thread per day) and
                        upsert into Supabase (needs SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY)
  backfill-adaptations  Resolve missing catalog adaptations; dry-run by default
  popular-catalog-batch Prepare new popular adapted books + premise content
                        (needs ANTHROPIC_API_KEY); dry-run by default
  backfill-popular-cast-avatars Add TMDB portraits to current Popular books
                        (dry-run by default)
  backfill-premise-cast Show the cast playing the premise characters first, then
                        fill to three by TMDB billing
                        (dry-run by default)
  generate-connections  Pair every catalogue book with up to three Library Common
                        Threads per mode (BOOK and MOVIE) via LLM; dry-run by
                        default, --apply writes new connections directly
  upload-connections    Upload the connections from the last reviewed
                        generate-connections dry run
  backfill-book-covers  Try ISBNdb, Google Books, Open Library, then Hardcover covers
                        after Haiku visual verification (dry-run by default)
  purge-isbndb-covers   Remove ISBNdb-derived cover objects and catalogue URLs
                        (dry-run by default; requires --apply)
  backfill-cover-publishers
                        Backfill publisher attribution from the selected cover edition
  audit-book-covers     Audit stored covers with Haiku at low effort; report only
  reshuffle-schedule    Rebalance book dates while preserving bonus eligibility
  rebalance-threads     Move bonuses to prioritize prior book exposure
  backfill-premise-puzzles Generate tailored premise answers, two decoys + keyword hints; dry-run by default
  catalog-expansion     Expand fully playable adaptations toward a target; dry-run by default
  hybrid-schedule       Rebuild future days with 3 recent + 2 older; dry-run by default
  generate-schedule-threads Fill missing Common Threads in the future schedule manifest
  generate-adaptation-comparisons Draft spoiler-aware book/movie comparisons
  upload-adaptation-comparisons Upload only editorially approved comparison drafts
  prepare-production-promotion  Read-only production content/cover diff; never applies changes
  cross-source-candidates  Review a manual cross-source candidate JSON file; never writes to Supabase
  approved-cover-batch    Build a no-write staging manifest from human-approved cover entries
  stage-cross-source      Stage approved cross-source works unscheduled; requires --apply
  preview-american-prometheus  Generate a no-write American Prometheus premise preview
  stage-one-approved           Stage one human-approved candidate unscheduled
  bootstrap-production-launch  Replace production shared content with staging launch data
                              (dry-run by default; --apply required)

Options:
  --limit <n>           Max items to process (dev mode; default 500 for fetch-wikidata)
  --offset <n>          backfill-premise-cast: starting catalogue offset for a batch
  --catalogue           Backfill cast avatars across playable catalogue rows
  --libraries           Backfill cast avatars across all saved library books
  --target <n>          catalog-expansion: total adapted row target (default 1000)
  --target-covers <n>   backfill-book-covers: apply until n covers succeed
  --batch-size <n>       catalog-expansion: accepted rows per review batch (default 100)
  --count <n>           generate-threads: number of pairs to produce (default 50)
  --start-date <date>   schedule-and-upload: first puzzle date YYYY-MM-DD (default: tomorrow CET)
  --all-languages       fetch-wikidata: include non-English-language books
  --apply               Apply verified metadata/imports
  --refresh-decoys      backfill-premise-puzzles: review and replace existing decoys
  --refresh-covers      backfill-book-covers: revalidate existing cover URLs
  --recent-release      backfill-book-covers --catalogue: prioritize newest film release years
  --refresh-isbndb-originals
                        backfill-book-covers: replace ISBNdb covers with cached originals
  --open-library-only   backfill-book-covers: try only Open Library for rows without a cover
  --open-library-edition-isbn <isbn13>
                        backfill-book-covers: use one exact Open Library edition
                        for a refreshed catalogue cover (requires --catalogue,
                        --isbn, and --refresh-covers)
  --retry-source-failures
                        generate-adaptation-comparisons: retry remembered source failures
  --differences-only     generate/upload-adaptation-comparisons: enrich existing approved
                        comparisons without replacing their Which first? copy
  --comparisons-only     generate/upload-adaptation-comparisons: add base comparison copy
                        without generating, deleting, or uploading specific differences
  --isbn <isbn13>       Restrict metadata backfill to one ISBN-13
  --isbns <csv>         generate-adaptation-comparisons: restrict to an ISBN-13 list
  --one-sided           generate-connections: only fill a mode that is empty while the
                        other mode has a thread, using that thread as a hint
  --dry-run             Preview schedule-and-upload without writing to Supabase
  --candidates <path>   cross-source-candidates: JSON candidate review file
  --approval <path>     approved-cover-batch: cover approval JSON file
  --film-year-from <n>  popular-catalog-batch/catalog-expansion: minimum film release year
  --film-year-to <n>    popular-catalog-batch: maximum film release year
  --newest-first        popular-catalog-batch: rank genuinely absent works by release year, then popularity
  --end-date <date>     reshuffle-schedule: final puzzle date YYYY-MM-DD
  --seed <text>          Deterministic reshuffle seed
  --days <n>             hybrid-schedule: maximum future days to plan

Checkpoints are written to seeding/out/ and later steps read the previous
step's checkpoint, so each step is independently re-runnable.
`;

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      limit: { type: "string" },
      offset: { type: "string" },
      "target-covers": { type: "string" },
      target: { type: "string" },
      "batch-size": { type: "string" },
      days: { type: "string" },
      catalogue: { type: "boolean", default: false },
      libraries: { type: "boolean", default: false },
      count: { type: "string" },
      "start-date": { type: "string" },
      "all-languages": { type: "boolean", default: false },
      apply: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      candidates: { type: "string" },
      approval: { type: "string" },
      "refresh-decoys": { type: "boolean", default: false },
      "refresh-covers": { type: "boolean", default: false },
      "recent-release": { type: "boolean", default: false },
      "isbndb-only": { type: "boolean", default: false },
      "open-library-only": { type: "boolean", default: false },
      "open-library-edition-isbn": { type: "string" },
      "refresh-isbndb-originals": { type: "boolean", default: false },
      "retry-source-failures": { type: "boolean", default: false },
      "differences-only": { type: "boolean", default: false },
      "comparisons-only": { type: "boolean", default: false },
      "one-sided": { type: "boolean", default: false },
      isbn: { type: "string" },
      isbns: { type: "string" },
      "checkpoint-name": { type: "string" },
      "film-year-from": { type: "string" },
      "film-year-to": { type: "string" },
      "newest-first": { type: "boolean", default: false },
      "end-date": { type: "string" },
      seed: { type: "string" },
    },
  });

  const step = positionals[0];
  const limit = values.limit ? Number.parseInt(values.limit, 10) : undefined;
  if (values.limit && (!Number.isFinite(limit) || limit! <= 0)) {
    console.error("--limit must be a positive integer");
    process.exit(1);
  }
  const offset = values.offset ? Number.parseInt(values.offset, 10) : undefined;
  if (values.offset && (!Number.isFinite(offset) || offset! < 0)) {
    console.error("--offset must be a non-negative integer");
    process.exit(1);
  }
  const count = values.count ? Number.parseInt(values.count, 10) : undefined;
  const targetCovers = values["target-covers"]
    ? Number.parseInt(values["target-covers"], 10)
    : undefined;
  if (
    values["target-covers"] &&
    (!Number.isFinite(targetCovers) || targetCovers! <= 0)
  ) {
    console.error("--target-covers must be a positive integer");
    process.exit(1);
  }
  if (targetCovers !== undefined && !values.apply) {
    console.error("--target-covers requires --apply");
    process.exit(1);
  }
  const target = values.target ? Number.parseInt(values.target, 10) : 1_000;
  const batchSize = values["batch-size"]
    ? Number.parseInt(values["batch-size"], 10)
    : 100;
  if (values["differences-only"] && values["comparisons-only"]) {
    throw new Error("--differences-only and --comparisons-only cannot be combined.");
  }
  const dayLimit = values.days ? Number.parseInt(values.days, 10) : undefined;
  if (values.count && (!Number.isFinite(count) || count! <= 0)) {
    console.error("--count must be a positive integer");
    process.exit(1);
  }
  const filmYearFrom = values["film-year-from"]
    ? Number.parseInt(values["film-year-from"], 10)
    : undefined;
  const filmYearTo = values["film-year-to"]
    ? Number.parseInt(values["film-year-to"], 10)
    : undefined;
  if (
    (filmYearFrom !== undefined &&
      (!Number.isInteger(filmYearFrom) || filmYearFrom < 1800)) ||
    (filmYearTo !== undefined &&
      (!Number.isInteger(filmYearTo) || filmYearTo < 1800)) ||
    (filmYearFrom !== undefined &&
      filmYearTo !== undefined &&
      filmYearFrom > filmYearTo)
  ) {
    console.error("--film-year-from/to must be valid ordered years");
    process.exit(1);
  }

  switch (step) {
    case "fetch-wikidata":
      await fetchWikidata({
        limit: limit ?? 500,
        englishOnly: !values["all-languages"],
      });
      break;
    case "enrich-openlibrary":
      await enrichOpenLibrary({ limit });
      break;
    case "enrich-tmdb":
      await enrichTmdb({ limit });
      break;
    case "generate-hints":
      await generateHints({ limit });
      break;
    case "generate-threads":
      await generateThreads({ count: count ?? 50 });
      break;
    case "schedule-and-upload":
      await scheduleAndUpload({
        startDate: values["start-date"],
        dryRun: values["dry-run"],
      });
      break;
    case "backfill-adaptations":
      await backfillAdaptations({ apply: values.apply, limit });
      break;
    case "popular-catalog-batch":
      await preparePopularCatalogBatch({
        apply: values.apply,
        limit: limit ?? 50,
        newestFirst: values["newest-first"],
        filmYearFrom,
        filmYearTo,
      });
      break;
    case "backfill-popular-cast-avatars":
      await backfillPopularCastAvatars({
        apply: values.apply,
        limit,
        isbn13: values.isbn,
        isbn13s: values.isbns?.split(",").map((isbn13) => isbn13.trim()),
        catalogue: values.catalogue,
        libraries: values.libraries,
      });
      break;
    case "backfill-premise-cast":
      await backfillPremiseCast({
        apply: values.apply,
        limit,
        offset,
        isbn13: values.isbn,
        isbn13s: values.isbns?.split(",").map((isbn13) => isbn13.trim()),
      });
      break;
    case "generate-connections":
      await generateConnections({
        apply: values.apply,
        limit,
        isbn13s: values.isbn
          ? [values.isbn]
          : values.isbns?.split(",").map((isbn13) => isbn13.trim()),
        oneSided: values["one-sided"],
      });
      break;
    case "upload-connections":
      await uploadConnections();
      break;
    case "approved-cover-batch":
      if (!values.approval) {
        throw new Error("approved-cover-batch requires --approval <path>");
      }
      await prepareApprovedCoverBatch({ approvalPath: values.approval });
      break;
    case "stage-one-approved":
      if (!values.isbn) throw new Error("stage-one-approved requires --isbn <isbn13>");
      await stageOneApproved({ isbn13: values.isbn });
      break;
    case "bootstrap-production-launch":
      await bootstrapProductionLaunch({ apply: values.apply });
      console.log(
        values.apply
          ? "Production shared content bootstrap complete."
          : "Dry run complete; review first-launch-production-bootstrap.json.",
      );
      break;
    case "preview-american-prometheus":
      await previewAmericanPrometheus({ apply: values.apply });
      break;
    case "stage-cross-source":
      await stageApprovedCrossSourceBatch({ apply: values.apply });
      break;
    case "cross-source-candidates":
      if (!values.candidates) {
        throw new Error("cross-source-candidates requires --candidates <path>");
      }
      await reviewCrossSourceCandidates({ candidatesPath: values.candidates });
      break;
    case "prepare-production-promotion":
      await prepareProductionPromotion({ apply: values.apply });
      break;
    case "backfill-book-covers":
      await backfillGoogleBookCovers({
        apply: values.apply,
        limit,
        isbn13: values.isbn,
        libraries: values.libraries,
        catalogue: values.catalogue,
        refresh: values["refresh-covers"],
        recentRelease: values["recent-release"],
        isbnDbOnly: values["isbndb-only"],
        openLibraryOnly: values["open-library-only"],
        openLibraryEditionIsbn: values["open-library-edition-isbn"],
        refreshIsbnDbOriginals: values["refresh-isbndb-originals"],
        targetCovers,
      });
      break;
    case "purge-isbndb-covers":
      await purgeIsbnDbCovers({
        apply: values.apply,
        limit,
        isbn13: values.isbn,
      });
      break;
    case "backfill-cover-publishers":
      await backfillBookCoverPublishers({
        apply: values.apply,
        limit,
        isbn13: values.isbn,
      });
      break;
    case "audit-book-covers":
      await auditBookCovers({
        limit,
        isbn13: values.isbn,
        libraries: values.libraries,
      });
      break;
    case "reshuffle-schedule":
      if (!values["start-date"] || !values["end-date"]) {
        throw new Error(
          "reshuffle-schedule requires --start-date and --end-date",
        );
      }
      await reshuffleSchedule({
        startDate: values["start-date"],
        endDate: values["end-date"],
        seed: values.seed ?? "adaptle",
        apply: values.apply,
      });
      break;
    case "rebalance-threads":
      if (!values["start-date"] || !values["end-date"]) {
        throw new Error(
          "rebalance-threads requires --start-date and --end-date",
        );
      }
      await rebalanceThreads({
        startDate: values["start-date"],
        endDate: values["end-date"],
        apply: values.apply,
      });
      break;
    case "backfill-premise-puzzles":
    case "backfill-story-premises":
      await backfillPremisePuzzles({
        limit,
        apply: values.apply,
        refreshDecoys: values["refresh-decoys"],
        isbn13: values.isbn,
      });
      break;
    case "catalog-expansion":
      if (
        !Number.isInteger(target) ||
        target <= 0 ||
        !Number.isInteger(batchSize) ||
        batchSize <= 0
      ) {
        throw new Error("--target and --batch-size must be positive integers");
      }
      await expandCatalog({
        target,
        batchSize,
        filmYearFrom,
        apply: values.apply,
      });
      break;
    case "hybrid-schedule":
      if (
        dayLimit !== undefined &&
        (!Number.isInteger(dayLimit) || dayLimit <= 0)
      ) {
        throw new Error("--days must be a positive integer");
      }
      await buildHybridSchedule({
        seed: values.seed ?? "adaptle",
        days: dayLimit,
        apply: values.apply,
      });
      break;
    case "generate-schedule-threads":
      await generateScheduleThreads({ limit });
      break;
    case "generate-adaptation-comparisons":
      await generateAdaptationComparisons({
        limit,
        isbn13: values.isbn,
        isbn13s: values.isbns
          ? values.isbns.split(",").map((isbn13) => isbn13.trim()).filter(Boolean)
          : undefined,
        retrySourceFailures: values["retry-source-failures"],
        differencesOnly: values["differences-only"],
        checkpointName: values["checkpoint-name"],
        comparisonsOnly: values["comparisons-only"],
      });
      break;
    case "upload-adaptation-comparisons": {
      const result = await uploadApprovedAdaptationComparisons({
        apply: values.apply,
        differencesOnly: values["differences-only"],
        checkpointName: values["checkpoint-name"],
        comparisonsOnly: values["comparisons-only"],
      });
      console.log(`Uploaded ${result.uploaded}; skipped ${result.skipped} unapproved drafts.`);
      break;
    }
    default:
      console.log(USAGE);
      process.exit(step ? 1 : 0);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
