import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const GitTreeBranchScope = Schema.Literals(["all", "current"]);
export type GitTreeBranchScope = typeof GitTreeBranchScope.Type;

export const GitTreeRefKind = Schema.Literals(["head", "branch", "remote", "tag"]);
export type GitTreeRefKind = typeof GitTreeRefKind.Type;

export const GitTreeRef = Schema.Struct({
  name: Schema.String,
  kind: GitTreeRefKind,
  isCurrent: Schema.Boolean,
});
export type GitTreeRef = typeof GitTreeRef.Type;

export const GitTreeCommit = Schema.Struct({
  hash: Schema.String,
  shortHash: Schema.String,
  parents: Schema.Array(Schema.String),
  subject: Schema.String,
  authorName: Schema.String,
  authoredAt: Schema.String,
  refs: Schema.Array(GitTreeRef),
});
export type GitTreeCommit = typeof GitTreeCommit.Type;

export const GitTreeWorkingFileStatus = Schema.Literals([
  "modified",
  "added",
  "deleted",
  "renamed",
  "copied",
  "untracked",
  "conflicted",
]);
export type GitTreeWorkingFileStatus = typeof GitTreeWorkingFileStatus.Type;

export const GitTreeWorkingFile = Schema.Struct({
  path: Schema.String,
  status: GitTreeWorkingFileStatus,
  staged: Schema.Boolean,
});
export type GitTreeWorkingFile = typeof GitTreeWorkingFile.Type;

export const GitTreeBranch = Schema.Struct({
  name: Schema.String,
  isCurrent: Schema.Boolean,
  isRemote: Schema.Boolean,
  commitHash: Schema.String,
  upstream: Schema.optional(Schema.String),
  ahead: Schema.optional(Schema.Int),
  behind: Schema.optional(Schema.Int),
});
export type GitTreeBranch = typeof GitTreeBranch.Type;

export const GitTreeInput = Schema.Struct({
  projectCwd: Schema.optional(TrimmedNonEmptyString),
  projectId: Schema.optional(ProjectId),
  limit: Schema.optional(Schema.Int),
  branchScope: Schema.optional(GitTreeBranchScope),
});
export type GitTreeInput = typeof GitTreeInput.Type;

export const GitTreeStatus = Schema.Struct({
  isGitRepo: Schema.Boolean,
  repoRoot: Schema.NullOr(Schema.String),
  repoName: Schema.NullOr(Schema.String),
  currentBranch: Schema.NullOr(Schema.String),
  headHash: Schema.NullOr(Schema.String),
  isDetached: Schema.Boolean,
  ahead: Schema.Int,
  behind: Schema.Int,
  commits: Schema.Array(GitTreeCommit),
  hasMore: Schema.Boolean,
  workingFiles: Schema.Array(GitTreeWorkingFile),
  stagedCount: Schema.Int,
  unstagedCount: Schema.Int,
  untrackedCount: Schema.Int,
  conflictedCount: Schema.Int,
  branches: Schema.Array(GitTreeBranch),
});
export type GitTreeStatus = typeof GitTreeStatus.Type;

export class GitTreeError extends Schema.TaggedError<GitTreeError>()("GitTreeError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
