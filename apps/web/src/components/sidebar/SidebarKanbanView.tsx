import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react";
import {
  ArchiveIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleDotIcon,
  Columns3Icon,
} from "lucide-react";
import { memo, type ReactNode } from "react";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { SortableThreadRow } from "./SidebarThreadRow";

type SidebarSection = Parameters<typeof SortableThreadRow>[0]["section"];

const RECENTLY_SETTLED_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface KanbanThreadPartitions {
  settled: ReadonlyArray<EnvironmentThreadShell>;
  inProgress: ReadonlyArray<EnvironmentThreadShell>;
  finished: ReadonlyArray<EnvironmentThreadShell>;
}

export function partitionKanbanThreads(input: {
  readonly pinnedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly activeThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly workingThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly snoozedThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly settledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly nowMs?: number;
}): KanbanThreadPartitions {
  const nowMs = input.nowMs ?? Date.now();
  const seenInProgress = new Set<string>();
  const inProgress: Array<EnvironmentThreadShell> = [];

  for (const list of [
    input.pinnedThreads,
    input.workingThreads,
    input.activeThreads,
    input.snoozedThreads,
  ]) {
    for (const thread of list) {
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      if (seenInProgress.has(key)) continue;
      seenInProgress.add(key);
      inProgress.push(thread);
    }
  }

  const finished: Array<EnvironmentThreadShell> = [];
  const settled: Array<EnvironmentThreadShell> = [];

  for (const thread of input.settledThreads) {
    const settledTime = thread.settledAt ? Date.parse(thread.settledAt) : Number.NaN;
    if (Number.isFinite(settledTime) && nowMs - settledTime <= RECENTLY_SETTLED_WINDOW_MS) {
      finished.push(thread);
    } else {
      settled.push(thread);
    }
  }

  return { settled, inProgress, finished };
}

export interface SidebarKanbanViewProps {
  readonly partitions: KanbanThreadPartitions;
  readonly hasMoreSettled: boolean;
  readonly onLoadMoreSettled: () => void;
  readonly renderThreadRow: (thread: EnvironmentThreadShell, section: SidebarSection) => ReactNode;
}

export const SidebarKanbanView = memo(function SidebarKanbanView({
  partitions,
  hasMoreSettled,
  onLoadMoreSettled,
  renderThreadRow,
}: SidebarKanbanViewProps) {
  const gt = useGT();

  const columns: ReadonlyArray<{
    id: "settled" | "in-progress" | "finished";
    title: string;
    icon: typeof ArchiveIcon;
    section: SidebarSection;
    threads: ReadonlyArray<EnvironmentThreadShell>;
    emptyLabel: string;
  }> = [
    {
      id: "settled",
      title: gt`Settled`,
      icon: ArchiveIcon,
      section: "settled",
      threads: partitions.settled,
      emptyLabel: gt`No archived sessions`,
    },
    {
      id: "in-progress",
      title: gt`In progress`,
      icon: CircleDotIcon,
      section: "active",
      threads: partitions.inProgress,
      emptyLabel: gt`No active sessions`,
    },
    {
      id: "finished",
      title: gt`Finished`,
      icon: CheckCircle2Icon,
      section: "settled",
      threads: partitions.finished,
      emptyLabel: gt`No recently settled sessions`,
    },
  ];

  return (
    <div
      className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-hidden px-2 pb-2"
      data-testid="sidebar-kanban-view"
    >
      {columns.map((column) => {
        const Icon = column.icon;
        return (
          <div
            key={column.id}
            className="flex min-h-0 flex-col rounded-lg border border-sidebar-border/60 bg-sidebar/50"
          >
            <div className="flex items-center justify-between gap-1.5 border-b border-sidebar-border/60 px-2.5 py-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Icon className="size-3.5 shrink-0 text-sidebar-muted-foreground" />
                <span className="truncate text-xs font-semibold text-sidebar-foreground">
                  {column.title}
                </span>
              </div>
              <span className="rounded-full bg-sidebar-control-surface px-1.5 py-0.25 font-mono text-3xs text-sidebar-muted-foreground">
                {column.threads.length}
              </span>
            </div>

            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">
              {column.threads.length === 0 ? (
                <li className="list-none px-2 py-6 text-center text-2xs text-sidebar-muted-foreground">
                  {column.emptyLabel}
                </li>
              ) : (
                column.threads.map((thread) => renderThreadRow(thread, column.section))
              )}

              {column.id === "settled" && hasMoreSettled ? (
                <li className="list-none pt-1">
                  <Button variant="ghost" size="xs" className="w-full" onClick={onLoadMoreSettled}>
                    {gt`Load more`}
                  </Button>
                </li>
              ) : null}
            </ul>
          </div>
        );
      })}
    </div>
  );
});

export const SidebarArchiveLeftRail = memo(function SidebarArchiveLeftRail({
  settledThreads,
  archiveOpen,
  onToggleArchiveOpen,
  onExpandKanban,
  hasMoreSettled,
  onLoadMoreSettled,
  renderThreadRow,
}: {
  readonly settledThreads: ReadonlyArray<EnvironmentThreadShell>;
  readonly archiveOpen: boolean;
  readonly onToggleArchiveOpen: () => void;
  readonly onExpandKanban: () => void;
  readonly hasMoreSettled: boolean;
  readonly onLoadMoreSettled: () => void;
  readonly renderThreadRow: (thread: EnvironmentThreadShell, section: SidebarSection) => ReactNode;
}) {
  const gt = useGT();

  return (
    <div
      className="flex min-h-0 shrink-0 border-r border-sidebar-border/60"
      data-testid="sidebar-archive-left"
    >
      <div className="flex w-8 shrink-0 flex-col items-center gap-2 py-2">
        <SharedTooltipTrigger
          render={<span className="flex" />}
          label={
            archiveOpen ? gt`Hide archive` : gt`Show archive (${{ count: settledThreads.length }})`
          }
          side="right"
        >
          <Button
            type="button"
            size="icon-sm"
            variant={archiveOpen ? "secondary" : "ghost"}
            aria-label={gt`Toggle archive`}
            aria-pressed={archiveOpen}
            onClick={onToggleArchiveOpen}
            className="relative"
          >
            <ArchiveIcon className="size-3.5" />
            {settledThreads.length > 0 ? (
              <span className="absolute -right-0.5 -bottom-0.5 rounded-full bg-sidebar-control-surface px-1 font-mono text-5xs text-sidebar-muted-foreground ring-1 ring-sidebar-border">
                {settledThreads.length > 99 ? "99+" : settledThreads.length}
              </span>
            ) : null}
          </Button>
        </SharedTooltipTrigger>

        <SharedTooltipTrigger
          render={<span className="flex" />}
          label={gt`Open Kanban view`}
          side="right"
        >
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Open Kanban view`}
            onClick={onExpandKanban}
          >
            <Columns3Icon className="size-3.5" />
          </Button>
        </SharedTooltipTrigger>
      </div>

      {archiveOpen ? (
        <div className="flex min-h-0 w-44 flex-col border-l border-sidebar-border/60 bg-sidebar/40">
          <div className="flex items-center justify-between gap-1 border-b border-sidebar-border/60 px-2 py-1.5">
            <span className="truncate text-2xs font-semibold text-sidebar-foreground">
              {gt`Archive`}
            </span>
            <button
              type="button"
              onClick={onToggleArchiveOpen}
              aria-label={gt`Collapse archive`}
              className="rounded p-0.5 text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
            >
              <ChevronRightIcon className="size-3.5 rotate-180" />
            </button>
          </div>
          <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1">
            {settledThreads.length === 0 ? (
              <li className="list-none px-2 py-4 text-center text-2xs text-sidebar-muted-foreground">
                {gt`No archived sessions`}
              </li>
            ) : (
              settledThreads.map((thread) => renderThreadRow(thread, "settled"))
            )}
            {hasMoreSettled ? (
              <li className="list-none pt-1">
                <Button variant="ghost" size="xs" className="w-full" onClick={onLoadMoreSettled}>
                  {gt`Load more`}
                </Button>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
});
