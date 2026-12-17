import { describe, expect, it } from "@effect/vitest";
import { parseDecorations, parseGitLogOutput, parseGitPorcelainStatus } from "./GitTree.ts";

describe("GitTree parsers", () => {
  it("parses porcelain v1 status with branch, tracking, staged, unstaged, and untracked files", () => {
    const stdout = [
      "## main...origin/main [ahead 2, behind 1]",
      "M  src/staged.ts",
      " M src/unstaged.ts",
      "MM src/both.ts",
      "?? src/new.ts",
      "R  src/renamed.ts",
      "src/original.ts",
      "",
    ].join("\0");

    const parsed = parseGitPorcelainStatus(stdout);
    expect(parsed.currentBranch).toBe("main");
    expect(parsed.isDetached).toBe(false);
    expect(parsed.ahead).toBe(2);
    expect(parsed.behind).toBe(1);
    expect(parsed.stagedCount).toBe(3);
    expect(parsed.unstagedCount).toBe(2);
    expect(parsed.untrackedCount).toBe(1);
    expect(parsed.conflictedCount).toBe(0);
    expect(parsed.workingFiles).toEqual([
      { path: "src/staged.ts", status: "modified", staged: true },
      { path: "src/unstaged.ts", status: "modified", staged: false },
      { path: "src/both.ts", status: "modified", staged: true },
      { path: "src/both.ts", status: "modified", staged: false },
      { path: "src/new.ts", status: "untracked", staged: false },
      { path: "src/renamed.ts", status: "renamed", staged: true },
    ]);
  });

  it("parses commit decorations into typed refs", () => {
    const refs = parseDecorations(
      "HEAD -> refs/heads/main, tag: refs/tags/v1.0.0, refs/remotes/origin/main, refs/remotes/origin/HEAD, refs/heads/feat/tree",
      "main",
    );
    expect(refs).toEqual([
      { name: "main", kind: "head", isCurrent: true },
      { name: "v1.0.0", kind: "tag", isCurrent: false },
      { name: "origin/main", kind: "remote", isCurrent: false },
      { name: "feat/tree", kind: "branch", isCurrent: false },
    ]);
  });

  it("parses git log records with parents and decorations", () => {
    const stdout = [
      [
        "aaaa1111bbbb2222cccc3333dddd4444eeee5555",
        "1111aaaa2222bbbb3333cccc4444dddd5555eeee 9999000088887777666655554444333322221111",
        "Merge branch 'feat' into main",
        "Ada Lovelace",
        "2026-12-17T01:00:00Z",
        "HEAD -> refs/heads/main",
      ].join("\x1f"),
      "",
    ].join("\x1e");

    const commits = parseGitLogOutput(stdout, "main");
    expect(commits).toEqual([
      {
        hash: "aaaa1111bbbb2222cccc3333dddd4444eeee5555",
        shortHash: "aaaa111",
        parents: [
          "1111aaaa2222bbbb3333cccc4444dddd5555eeee",
          "9999000088887777666655554444333322221111",
        ],
        subject: "Merge branch 'feat' into main",
        authorName: "Ada Lovelace",
        authoredAt: "2026-12-17T01:00:00Z",
        refs: [{ name: "main", kind: "head", isCurrent: true }],
      },
    ]);
  });
});
