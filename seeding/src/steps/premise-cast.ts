import { z } from "zod";

import type { LlmJsonClient } from "../lib/llm.js";
import type { TmdbCastCandidate } from "../types.js";

export const PREMISE_CAST_SIZE = 3;
const MAX_CREDIT_CANDIDATES = 15;

type TmdbCredits = {
  credits?: {
    cast?: {
      name?: string;
      character?: string;
      order?: number;
      profile_path?: string | null;
      gender?: number;
    }[];
  };
};

export type PremiseCastMatch = {
  bookCharacter: string;
  creditIndex: number;
  /** The credit's character name as echoed by the model, used to verify the index. */
  creditCharacter?: string;
};

export type PremiseCast = {
  members: TmdbCastCandidate[];
  /** Book characters from the premise that were matched to a film credit, most central first. */
  matches: (PremiseCastMatch & { credit: TmdbCastCandidate })[];
  /** True when no premise character could be matched and billing order was used. */
  fallback: boolean;
};

/** Billed TMDB credits with a usable character name, one entry per actor. */
export function extractCreditCandidates(
  movie: TmdbCredits,
  max = MAX_CREDIT_CANDIDATES,
): TmdbCastCandidate[] {
  const seenActors = new Set<string>();
  return [...(movie.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .flatMap((member) => {
      const actor = member.name?.trim();
      const character = cleanCharacterName(member.character ?? "");
      if (!actor || !character || seenActors.has(actor)) return [];
      seenActors.add(actor);
      return [
        {
          actor,
          character,
          displayOrder: member.order ?? 999,
          gender: normalizeGender(member.gender),
          profilePath:
            typeof member.profile_path === "string" ? member.profile_path : null,
        },
      ];
    })
    .slice(0, max);
}

export const PREMISE_CAST_SYSTEM_PROMPT =
  "You identify which characters of a novel an approved, spoiler-free story premise is about, " +
  "and which film credit plays each of them. Use the premise and your knowledge of the novel's characters. " +
  "Never invent characters or credits, and do not reveal twists or endings.";

export const PREMISE_CAST_JSON_SCHEMA = {
  type: "object",
  properties: {
    characters: {
      type: "array",
      minItems: 0,
      maxItems: PREMISE_CAST_SIZE,
      items: {
        type: "object",
        properties: {
          book_character: { type: "string" },
          credit_index: { type: "integer" },
          credit_character: { type: "string" },
        },
        required: ["book_character", "credit_index", "credit_character"],
        additionalProperties: false,
      },
    },
  },
  required: ["characters"],
  additionalProperties: false,
} as const;

const PremiseCastResponseSchema = z.object({
  characters: z
    .array(
      z.object({
        book_character: z.string().trim().min(1).max(120),
        credit_index: z.number().int(),
        credit_character: z.string().trim().max(160),
      }),
    )
    .max(PREMISE_CAST_SIZE),
});

export function buildPremiseCastPrompt(
  bookTitle: string,
  author: string,
  premise: string,
  credits: readonly TmdbCastCandidate[],
): string {
  return `Novel: "${bookTitle}" by ${author}

Approved, spoiler-free premise:
${premise}

Film credit character names, in billing order:
${credits.map((credit, index) => `${index}: ${credit.character}`).join("\n")}

List up to ${PREMISE_CAST_SIZE} characters of the novel that this premise is about, most central first. Start with the character the premise follows (for example, the person described by "a young ..." or "a detective ..."), then the other characters the premise names or implies.
For each, give the novel's name for the character, the index of the film credit that plays them, and that credit's character name copied exactly. The film may rename characters. Use -1 and an empty credit name if no listed credit plays them.
Match characters, not billing: do not prefer a credit because it is billed higher. Return an empty list if you cannot identify the premise's characters.`;
}

export async function identifyPremiseCast(
  client: LlmJsonClient,
  book: { bookTitle: string; author: string; premise: string },
  credits: readonly TmdbCastCandidate[],
): Promise<PremiseCastMatch[]> {
  if (!credits.length) return [];
  const raw = await client.completeJson({
    system: PREMISE_CAST_SYSTEM_PROMPT,
    prompt: buildPremiseCastPrompt(book.bookTitle, book.author, book.premise, credits),
    schemaName: "premise_cast",
    jsonSchema: PREMISE_CAST_JSON_SCHEMA as unknown as Record<string, unknown>,
  });
  return PremiseCastResponseSchema.parse(raw).characters.map((character) => ({
    bookCharacter: character.book_character,
    creditIndex: character.credit_index,
    creditCharacter: character.credit_character,
  }));
}

/**
 * Orders cast with a predictable billing-first hybrid:
 * 1. Reserve slots for the first two TMDB-billed actors.
 * 2. Reserve the third slot for the strongest valid premise match.
 * 3. If fewer than three unique actors remain, fill from the next billed credit.
 *
 * A match is kept only when its credit index exists and either the echoed
 * credit name equals that credit (allowing characters renamed for the film)
 * or the credit shares a name token with the novel's character name.
 */
export function composePremiseCast(
  credits: readonly TmdbCastCandidate[],
  matches: readonly PremiseCastMatch[],
  size = PREMISE_CAST_SIZE,
): PremiseCast {
  const selected: TmdbCastCandidate[] = [];
  const accepted: PremiseCast["matches"] = [];
  const used = new Set<number>();
  if (size >= 1 && credits[0]) {
    used.add(0);
    selected.push(credits[0]);
  }
  if (size >= 2 && credits[1]) {
    used.add(1);
    selected.push(credits[1]);
  }

  for (const match of matches) {
    const credit = credits[match.creditIndex];
    if (
      !credit ||
      used.has(match.creditIndex) ||
      !(
        sameName(match.creditCharacter, credit.character) ||
        characterNamesCompatible(match.bookCharacter, credit.character)
      )
    ) {
      continue;
    }
    used.add(match.creditIndex);
    accepted.push({ ...match, credit });
    if (selected.length < size) selected.push(credit);
    if (selected.length === size) break;
  }
  for (const [index, credit] of credits.entries()) {
    if (selected.length === size) break;
    if (used.has(index)) continue;
    used.add(index);
    selected.push(credit);
  }
  return { members: selected, matches: accepted, fallback: accepted.length === 0 };
}

const NAME_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "and",
  "de",
  "la",
  "le",
  "von",
  "van",
  "mr",
  "mrs",
  "ms",
  "miss",
  "dr",
  "doctor",
  "sir",
  "lady",
  "lord",
  "captain",
  "capt",
  "young",
  "old",
  "older",
  "younger",
  "little",
]);

export function characterNamesCompatible(bookCharacter: string, creditCharacter: string): boolean {
  const bookTokens = nameTokens(bookCharacter);
  const creditTokens = new Set(nameTokens(creditCharacter));
  return bookTokens.some((token) => creditTokens.has(token));
}

function sameName(left: string | undefined, right: string): boolean {
  return !!left && left.trim().toLowerCase() === right.trim().toLowerCase();
}

function nameTokens(value: string): string[] {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !NAME_STOPWORDS.has(token));
}

export function cleanCharacterName(value: string): string {
  return value
    .replace(/\s*\((?:voice|uncredited|archive footage|singing voice)\)\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeGender(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3
    ? value
    : 0;
}
