import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, GitTreeStatus, ProjectId } from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import { GitBranchIcon, RefreshCwIcon } from "lucide-react";
import { memo, useState } from "react";

import { cn } from "~/lib/utils";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { gitTreeQuery } from "~/state/projects";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export interface GitStatusControlProps {
  environmentId?: EnvironmentId | null | undefined;
  projectId?: ProjectId | null | undefined;
  projectCwd?: string | null | undefined;
  onOpenPanel?: (() => void) | undefined;
}

export const GitStatusControl = memo(function GitStatusControl({
  environmentId,
  projectId,
  projectCwd,
  onOpenPanel,
}: GitStatusControlProps) {
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const targetEnvironmentId = environmentId ?? primaryEnvironmentId;
  if (!targetEnvironmentId) return null;
  return (
    <GitStatusControlInner
      targetEnvironmentId={targetEnvironmentId}
      projectId={projectId}
      projectCwd={projectCwd}
      onOpenPanel={onOpenPanel}
    />
  );
});

const GitStatusControlInner = memo(function GitStatusControlInner({
  targetEnvironmentId,
  projectId,
  projectCwd,
  onOpenPanel,
}: {
  targetEnvironmentId: EnvironmentId;
  projectId?: ProjectId | null | undefined;
  projectCwd?: string | null | undefined;
  onOpenPanel?: (() => void) | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);

  const queryAtom = gitTreeQuery({
    environmentId: targetEnvironmentId,
    input: {
      ...(projectCwd ? { projectCwd } : {}),
      ...(projectId ? { projectId } : {}),
      limit: 20,
    },
  });

  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status: GitTreeStatus | null = AsyncResult.isSuccess(result) ? result.value : null;
  const isLoading = AsyncResult.isWaiting(result);

  const totalChanges = status
    ? status.stagedCount + status.unstagedCount + status.untrackedCount + status.conflictedCount
    : 0;
  const hasDirtyWorkingTree = totalChanges > 0;

  if (onOpenPanel) {
    return (
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={
          status?.currentBranch
            ? gt`Open Git tree (${{ branch: status.currentBranch }})`
            : gt`Open Git tree panel`
        }
        side="bottom"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Open Git tree panel`}
          className="relative shrink-0 [-webkit-app-region:no-drag]"
          data-git-status-toggle
          onClick={onOpenPanel}
        >
          <GitBranchIcon className="size-4" />
          {hasDirtyWorkingTree ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-1.5 rounded-full bg-warning ring-1 ring-background"
            />
          ) : null}
        </Button>
      </SharedTooltipTrigger>
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) refresh();
      }}
    >
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={gt`Git repository tree`}
        side="bottom"
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={gt`Git repository tree`}
              className="relative shrink-0 [-webkit-app-region:no-drag]"
              data-git-status-toggle
            />
          }
        >
          <GitBranchIcon className="size-4" />
          {hasDirtyWorkingTree ? (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-1.5 rounded-full bg-warning ring-1 ring-background"
            />
          ) : null}
        </PopoverTrigger>
      </SharedTooltipTrigger>

      <PopoverPopup align="end" sideOffset={8} className="w-72">
        <div className="flex items-center justify-between border-b border-border/70 pb-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <GitBranchIcon className="size-3.5 text-muted-foreground" />
            <span>{status?.repoName ?? gt`Git Repository`}</span>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={refresh}
            aria-label={gt`Refresh Git tree`}
          >
            <RefreshCwIcon className={cn("size-3", isLoading && "animate-spin")} />
          </Button>
        </div>

        <div className="space-y-1.5 p-3 text-xs">
          {!status?.isGitRepo ? (
            <div className="text-muted-foreground">{gt`Not a Git repository`}</div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{gt`Branch`}</span>
                <span className="font-mono text-foreground">
                  {status.isDetached
                    ? (status.headHash?.slice(0, 7) ?? "HEAD")
                    : status.currentBranch}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{gt`Working tree`}</span>
                <span className="text-foreground">
                  {hasDirtyWorkingTree ? gt`${{ count: totalChanges }} changed` : gt`Clean`}
                </span>
              </div>
            </>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
});
