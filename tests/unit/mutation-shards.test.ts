import { describe, expect, it } from "vitest";
import {
  MUTATION_SHARDS,
  matchingFiles,
  shardsByFile,
} from "../../scripts/mutation-shards.mjs";

describe("the nightly mutation jobs' shares (scripts/mutation-shards.mjs)", () => {
  it("give every source file to exactly one job", () => {
    const notExactlyOne = [...shardsByFile()].filter(
      ([, shards]) => shards.length !== 1
    );

    expect(notExactlyOne).toEqual([]);
  });

  it("leave no job empty", () => {
    for (const [shard, patterns] of Object.entries(MUTATION_SHARDS)) {
      expect(matchingFiles(patterns), shard).not.toHaveLength(0);
    }
  });
});
