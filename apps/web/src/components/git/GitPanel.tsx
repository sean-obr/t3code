import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  GitTreeBranch,
  GitTreeBranchScope,
  GitTreeRef,
  GitTreeStatus,
  GitTreeWorkingFile,
  GitTreeWorkingFileStatus,
  ProjectId,
} from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  FileDiffIcon,
  FolderGit2Icon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  RefreshCwIcon,
  SearchIcon,
  TagIcon,
} from "lucide-react";
import { memo, useState } from "react";

import { cn } from "~/lib/utils";
import { gitTreeQuery } from "~/state/projects";
import { Button } from "../ui/button";
import { computeGitGraphLayout, type GitGraphRow } from "./gitGraphLayout";

type GitPanelTab = "tree" | "changes" | "branches";

const DEFAULT_COMMIT_LIMIT = 80;
const COMMIT_LIMIT_STEP = 80;
const MAX_COMMIT_LIMIT = 300;
const LANE_WIDTH = 14;
const GRAPH_PAD_X = 8;
const DOT_Y = 17;

const LANE_COLORS = [
  "var(--color-info, #3b82f6)",
  "var(--color-success, #22c55e)",
  "var(--color-warning, #f59e0b)",
  "#a855f7",
  "#ec4899",
  "#06b6d4",
  "#f97316",
] as const;

function laneColor(lane: number): string {
  return LANE_COLORS[lane % LANE_COLORS.length]!;
}

function formatRelativeTime(iso: string): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return `${diffSeconds}s`;
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo`;
  return `${Math.floor(diffMonths / 12)}y`;
}

function workingFileBadge(status: GitTreeWorkingFileStatus): {
  letter: string;
  className: string;
} {
  switch (status) {
    case "added":
      return { letter: "A", className: "bg-success/15 text-success" };
    case "deleted":
      return { letter: "D", className: "bg-destructive/15 text-destructive" };
    case "renamed":
      return { letter: "R", className: "bg-info/15 text-info" };
    case "copied":
      return { letter: "C", className: "bg-info/15 text-info" };
    case "untracked":
      return { letter: "?", className: "bg-muted text-muted-foreground" };
    case "conflicted":
      return { letter: "U", className: "bg-destructive/20 text-destructive" };
    default:
      return { letter: "M", className: "bg-warning/15 text-warning" };
  }
}

function RefBadge({ gitRef }: { gitRef: GitTreeRef }) {
  const badgeClass =
    gitRef.kind === "head"
      ? "border-info/40 bg-info/15 text-info"
      : gitRef.kind === "tag"
        ? "border-warning/40 bg-warning/15 text-warning"
        : gitRef.kind === "remote"
          ? "border-border bg-muted/60 text-muted-foreground"
          : gitRef.isCurrent
            ? "border-success/40 bg-success/15 text-success"
            : "border-border bg-card text-foreground/80";

  return (
    <span
      className={cn(
        "inline-flex max-w-44 shrink-0 items-center gap-1 truncate rounded border px-1.5 py-0.25 text-3xs font-medium leading-tight",
        badgeClass,
      )}
    >
      {gitRef.kind === "tag" ? (
        <TagIcon className="size-2.5 shrink-0" />
      ) : (
        <GitBranchIcon className="size-2.5 shrink-0" />
      )}
      <span className="truncate">{gitRef.name}</span>
    </span>
  );
}

function laneX(lane: number): number {
  return GRAPH_PAD_X + lane * LANE_WIDTH + LANE_WIDTH / 2;
}

function CommitGraphCell({
  row,
  laneCount,
  isHead,
  hasWorkingTreeAbove,
}: {
  row: GitGraphRow;
  laneCount: number;
  isHead: boolean;
  hasWorkingTreeAbove: boolean;
}) {
  const width = GRAPH_PAD_X * 2 + Math.max(1, laneCount) * LANE_WIDTH;
  const cx = laneX(row.lane);
  const color = laneColor(row.lane);

  return (
    <svg
      width={width}
      className="h-full shrink-0 self-stretch overflow-visible"
      style={{ minHeight: 34 }}
      aria-hidden
    >
      {/* Top half pass-through lanes */}
      {row.incomingPassThroughLanes.map((l) => {
        const x = laneX(l);
        return (
          <line
            key={`in-${l}`}
            x1={x}
            y1={0}
            x2={x}
            y2={DOT_Y}
            stroke={laneColor(l)}
            strokeWidth={1.75}
            strokeOpacity={0.85}
          />
        );
      })}

      {/* Dashed connector from Working Tree node above HEAD */}
      {hasWorkingTreeAbove && isHead ? (
        <line
          x1={cx}
          y1={0}
          x2={cx}
          y2={DOT_Y}
          stroke={color}
          strokeWidth={1.75}
          strokeDasharray="3 3"
          strokeOpacity={0.85}
        />
      ) : null}

      {/* Top half incoming merge curves */}
      {row.incomingMergeLanes.map((fromLane) => {
        const x1 = laneX(fromLane);
        return (
          <path
            key={`in-merge-${fromLane}`}
            d={`M ${x1} 0 C ${x1} ${DOT_Y * 0.55}, ${cx} ${DOT_Y * 0.45}, ${cx} ${DOT_Y}`}
            fill="none"
            stroke={laneColor(fromLane)}
            strokeWidth={1.75}
            strokeOpacity={0.85}
          />
        );
      })}

      {/* Bottom half pass-through lanes */}
      {row.outgoingPassThroughLanes.map((l) => {
        const x = laneX(l);
        return (
          <line
            key={`out-${l}`}
            x1={x}
            y1={DOT_Y}
            x2={x}
            y2="100%"
            stroke={laneColor(l)}
            strokeWidth={1.75}
            strokeOpacity={0.85}
          />
        );
      })}

      {/* Bottom half outgoing edges to parents */}
      {row.outgoingEdges.map((edge) => {
        const x1 = laneX(edge.fromLane);
        const x2 = laneX(edge.toLane);
        const edgeColor = laneColor(edge.colorLane);
        const edgeKey = `edge-${edge.fromLane}-${edge.toLane}-${edge.colorLane}`;
        if (x1 === x2) {
          return (
            <line
              key={edgeKey}
              x1={x1}
              y1={DOT_Y}
              x2={x2}
              y2="100%"
              stroke={edgeColor}
              strokeWidth={1.75}
              strokeOpacity={0.85}
            />
          );
        }
        return (
          <path
            key={edgeKey}
            d={`M ${x1} ${DOT_Y} C ${x1} ${DOT_Y + 12}, ${x2} ${DOT_Y + 6}, ${x2} 100%`}
            fill="none"
            stroke={edgeColor}
            strokeWidth={1.75}
            strokeOpacity={0.85}
          />
        );
      })}

      {/* Commit node dot */}
      {isHead ? (
        <circle
          cx={cx}
          cy={DOT_Y}
          r={5.5}
          fill="var(--color-background, #09090b)"
          stroke={color}
          strokeWidth={2.25}
        />
      ) : null}
      <circle
        cx={cx}
        cy={DOT_Y}
        r={isHead ? 2.5 : row.isMerge ? 4 : 3.5}
        fill={row.isMerge ? "var(--color-background, #09090b)" : color}
        stroke={color}
        strokeWidth={row.isMerge ? 2 : 0}
      />
    </svg>
  );
}

export interface GitPanelProps {
  environmentId: EnvironmentId;
  projectId?: ProjectId | undefined;
  workspaceRoot?: string | null | undefined;
  onOpenFile?: ((relativePath: string) => void) | undefined;
}

export const GitPanel = memo(function GitPanel({
  environmentId,
  projectId,
  workspaceRoot,
  onOpenFile,
}: GitPanelProps) {
  const gt = useGT();
  const [activeTab, setActiveTab] = useState<GitPanelTab>("tree");
  const [branchScope, setBranchScope] = useState<GitTreeBranchScope>("all");
  const [limit, setLimit] = useState(DEFAULT_COMMIT_LIMIT);
  const [query, setQuery] = useState("");
  const [expandedHash, setExpandedHash] = useState<string | null>(null);
  const [workingTreeExpanded, setWorkingTreeExpanded] = useState(true);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const queryAtom = gitTreeQuery({
    environmentId,
    input: {
      ...(workspaceRoot ? { projectCwd: workspaceRoot } : {}),
      ...(projectId ? { projectId } : {}),
      limit,
      branchScope,
    },
  });

  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status: GitTreeStatus | null = AsyncResult.isSuccess(result) ? result.value : null;
  const isLoading = AsyncResult.isWaiting(result);

  const totalWorkingChanges = status
    ? status.stagedCount + status.unstagedCount + status.untrackedCount + status.conflictedCount
    : 0;

  const normalizedQuery = query.trim().toLowerCase();
  const filteredCommits = (status?.commits ?? []).filter((commit) => {
    if (!normalizedQuery) return true;
    return (
      commit.subject.toLowerCase().includes(normalizedQuery) ||
      commit.authorName.toLowerCase().includes(normalizedQuery) ||
      commit.shortHash.toLowerCase().includes(normalizedQuery) ||
      commit.hash.toLowerCase().includes(normalizedQuery) ||
      commit.refs.some((ref) => ref.name.toLowerCase().includes(normalizedQuery))
    );
  });

  const graphLayout = computeGitGraphLayout(filteredCommits);

  const handleCopyHash = (hash: string) => {
    void navigator.clipboard?.writeText(hash);
    setCopiedHash(hash);
    setTimeout(() => setCopiedHash((prev) => (prev === hash ? null : prev)), 1500);
  };

  const renderWorkingFileRow = (file: GitTreeWorkingFile) => {
    const badge = workingFileBadge(file.status);
    return (
      <button
        key={`${file.staged ? "s" : "u"}:${file.path}`}
        type="button"
        onClick={() => onOpenFile?.(file.path)}
        disabled={!onOpenFile}
        className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs transition-colors hover:bg-muted/60 disabled:cursor-default"
      >
        <span
          className={cn(
            "inline-flex size-4 shrink-0 items-center justify-center rounded font-mono text-3xs font-semibold",
            badge.className,
          )}
        >
          {badge.letter}
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-2xs text-foreground">
          {file.path}
        </span>
        {file.staged ? (
          <span className="shrink-0 rounded bg-success/15 px-1 py-0.25 text-3xs font-medium text-success">
            {gt`staged`}
          </span>
        ) : null}
      </button>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <FolderGit2Icon className="size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-xs font-semibold text-foreground">
                {status?.repoName ?? gt`Git Repository`}
              </span>
              {status?.isGitRepo && (status.currentBranch || status.isDetached) ? (
                <span className="inline-flex max-w-36 items-center gap-1 truncate rounded border border-border bg-muted/60 px-1.5 py-0.25 text-3xs font-medium text-foreground">
                  <GitBranchIcon className="size-2.5 shrink-0 text-info" />
                  <span className="truncate">
                    {status.isDetached
                      ? (status.headHash?.slice(0, 7) ?? "HEAD")
                      : status.currentBranch}
                  </span>
                </span>
              ) : null}
              {status && (status.ahead > 0 || status.behind > 0) ? (
                <span className="inline-flex items-center gap-1 text-3xs font-mono text-muted-foreground">
                  {status.ahead > 0 ? (
                    <span className="inline-flex items-center text-success">
                      <ArrowUpIcon className="size-2.5" />
                      {status.ahead}
                    </span>
                  ) : null}
                  {status.behind > 0 ? (
                    <span className="inline-flex items-center text-warning">
                      <ArrowDownIcon className="size-2.5" />
                      {status.behind}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-3xs">
            <button
              type="button"
              onClick={() => setBranchScope("all")}
              className={cn(
                "rounded px-1.5 py-0.5 font-medium transition-colors",
                branchScope === "all"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {gt`All`}
            </button>
            <button
              type="button"
              onClick={() => setBranchScope("current")}
              className={cn(
                "rounded px-1.5 py-0.5 font-medium transition-colors",
                branchScope === "current"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {gt`Current`}
            </button>
          </div>

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={refresh}
            aria-label={gt`Refresh Git tree`}
          >
            <RefreshCwIcon className={cn("size-3.5", isLoading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-border/70 px-3 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setActiveTab("tree")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors",
            activeTab === "tree"
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          <GitCommitHorizontalIcon className="size-3.5" />
          <span>{gt`Tree`}</span>
          {status ? (
            <span className="text-3xs text-muted-foreground">{status.commits.length}</span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("changes")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors",
            activeTab === "changes"
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          <FileDiffIcon className="size-3.5" />
          <span>{gt`Changes`}</span>
          {totalWorkingChanges > 0 ? (
            <span className="rounded-full bg-warning/15 px-1.5 py-0.25 text-3xs font-semibold text-warning">
              {totalWorkingChanges}
            </span>
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("branches")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-medium transition-colors",
            activeTab === "branches"
              ? "bg-muted text-foreground"
              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
          )}
        >
          <GitBranchIcon className="size-3.5" />
          <span>{gt`Branches`}</span>
          {status ? (
            <span className="text-3xs text-muted-foreground">{status.branches.length}</span>
          ) : null}
        </button>
      </div>

      {/* Body */}
      {!status && isLoading ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          {gt`Loading Git repository tree…`}
        </div>
      ) : status && !status.isGitRepo ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
          <FolderGit2Icon className="size-8 text-muted-foreground/50" />
          <div className="text-xs font-medium text-foreground">{gt`Not a Git repository`}</div>
          <div className="max-w-64 text-2xs text-muted-foreground">
            {gt`The active workspace is not inside a Git repository.`}
          </div>
        </div>
      ) : activeTab === "tree" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Search filter */}
          <div className="border-b border-border/60 px-3 py-1.5">
            <div className="relative flex items-center">
              <SearchIcon className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={gt`Filter commits, authors, branches, or hashes…`}
                className="h-7 w-full rounded-md border border-border/70 bg-muted/30 pr-2 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* Working tree uncommitted node at top of vertical tree */}
            {totalWorkingChanges > 0 && !normalizedQuery ? (
              <div className="border-b border-border/50 bg-muted/20">
                <div className="flex items-stretch">
                  <div
                    className="flex shrink-0 self-stretch"
                    style={{
                      width: GRAPH_PAD_X * 2 + Math.max(1, graphLayout.laneCount) * LANE_WIDTH,
                    }}
                  >
                    <svg
                      width={GRAPH_PAD_X * 2 + Math.max(1, graphLayout.laneCount) * LANE_WIDTH}
                      className="h-full min-h-8.5"
                    >
                      <line
                        x1={laneX(0)}
                        y1={DOT_Y}
                        x2={laneX(0)}
                        y2="100%"
                        stroke="var(--color-warning, #f59e0b)"
                        strokeWidth={1.75}
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={laneX(0)}
                        cy={DOT_Y}
                        r={4.5}
                        fill="var(--color-background, #09090b)"
                        stroke="var(--color-warning, #f59e0b)"
                        strokeWidth={2}
                      />
                    </svg>
                  </div>
                  <div className="min-w-0 flex-1 py-1.5 pr-3">
                    <button
                      type="button"
                      onClick={() => setWorkingTreeExpanded((prev) => !prev)}
                      className="flex w-full items-center gap-1.5 text-left text-xs font-medium text-foreground"
                    >
                      {workingTreeExpanded ? (
                        <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      ) : (
                        <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      )}
                      <span>{gt`Uncommitted changes`}</span>
                      <span className="rounded-full bg-warning/15 px-1.5 py-0.25 text-3xs font-semibold text-warning">
                        {totalWorkingChanges}
                      </span>
                    </button>
                    {workingTreeExpanded && status ? (
                      <div className="mt-1 space-y-0.5 pl-1">
                        {status.workingFiles.slice(0, 12).map(renderWorkingFileRow)}
                        {status.workingFiles.length > 12 ? (
                          <button
                            type="button"
                            onClick={() => setActiveTab("changes")}
                            className="px-2 py-0.5 text-2xs font-medium text-info hover:underline"
                          >
                            {gt`View all ${{ count: totalWorkingChanges }} changes`}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Commit graph rows */}
            {graphLayout.rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted-foreground">
                {normalizedQuery ? gt`No commits match your filter.` : gt`No commits found.`}
              </div>
            ) : (
              <div className="divide-y divide-border/30">
                {graphLayout.rows.map((row) => {
                  const isHead = status?.headHash === row.commit.hash;
                  const isExpanded = expandedHash === row.commit.hash;
                  const hasWorkingAbove = totalWorkingChanges > 0 && !normalizedQuery;
                  return (
                    <div
                      key={row.commit.hash}
                      className={cn(
                        "flex items-stretch transition-colors hover:bg-muted/40",
                        isExpanded && "bg-muted/35",
                      )}
                    >
                      <CommitGraphCell
                        row={row}
                        laneCount={graphLayout.laneCount}
                        isHead={isHead}
                        hasWorkingTreeAbove={hasWorkingAbove}
                      />
                      <div className="min-w-0 flex-1 py-1.5 pr-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHash((prev) =>
                              prev === row.commit.hash ? null : row.commit.hash,
                            )
                          }
                          className="flex w-full flex-col gap-0.5 text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.commit.refs.map((ref) => (
                              <RefBadge key={`${ref.kind}:${ref.name}`} gitRef={ref} />
                            ))}
                            <span
                              className={cn(
                                "min-w-0 text-xs text-foreground",
                                isExpanded ? "font-medium whitespace-normal" : "truncate",
                              )}
                            >
                              {row.commit.subject || gt`(no commit message)`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-3xs text-muted-foreground">
                            <span className="font-mono">{row.commit.shortHash}</span>
                            <span className="truncate">{row.commit.authorName}</span>
                            {row.commit.authoredAt ? (
                              <span className="ml-auto shrink-0">
                                {formatRelativeTime(row.commit.authoredAt)}
                              </span>
                            ) : null}
                          </div>
                        </button>

                        {isExpanded ? (
                          <div className="mt-1.5 space-y-1 rounded-md border border-border/70 bg-background/80 p-2 text-2xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-foreground">
                                {row.commit.hash}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyHash(row.commit.hash)}
                                className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-3xs text-muted-foreground hover:bg-muted hover:text-foreground"
                              >
                                {copiedHash === row.commit.hash ? (
                                  <>
                                    <CheckIcon className="size-3 text-success" />
                                    <span>{gt`Copied`}</span>
                                  </>
                                ) : (
                                  <>
                                    <CopyIcon className="size-3" />
                                    <span>{gt`Copy SHA`}</span>
                                  </>
                                )}
                              </button>
                            </div>
                            <div className="text-muted-foreground">
                              {row.commit.authorName} ·{" "}
                              {new Date(row.commit.authoredAt).toLocaleString()}
                            </div>
                            {row.commit.parents.length > 0 ? (
                              <div className="font-mono text-3xs text-muted-foreground">
                                {gt`Parents:`}{" "}
                                {row.commit.parents.map((p) => p.slice(0, 7)).join(", ")}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {status?.hasMore && limit < MAX_COMMIT_LIMIT ? (
              <div className="border-t border-border/50 p-2 text-center">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setLimit((prev) => Math.min(MAX_COMMIT_LIMIT, prev + COMMIT_LIMIT_STEP))
                  }
                >
                  {gt`Load more commits`}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      ) : activeTab === "changes" ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {totalWorkingChanges === 0 ? (
            <div className="flex flex-col items-center justify-center gap-1.5 py-10 text-center text-xs text-muted-foreground">
              <CheckIcon className="size-6 text-success/70" />
              <span>{gt`Working tree clean`}</span>
            </div>
          ) : (
            <div className="space-y-1">{status?.workingFiles.map(renderWorkingFileRow)}</div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {status?.branches.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              {gt`No branches found.`}
            </div>
          ) : (
            <div className="space-y-1">
              {status?.branches.map((branch: GitTreeBranch) => (
                <div
                  key={`${branch.isRemote ? "remote" : "local"}:${branch.name}`}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted/50"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <GitBranchIcon
                      className={cn(
                        "size-3.5 shrink-0",
                        branch.isCurrent
                          ? "text-success"
                          : branch.isRemote
                            ? "text-muted-foreground"
                            : "text-info",
                      )}
                    />
                    <span
                      className={cn(
                        "truncate",
                        branch.isCurrent ? "font-semibold text-foreground" : "text-foreground/90",
                      )}
                    >
                      {branch.name}
                    </span>
                    {branch.isCurrent ? (
                      <span className="rounded bg-success/15 px-1.5 py-0.25 text-3xs font-medium text-success">
                        {gt`current`}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-3xs font-mono text-muted-foreground">
                    {branch.ahead || branch.behind ? (
                      <span>
                        {branch.ahead ? `↑${branch.ahead}` : ""}
                        {branch.ahead && branch.behind ? " " : ""}
                        {branch.behind ? `↓${branch.behind}` : ""}
                      </span>
                    ) : null}
                    <span>{branch.commitHash.slice(0, 7)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
