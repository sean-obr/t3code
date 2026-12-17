import {
  type GitTreeBranch,
  type GitTreeCommit,
  type GitTreeInput,
  type GitTreeRef,
  type GitTreeStatus,
  type GitTreeWorkingFile,
  type GitTreeWorkingFileStatus,
} from "@t3tools/contracts";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const DEFAULT_COMMIT_LIMIT = 80;
const MAX_COMMIT_LIMIT = 300;
const MAX_WORKING_FILES = 200;
const GIT_TIMEOUT = Duration.seconds(5);

function emptyGitTreeStatus(): GitTreeStatus {
  return {
    isGitRepo: false,
    repoRoot: null,
    repoName: null,
    currentBranch: null,
    headHash: null,
    isDetached: false,
    ahead: 0,
    behind: 0,
    commits: [],
    hasMore: false,
    workingFiles: [],
    stagedCount: 0,
    unstagedCount: 0,
    untrackedCount: 0,
    conflictedCount: 0,
    branches: [],
  };
}

function mapPorcelainCode(code: string): GitTreeWorkingFileStatus {
  switch (code) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "C":
      return "copied";
    case "U":
      return "conflicted";
    case "?":
      return "untracked";
    default:
      return "modified";
  }
}

interface ParsedStatus {
  currentBranch: string | null;
  isDetached: boolean;
  ahead: number;
  behind: number;
  workingFiles: Array<GitTreeWorkingFile>;
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  conflictedCount: number;
}

export function parseGitPorcelainStatus(stdout: string): ParsedStatus {
  const tokens = stdout.split("\0");
  let currentBranch: string | null = null;
  let isDetached = false;
  let ahead = 0;
  let behind = 0;
  const workingFiles: Array<GitTreeWorkingFile> = [];
  let stagedCount = 0;
  let unstagedCount = 0;
  let untrackedCount = 0;
  let conflictedCount = 0;

  let index = 0;
  const header = tokens[0] ?? "";
  if (header.startsWith("## ")) {
    index = 1;
    const branchLine = header.slice(3);
    if (branchLine.startsWith("HEAD (no branch)")) {
      isDetached = true;
    } else if (branchLine.startsWith("No commits yet on ")) {
      currentBranch = branchLine.slice("No commits yet on ".length).trim() || null;
    } else {
      const bracketMatch = /\[([^\]]+)\]\s*$/.exec(branchLine);
      if (bracketMatch) {
        const track = bracketMatch[1] ?? "";
        const aheadMatch = /ahead\s+(\d+)/.exec(track);
        const behindMatch = /behind\s+(\d+)/.exec(track);
        if (aheadMatch) ahead = Number.parseInt(aheadMatch[1]!, 10);
        if (behindMatch) behind = Number.parseInt(behindMatch[1]!, 10);
      }
      const withoutTrack = bracketMatch
        ? branchLine.slice(0, bracketMatch.index).trim()
        : branchLine.trim();
      const dotsIdx = withoutTrack.indexOf("...");
      currentBranch = (dotsIdx >= 0 ? withoutTrack.slice(0, dotsIdx) : withoutTrack) || null;
    }
  }

  for (; index < tokens.length; index++) {
    const entry = tokens[index];
    if (!entry || entry.length < 3) continue;
    const x = entry[0]!;
    const y = entry[1]!;
    const filePath = entry.slice(3);

    // Renames/copies in -z mode consume an extra NUL-separated token for the original path.
    if (x === "R" || x === "C" || y === "R" || y === "C") {
      index += 1;
    }

    if (x === "?" && y === "?") {
      untrackedCount += 1;
      if (workingFiles.length < MAX_WORKING_FILES) {
        workingFiles.push({ path: filePath, status: "untracked", staged: false });
      }
      continue;
    }

    const isConflicted =
      x === "U" || y === "U" || (x === "A" && y === "A") || (x === "D" && y === "D");
    if (isConflicted) {
      conflictedCount += 1;
      if (workingFiles.length < MAX_WORKING_FILES) {
        workingFiles.push({ path: filePath, status: "conflicted", staged: false });
      }
      continue;
    }

    if (x !== " " && x !== "?") {
      stagedCount += 1;
      if (workingFiles.length < MAX_WORKING_FILES) {
        workingFiles.push({ path: filePath, status: mapPorcelainCode(x), staged: true });
      }
    }
    if (y !== " " && y !== "?") {
      unstagedCount += 1;
      if (workingFiles.length < MAX_WORKING_FILES) {
        workingFiles.push({ path: filePath, status: mapPorcelainCode(y), staged: false });
      }
    }
  }

  return {
    currentBranch,
    isDetached,
    ahead,
    behind,
    workingFiles,
    stagedCount,
    unstagedCount,
    untrackedCount,
    conflictedCount,
  };
}

export function parseDecorations(raw: string, currentBranch: string | null): Array<GitTreeRef> {
  if (!raw.trim()) return [];
  const refs: Array<GitTreeRef> = [];
  for (const part of raw.split(",")) {
    const item = part.trim();
    if (!item) continue;
    if (item.startsWith("HEAD -> ")) {
      const target = item.slice("HEAD -> ".length).replace(/^refs\/heads\//, "");
      refs.push({ name: target, kind: "head", isCurrent: true });
      continue;
    }
    if (item === "HEAD") {
      refs.push({ name: "HEAD", kind: "head", isCurrent: true });
      continue;
    }
    if (item.startsWith("tag: ")) {
      const name = item.slice("tag: ".length).replace(/^refs\/tags\//, "");
      refs.push({ name, kind: "tag", isCurrent: false });
      continue;
    }
    if (item.startsWith("refs/remotes/")) {
      const name = item.slice("refs/remotes/".length);
      if (name.endsWith("/HEAD")) continue;
      refs.push({ name, kind: "remote", isCurrent: false });
      continue;
    }
    if (item.startsWith("refs/heads/")) {
      const name = item.slice("refs/heads/".length);
      refs.push({ name, kind: "branch", isCurrent: name === currentBranch });
      continue;
    }
    refs.push({ name: item, kind: "branch", isCurrent: item === currentBranch });
  }
  return refs;
}

export function parseGitLogOutput(
  stdout: string,
  currentBranch: string | null,
): Array<GitTreeCommit> {
  const commits: Array<GitTreeCommit> = [];
  for (const record of stdout.split("\x1e")) {
    const trimmed = record.trim();
    if (!trimmed) continue;
    const fields = trimmed.split("\x1f");
    const hash = fields[0]?.trim() ?? "";
    if (!hash) continue;
    const parentsRaw = fields[1]?.trim() ?? "";
    const subject = fields[2] ?? "";
    const authorName = fields[3] ?? "";
    const authoredAt = fields[4]?.trim() ?? "";
    const decorationsRaw = fields[5] ?? "";

    commits.push({
      hash,
      shortHash: hash.slice(0, 7),
      parents: parentsRaw ? parentsRaw.split(/\s+/).filter(Boolean) : [],
      subject,
      authorName,
      authoredAt,
      refs: parseDecorations(decorationsRaw, currentBranch),
    });
  }
  return commits;
}

function parseBranchesOutput(stdout: string): Array<GitTreeBranch> {
  const branches: Array<GitTreeBranch> = [];
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [refname, shortName, commitHash, headMarker, upstream, track] = line.split("\x1f");
    if (!refname || !shortName || !commitHash) continue;
    const isRemote = refname.startsWith("refs/remotes/");
    if (isRemote && shortName.endsWith("/HEAD")) continue;

    let ahead: number | undefined;
    let behind: number | undefined;
    if (track) {
      const aheadMatch = /ahead\s+(\d+)/.exec(track);
      const behindMatch = /behind\s+(\d+)/.exec(track);
      if (aheadMatch) ahead = Number.parseInt(aheadMatch[1]!, 10);
      if (behindMatch) behind = Number.parseInt(behindMatch[1]!, 10);
    }

    branches.push({
      name: shortName,
      isCurrent: headMarker?.trim() === "*",
      isRemote,
      commitHash,
      ...(upstream?.trim() ? { upstream: upstream.trim() } : {}),
      ...(ahead !== undefined ? { ahead } : {}),
      ...(behind !== undefined ? { behind } : {}),
    });
  }
  return branches;
}

const runGit = (
  spawner: ChildProcessSpawner.ChildProcessSpawner["Service"],
  cwd: string | undefined,
  args: ReadonlyArray<string>,
): Effect.Effect<string, never> =>
  spawner
    .string(
      ChildProcess.make("git", args, {
        ...(cwd ? { cwd } : {}),
        stdin: "ignore",
        stderr: "ignore",
      }),
    )
    .pipe(
      Effect.timeout(GIT_TIMEOUT),
      Effect.orElseSucceed(() => ""),
    );

export const inspectGitTree = Effect.fn("GitTree.inspect")(function* (input: {
  readonly request: GitTreeInput;
}) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const path = yield* Path.Path;
  const targetCwd = input.request.projectCwd;
  const limit = Math.max(
    1,
    Math.min(MAX_COMMIT_LIMIT, input.request.limit ?? DEFAULT_COMMIT_LIMIT),
  );
  const branchScope = input.request.branchScope ?? "all";

  const repoRoot = (yield* runGit(spawner, targetCwd, ["rev-parse", "--show-toplevel"])).trim();
  if (!repoRoot) {
    return emptyGitTreeStatus();
  }

  const [statusStdout, headStdout, branchesStdout] = yield* Effect.all(
    [
      runGit(spawner, repoRoot, ["status", "--porcelain=v1", "-b", "-z"]),
      runGit(spawner, repoRoot, ["rev-parse", "HEAD"]),
      runGit(spawner, repoRoot, [
        "for-each-ref",
        "--sort=-committerdate",
        "--format=%(refname)%1f%(refname:short)%1f%(objectname)%1f%(HEAD)%1f%(upstream:short)%1f%(upstream:track,nobracket)",
        "refs/heads",
        "refs/remotes",
      ]),
    ],
    { concurrency: 3 },
  );

  const parsedStatus = parseGitPorcelainStatus(statusStdout);
  const headHash = headStdout.trim() || null;
  const branches = parseBranchesOutput(branchesStdout);

  let commits: Array<GitTreeCommit> = [];
  let hasMore = false;
  if (headHash) {
    const logStdout = yield* runGit(spawner, repoRoot, [
      "log",
      "--topo-order",
      "--decorate=full",
      "-n",
      String(limit + 1),
      "--format=%H%x1f%P%x1f%s%x1f%an%x1f%aI%x1f%D%x1e",
      ...(branchScope === "all" ? ["--branches", "--remotes", "--tags"] : []),
    ]);
    const parsedCommits = parseGitLogOutput(logStdout, parsedStatus.currentBranch);
    if (parsedCommits.length > limit) {
      hasMore = true;
      commits = parsedCommits.slice(0, limit);
    } else {
      commits = parsedCommits;
    }
  }

  return {
    isGitRepo: true,
    repoRoot,
    repoName: path.basename(repoRoot),
    currentBranch: parsedStatus.currentBranch,
    headHash,
    isDetached: parsedStatus.isDetached,
    ahead: parsedStatus.ahead,
    behind: parsedStatus.behind,
    commits,
    hasMore,
    workingFiles: parsedStatus.workingFiles,
    stagedCount: parsedStatus.stagedCount,
    unstagedCount: parsedStatus.unstagedCount,
    untrackedCount: parsedStatus.untrackedCount,
    conflictedCount: parsedStatus.conflictedCount,
    branches,
  } satisfies GitTreeStatus;
});
