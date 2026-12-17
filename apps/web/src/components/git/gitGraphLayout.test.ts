import type { GitTreeCommit } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import { computeGitGraphLayout } from "./gitGraphLayout";

function makeCommit(hash: string, parents: Array<string>): GitTreeCommit {
  return {
    hash,
    shortHash: hash.slice(0, 7),
    parents,
    subject: `Commit ${hash}`,
    authorName: "Test",
    authoredAt: "2026-12-17T00:00:00Z",
    refs: [],
  };
}

describe("computeGitGraphLayout", () => {
  it("assigns lanes and merge edges for branching and merging history", () => {
    // Topological order: c4 (merge c3 + c2) -> c3 -> c2 -> c1
    const commits = [
      makeCommit("c4", ["c3", "c2"]),
      makeCommit("c3", ["c1"]),
      makeCommit("c2", ["c1"]),
      makeCommit("c1", []),
    ];

    const layout = computeGitGraphLayout(commits);
    expect(layout.laneCount).toBe(2);
    expect(layout.rows.map((row) => ({ hash: row.commit.hash, lane: row.lane }))).toEqual([
      { hash: "c4", lane: 0 },
      { hash: "c3", lane: 0 },
      { hash: "c2", lane: 1 },
      { hash: "c1", lane: 0 },
    ]);
    expect(layout.rows[0]?.isMerge).toBe(true);
    expect(layout.rows[0]?.outgoingEdges).toEqual([
      { fromLane: 0, toLane: 0, colorLane: 0 },
      { fromLane: 0, toLane: 1, colorLane: 1 },
    ]);
    expect(layout.rows[2]?.outgoingEdges).toEqual([{ fromLane: 1, toLane: 0, colorLane: 1 }]);
  });
});
