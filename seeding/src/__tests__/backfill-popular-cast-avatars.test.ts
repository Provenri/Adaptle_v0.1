import { describe, expect, it } from "vitest";

import { extractPopularProfilePaths } from "../steps/backfill-popular-cast-avatars.js";

describe("extractPopularProfilePaths", () => {
  it("returns ordered TMDB profile paths for the existing approved leads", () => {
    const movie = {
      credits: {
        cast: [
          {
            name: "Sean Young",
            character: "Rachael",
            order: 1,
            profile_path: "/sean.jpg",
          },
          {
            name: "Harrison Ford",
            character: "Rick Deckard",
            order: 0,
            profile_path: "/harrison.jpg",
          },
        ],
      },
    };

    expect(
      extractPopularProfilePaths(
        movie,
        ["Harrison Ford", "Sean Young"],
        ["Rick Deckard", "Rachael"],
      ),
    ).toEqual(["/harrison.jpg", "/sean.jpg"]);
  });

  it("preserves a null placeholder when one lead has no portrait", () => {
    expect(
      extractPopularProfilePaths(
        {
          credits: {
            cast: [
              {
                name: "Harrison Ford",
                character: "Rick Deckard (voice)",
                order: 0,
              },
              {
                name: "Sean Young",
                character: "Rachael",
                order: 1,
                profile_path: "/sean.jpg",
              },
            ],
          },
        },
        ["Harrison Ford", "Sean Young"],
        ["Rick Deckard", "Rachael"],
      ),
    ).toEqual([null, "/sean.jpg"]);
  });

  it("rejects changed credits instead of mislabeling portraits", () => {
    expect(
      extractPopularProfilePaths(
        {
          credits: {
            cast: [
              { name: "Different Actor", character: "Rick Deckard", order: 0 },
              { name: "Sean Young", character: "Rachael", order: 1 },
            ],
          },
        },
        ["Harrison Ford", "Sean Young"],
        ["Rick Deckard", "Rachael"],
      ),
    ).toBeNull();
  });
});
