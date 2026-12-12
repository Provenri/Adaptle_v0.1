import { describe, expect, it, vi } from "vitest";

import {
  buildPremiseCastPrompt,
  characterNamesCompatible,
  composePremiseCast,
  extractCreditCandidates,
  identifyPremiseCast,
} from "../steps/premise-cast.js";

const bloodbrothers = {
  credits: {
    cast: [
      { name: "Paul Sorvino", character: "Chubby De Coco", order: 0, gender: 2, profile_path: "/ps.jpg" },
      { name: "Tony Lo Bianco", character: "Tommy De Coco", order: 1, gender: 2, profile_path: "/tlb.jpg" },
      { name: "Richard Gere", character: "Stony De Coco", order: 2, gender: 2, profile_path: "/rg.jpg" },
      { name: "Lelia Goldoni", character: "Maria", order: 3, gender: 1, profile_path: null },
      { name: "Uncredited Extra", character: "", order: 4, gender: 0 },
    ],
  },
};
const premise =
  "A young Bronx construction worker must balance his growing family with the demands of his tight-knit working-class brotherhood.";

describe("premise cast", () => {
  it("shows the premise characters first and fills the rest by billing order", async () => {
    const credits = extractCreditCandidates(bloodbrothers);
    const completeJson = vi.fn().mockResolvedValue({
      characters: [
        { book_character: "Stony De Coco", credit_index: 2, credit_character: "Stony De Coco" },
        { book_character: "Tommy De Coco", credit_index: 1, credit_character: "Tommy De Coco" },
      ],
    });

    const matches = await identifyPremiseCast(
      { model: "test", completeJson },
      { bookTitle: "Bloodbrothers", author: "Richard Price", premise },
      credits,
    );
    const cast = composePremiseCast(credits, matches);

    expect(cast.members.map((member) => `${member.actor} as ${member.character}`)).toEqual([
      "Richard Gere as Stony De Coco",
      "Tony Lo Bianco as Tommy De Coco",
      "Paul Sorvino as Chubby De Coco",
    ]);
    expect(cast.fallback).toBe(false);
    expect(cast.members[0]).toMatchObject({ gender: 2, profilePath: "/rg.jpg" });
  });

  it("sends the premise and credit character names but not actor names", () => {
    const prompt = buildPremiseCastPrompt(
      "Bloodbrothers",
      "Richard Price",
      premise,
      extractCreditCandidates(bloodbrothers),
    );

    expect(prompt).toContain(premise);
    expect(prompt).toContain("2: Stony De Coco");
    expect(prompt).not.toContain("Richard Gere");
  });

  it("ignores out-of-range, duplicate, or name-mismatched credit indexes", () => {
    const credits = extractCreditCandidates(bloodbrothers);
    const cast = composePremiseCast(credits, [
      { bookCharacter: "Stony", creditIndex: 9 },
      { bookCharacter: "Annette", creditIndex: 3, creditCharacter: "Annette" },
      { bookCharacter: "Maria", creditIndex: 3 },
      { bookCharacter: "Maria", creditIndex: 3 },
    ]);

    expect(cast.matches.map((match) => match.credit.character)).toEqual(["Maria"]);
    expect(cast.members.map((member) => member.character)).toEqual([
      "Maria",
      "Chubby De Coco",
      "Tommy De Coco",
    ]);
  });

  it("accepts a character renamed for the film when the credit name is echoed", () => {
    const cast = composePremiseCast(extractCreditCandidates(bloodbrothers), [
      { bookCharacter: "Albinus", creditIndex: 2, creditCharacter: "Stony De Coco" },
    ]);

    expect(cast.members[0]?.actor).toBe("Richard Gere");
    expect(cast.fallback).toBe(false);
  });

  it("falls back to billing order and flags it when no premise character matches", () => {
    const cast = composePremiseCast(extractCreditCandidates(bloodbrothers), []);

    expect(cast.fallback).toBe(true);
    expect(cast.members.map((member) => member.actor)).toEqual([
      "Paul Sorvino",
      "Tony Lo Bianco",
      "Richard Gere",
    ]);
  });

  it("matches book and film spellings that share a name, ignoring titles", () => {
    expect(characterNamesCompatible("Hannibal Lecter", "Dr. Hannibal Lecktor")).toBe(true);
    expect(characterNamesCompatible("Dr. Lecter", "Dr. Chilton")).toBe(false);
    expect(characterNamesCompatible("Stony", "Stony De Coco")).toBe(true);
  });
});
