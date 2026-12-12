import { describe, expect, it } from "vitest";

import { encodeObjectPath } from "../steps/purge-isbndb-covers.js";

describe("ISBNdb cover purge", () => {
  it("encodes each object-path segment without losing directory separators", () => {
    expect(encodeObjectPath("9780000000001/edition 1-abc.webp")).toBe(
      "9780000000001/edition%201-abc.webp",
    );
  });
});
