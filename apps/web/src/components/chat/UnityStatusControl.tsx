import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type {
  EnvironmentId,
  ProjectId,
  UnityResourceAssetKind,
  UnityStatus,
} from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import {
  BoxIcon,
  BoxesIcon,
  ClapperboardIcon,
  CpuIcon,
  FileCodeIcon,
  FileIcon,
  FileTextIcon,
  FolderOpenIcon,
  ImageIcon,
  LayersIcon,
  MusicIcon,
  PaletteIcon,
  PlugIcon,
  RefreshCwIcon,
} from "lucide-react";
import { memo, useState } from "react";

import { cn } from "~/lib/utils";
import { primaryEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { unityStatusQuery } from "~/state/projects";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function formatRamBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function AssetKindIcon({ kind }: { kind: UnityResourceAssetKind }) {
  switch (kind) {
    case "prefab":
      return <BoxIcon className="size-4 text-info" />;
    case "image":
      return <ImageIcon className="size-4 text-success" />;
    case "material":
      return <PaletteIcon className="size-4 text-warning" />;
    case "audio":
      return <MusicIcon className="size-4 text-guest" />;
    case "scriptable-object":
      return <LayersIcon className="size-4 text-info" />;
    case "scene":
      return <ClapperboardIcon className="size-4 text-warning" />;
    case "shader":
      return <FileCodeIcon className="size-4 text-success" />;
    case "model":
      return <BoxesIcon className="size-4 text-info" />;
    case "data":
      return <FileTextIcon className="size-4 text-muted-foreground" />;
    default:
      return <FileIcon className="size-4 text-muted-foreground" />;
  }
}

export interface UnityStatusControlProps {
  environmentId?: EnvironmentId | null | undefined;
  projectId?: ProjectId | null | undefined;
  projectCwd?: string | null | undefined;
  onOpenPanel?: (() => void) | undefined;
}

export const UnityStatusControl = memo(function UnityStatusControl({
  environmentId,
  projectId,
  projectCwd,
  onOpenPanel,
}: UnityStatusControlProps) {
  const primaryEnvironmentId = useAtomValue(primaryEnvironmentIdAtom);
  const targetEnvironmentId = environmentId ?? primaryEnvironmentId;
  if (!targetEnvironmentId) return null;
  return (
    <UnityStatusControlInner
      targetEnvironmentId={targetEnvironmentId}
      projectId={projectId}
      projectCwd={projectCwd}
      onOpenPanel={onOpenPanel}
    />
  );
});

const UnityStatusControlInner = memo(function UnityStatusControlInner({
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

  const queryAtom = unityStatusQuery({
    environmentId: targetEnvironmentId,
    input: {
      ...(projectCwd ? { projectCwd } : {}),
      ...(projectId ? { projectId } : {}),
    },
  });

  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status: UnityStatus | null = AsyncResult.isSuccess(result) ? result.value : null;
  const isLoading = AsyncResult.isWaiting(result);

  const hasRunningEditor = (status?.editors.length ?? 0) > 0;
  const hasConnectedMcp = status?.mcpServers.some((server) => server.reachable === true) ?? false;

  if (onOpenPanel) {
    return (
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={gt`Open Unity panel`}
        side="bottom"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={gt`Open Unity panel`}
          className="relative shrink-0 [-webkit-app-region:no-drag]"
          data-unity-status-toggle
          onClick={onOpenPanel}
        >
          <BoxIcon className="size-4" />
          {hasRunningEditor || hasConnectedMcp ? (
            <span
              aria-hidden
              className={cn(
                "absolute top-1.5 right-1.5 size-1.5 rounded-full",
                hasConnectedMcp ? "bg-success" : "bg-warning",
              )}
            />
          ) : null}
        </Button>
      </SharedTooltipTrigger>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={<span className="flex shrink-0" />}
        label={gt`Unity Editor & MCP status`}
        side="bottom"
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={gt`Unity Editor & MCP status`}
              className="relative shrink-0 [-webkit-app-region:no-drag]"
              data-unity-status-toggle
            >
              <BoxIcon className="size-4" />
              {hasRunningEditor || hasConnectedMcp ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-1.5 right-1.5 size-1.5 rounded-full",
                    hasConnectedMcp ? "bg-success" : "bg-warning",
                  )}
                />
              ) : null}
            </Button>
          }
        />
      </SharedTooltipTrigger>

      <PopoverPopup
        align="end"
        sideOffset={6}
        className="w-[min(28rem,calc(100vw-2rem))] max-h-[min(36rem,calc(100dvh-5rem))] overflow-y-auto"
      >
        <div className="flex flex-col gap-3 p-3">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
            <div className="flex min-w-0 items-center gap-2">
              <BoxIcon className="size-4 shrink-0 text-foreground" />
              <span className="truncate text-sm font-medium text-foreground">
                {gt`Unity Status`}
              </span>
              {status?.project?.unityVersion ? (
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                  {status.project.unityVersion}
                </span>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={gt`Refresh Unity status`}
              onClick={() => refresh()}
              disabled={isLoading}
            >
              <RefreshCwIcon className={cn("size-3.5", isLoading && "animate-spin")} />
            </Button>
          </div>

          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <CpuIcon className="size-3.5" />
                {gt`Running Editors`}
              </span>
              <span className="tabular-nums">{status?.editors.length ?? 0}</span>
            </div>
            {status && status.editors.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {status.editors.map((editor) => (
                  <div
                    key={editor.pid}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/60 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">
                        {editor.projectName ?? gt`Unity Editor`}
                      </div>
                      <div className="truncate text-2xs text-muted-foreground">
                        {[
                          `PID ${editor.pid}`,
                          editor.version ? `Unity ${editor.version}` : null,
                          editor.projectPath ?? null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-md bg-background/70 px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-foreground">
                      {formatRamBytes(editor.rssBytes)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-border/50 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
                {isLoading ? gt`Checking running Unity Editors…` : gt`No Unity Editor running`}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <PlugIcon className="size-3.5" />
                {gt`Unity MCP`}
              </span>
              <span className="tabular-nums">{status?.mcpServers.length ?? 0}</span>
            </div>
            {status && status.mcpServers.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {status.mcpServers.map((server) => (
                  <div
                    key={`${server.source}:${server.name}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/60 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-foreground">
                          {server.name}
                        </span>
                        <span className="rounded bg-background/70 px-1 py-0.5 text-3xs uppercase text-muted-foreground">
                          {server.transport}
                        </span>
                      </div>
                      {server.endpoint ? (
                        <div className="truncate font-mono text-2xs text-muted-foreground">
                          {server.endpoint}
                        </div>
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-2xs font-medium",
                        server.reachable === true
                          ? "bg-success/15 text-success-foreground"
                          : server.reachable === false
                            ? "bg-destructive/15 text-destructive-foreground"
                            : "bg-background/70 text-muted-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          server.reachable === true
                            ? "bg-success"
                            : server.reachable === false
                              ? "bg-destructive"
                              : "bg-muted-foreground",
                        )}
                      />
                      {server.statusLabel}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-border/50 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
                {gt`No Unity MCP server configured`}
              </div>
            )}
          </section>

          {status?.project ? (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <FolderOpenIcon className="size-3.5" />
                  {gt`Resources`}
                </span>
                <span className="tabular-nums">
                  {status.project.resourcesDirectories.reduce(
                    (sum, dir) => sum + dir.totalCount,
                    0,
                  )}
                </span>
              </div>

              {status.project.resourcesDirectories.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                  {status.project.resourcesDirectories.map((dir) => (
                    <div key={dir.relativePath} className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                        <span className="truncate font-mono">{dir.relativePath}</span>
                        <span className="shrink-0 tabular-nums">{dir.totalCount}</span>
                      </div>
                      {dir.assets.length > 0 ? (
                        <div className="grid grid-cols-3 gap-1.5">
                          {dir.assets.map((asset) => (
                            <div
                              key={asset.relativePath}
                              className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/50 p-2 transition-colors hover:bg-accent"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <AssetKindIcon kind={asset.kind} />
                                <span className="truncate font-mono text-3xs text-muted-foreground">
                                  {asset.extension || gt`file`}
                                </span>
                              </div>
                              <div className="truncate text-xs font-medium text-foreground">
                                {asset.name}
                              </div>
                              <div className="truncate font-mono text-3xs text-muted-foreground">
                                {formatAssetSize(asset.sizeBytes)}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-lg border border-border/40 bg-muted/20 px-2.5 py-1.5 text-2xs text-muted-foreground">
                          {gt`Empty`}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-border/50 bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
                  {gt`No Resources folders found in Assets/`}
                </div>
              )}
            </section>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
});
