import { z } from "zod";

import type { LlmJsonClient } from "../lib/llm.js";
import type { TmdbCastCandidate } from "../types.js";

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

const CandidateScoreSchema = z.object({
  candidate_index: z.number().int().nonnegative(),
  relevance: z.number().int().min(0).max(3),
  reason: z.string().min(1).max(500),
});

const RankingResponseSchema = z.object({
  scores: z.array(CandidateScoreSchema).min(1).max(5),
});

export type ThirdCastRanking = z.infer<typeof CandidateScoreSchema>;

export function extractThirdCastCandidates(
  movie: TmdbCredits,
  expectedActors: readonly string[],
  expectedCharacters: readonly string[],
): {
  candidates: TmdbCastCandidate[];
  existingGenders: number[];
} | null {
  if (expectedActors.length !== 2 || expectedCharacters.length !== 2) return null;
  const cast = [...(movie.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .flatMap((member) => {
      const actor = member.name?.trim();
      const character = cleanCharacterName(member.character ?? "");
      return actor && character
        ? [
            {
              actor,
              character,
              displayOrder: member.order ?? 999,
              gender: normalizeGender(member.gender),
              profilePath:
                typeof member.profile_path === "string"
                  ? member.profile_path
                  : null,
            },
          ]
        : [];
    });
  if (
    cast.length < 2 ||
    cast.slice(0, 2).some(
      (member, index) =>
        member.actor !== expectedActors[index] ||
        member.character !== expectedCharacters[index],
    )
  ) {
    return null;
  }
  const existingNames = new Set(expectedActors);
  return {
    existingGenders: cast.slice(0, 2).map((member) => member.gender),
    candidates: cast
      .slice(2)
      .filter((member) => !existingNames.has(member.actor))
      .slice(0, 5),
  };
}

export const THIRD_CAST_SYSTEM_PROMPT =
  "You rank factual screen-credit candidates by relevance to an approved spoiler-free story premise. " +
  "Use only the supplied premise and candidate character credits. " +
  "Do not invent plot details, infer actor identity, or reveal twists.";

export const THIRD_CAST_JSON_SCHEMA = {
  type: "object",
  properties: {
    scores: {
      type: "array",
      minItems: 1,
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          candidate_index: { type: "integer" },
          relevance: { type: "integer" },
          reason: { type: "string", maxLength: 180 },
        },
        required: ["candidate_index", "relevance", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["scores"],
  additionalProperties: false,
} as const;

export function buildThirdCastPrompt(
  premise: string,
  candidates: readonly TmdbCastCandidate[],
): string {
  return `Approved, spoiler-free premise:
${premise}

Rank these later TMDB display-order candidates from 3 (most central to the premise) to 0 (not meaningfully relevant):
${candidates
  .map(
    (candidate, index) =>
      `${index}: actor="${candidate.actor}", character="${candidate.character}", TMDB display order=${candidate.displayOrder}`,
  )
  .join("\n")}

Judge relevance from the supplied character credit and premise only. Do not use actor fame, marketing prominence, assumed gender, screen time, or external knowledge. Return exactly one score for every candidate index.`;
}

export async function rankThirdCastCandidates(
  premise: string,
  candidates: readonly TmdbCastCandidate[],
  client: LlmJsonClient,
): Promise<ThirdCastRanking[]> {
  const raw = await client.completeJson({
    system: THIRD_CAST_SYSTEM_PROMPT,
    prompt: buildThirdCastPrompt(premise, candidates),
    schemaName: "third_cast_relevance",
    jsonSchema: THIRD_CAST_JSON_SCHEMA as unknown as Record<string, unknown>,
  });
  const ranking = RankingResponseSchema.parse(raw);
  const indexes = ranking.scores.map((score) => score.candidate_index).sort();
  const expected = candidates.map((_, index) => index);
  if (
    indexes.length !== candidates.length ||
    indexes.some((index, position) => index !== expected[position])
  ) {
    throw new Error("Third-cast ranking must score every candidate exactly once.");
  }
  return ranking.scores;
}

export function selectThirdCastCandidate(
  candidates: readonly TmdbCastCandidate[],
  scores: readonly ThirdCastRanking[],
  existingGenders: readonly number[],
): { candidate: TmdbCastCandidate; score: ThirdCastRanking } | null {
  if (!candidates.length || scores.length !== candidates.length) return null;
  const byIndex = new Map(
    scores.map((score) => [score.candidate_index, score] as const),
  );
  const ranked = candidates.map((candidate, index) => ({
    candidate,
    score: byIndex.get(index),
  }));
  if (ranked.some((entry) => !entry.score)) {
    throw new Error("Third-cast ranking is missing a candidate.");
  }

  const maxRelevance = Math.max(...ranked.map((entry) => entry.score!.relevance));
  if (maxRelevance < 2) return null;
  const top = ranked.filter((entry) => entry.score!.relevance === maxRelevance);
  const sharedExistingGender =
    existingGenders.length >= 2 &&
    existingGenders[0] !== 0 &&
    existingGenders.every((gender) => gender === existingGenders[0])
      ? existingGenders[0]
      : null;
  const differentGender = sharedExistingGender
    ? top.filter(
        (entry) =>
          entry.candidate.gender !== 0 &&
          entry.candidate.gender !== sharedExistingGender,
      )
    : [];
  const tiePool = differentGender.length ? differentGender : top;
  tiePool.sort(
    (a, b) =>
      a.candidate.displayOrder - b.candidate.displayOrder ||
      a.candidate.actor.localeCompare(b.candidate.actor),
  );
  return {
    candidate: tiePool[0]!.candidate,
    score: tiePool[0]!.score!,
  };
}

function cleanCharacterName(value: string): string {
  return value
    .replace(
      /\s*\((?:voice|uncredited|archive footage|singing voice)\)\s*/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeGender(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3
    ? value
    : 0;
}
