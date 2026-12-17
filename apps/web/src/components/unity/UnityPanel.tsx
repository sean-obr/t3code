import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentId,
  ProjectId,
  ScopedThreadRef,
  UnityConsoleEntry,
  UnityResourceAsset,
  UnityResourceAssetKind,
  UnityStatus,
} from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import {
  AlertTriangleIcon,
  BoxIcon,
  BoxesIcon,
  CheckIcon,
  ClapperboardIcon,
  CopyIcon,
  CpuIcon,
  FileCodeIcon,
  FileIcon,
  FileTextIcon,
  FolderOpenIcon,
  ImageIcon,
  LayersIcon,
  MusicIcon,
  PackageIcon,
  PaletteIcon,
  PlayIcon,
  PlugIcon,
  RadioIcon,
  RefreshCwIcon,
  SearchIcon,
  SendIcon,
  TerminalIcon,
  XCircleIcon,
} from "lucide-react";
import { memo, useEffect, useState } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { cn } from "~/lib/utils";
import { unityInstallBridge, unityStatusQuery } from "~/state/projects";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";

type UnityPanelTab = "overview" | "playmode" | "console" | "resources" | "packages";
type ConsoleFilter = "all" | "error" | "warning";

function formatRamBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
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

export interface UnityPanelProps {
  environmentId: EnvironmentId;
  projectId?: ProjectId | undefined;
  workspaceRoot?: string | null | undefined;
  threadRef: ScopedThreadRef;
  onOpenFile?: ((relativePath: string) => void) | undefined;
}

export const UnityPanel = memo(function UnityPanel({
  environmentId,
  projectId,
  workspaceRoot,
  threadRef,
  onOpenFile,
}: UnityPanelProps) {
  const gt = useGT();
  const [activeTab, setActiveTab] = useState<UnityPanelTab>("overview");
  const [consoleFilter, setConsoleFilter] = useState<ConsoleFilter>("all");
  const [resourceQuery, setResourceQuery] = useState("");
  const [copiedPath, setCopiedPath] = useState<string | null>(null);
  const [livePlayMode, setLivePlayMode] = useState(true);
  const [bridgeInstallMsg, setBridgeInstallMsg] = useState<string | null>(null);
  const [isInstallingBridge, setIsInstallingBridge] = useState(false);

  const installBridge = useAtomCommand(unityInstallBridge, { reportFailure: false });

  const queryAtom = unityStatusQuery({
    environmentId,
    input: {
      ...(workspaceRoot ? { projectCwd: workspaceRoot } : {}),
      ...(projectId ? { projectId } : {}),
    },
  });

  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status: UnityStatus | null = AsyncResult.isSuccess(result) ? result.value : null;
  const isLoading = AsyncResult.isWaiting(result);

  const playMode = status?.playMode;
  const playModeLogs = playMode?.logs ?? [];

  useEffect(() => {
    if (activeTab !== "playmode" || !livePlayMode) return;
    const id = window.setInterval(() => {
      refresh();
    }, 750);
    return () => window.clearInterval(id);
  }, [activeTab, livePlayMode, refresh]);

  const handleInstallBridge = () => {
    if (!workspaceRoot || isInstallingBridge) return;
    setIsInstallingBridge(true);
    setBridgeInstallMsg(null);
    void installBridge({ environmentId, input: { projectCwd: workspaceRoot } }).then((res) => {
      setIsInstallingBridge(false);
      if (res._tag === "Success") {
        setBridgeInstallMsg(gt`Installed Assets/Editor/MelonBrewBridge.cs`);
        refresh();
      } else {
        setBridgeInstallMsg(gt`Failed to install Unity bridge.`);
      }
    });
  };

  const consoleEntries = status?.consoleEntries ?? [];
  const filteredConsole =
    consoleFilter === "all"
      ? consoleEntries
      : consoleEntries.filter((entry) => entry.level === consoleFilter);

  const errorCount = consoleEntries.filter((entry) => entry.level === "error").length;

  const totalResourcesCount =
    status?.project?.resourcesDirectories.reduce((sum, dir) => sum + dir.totalCount, 0) ?? 0;

  const dirs = status?.project?.resourcesDirectories ?? [];
  const normalizedQuery = resourceQuery.trim().toLowerCase();
  const filteredDirectories = normalizedQuery
    ? dirs
        .map((dir) => ({
          ...dir,
          assets: dir.assets.filter(
            (asset) =>
              asset.name.toLowerCase().includes(normalizedQuery) ||
              asset.resourcePath.toLowerCase().includes(normalizedQuery) ||
              asset.extension.toLowerCase().includes(normalizedQuery),
          ),
        }))
        .filter((dir) => dir.assets.length > 0)
    : dirs;

  const handleCopyResourceLoad = (asset: UnityResourceAsset) => {
    const snippet = `Resources.Load("${asset.resourcePath}")`;
    void navigator.clipboard?.writeText(snippet);
    setCopiedPath(asset.relativePath);
    window.setTimeout(() => {
      setCopiedPath((current) => (current === asset.relativePath ? null : current));
    }, 1500);
  };

  const handleSendErrorToServant = (entry: UnityConsoleEntry) => {
    const text = entry.stackTrace
      ? `Fix this Unity ${entry.level}:\n\`\`\`\n${entry.message}\n${entry.stackTrace}\n\`\`\`\n`
      : `Fix this Unity ${entry.level}:\n\`\`\`\n${entry.message}\n\`\`\`\n`;
    const store = useComposerDraftStore.getState();
    const existing = store.draftsByThreadKey[scopedThreadKey(threadRef)]?.prompt ?? "";
    const nextPrompt = existing.trim().length > 0 ? `${existing.trimEnd()}\n\n${text}` : text;
    store.setPrompt(threadRef, nextPrompt);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 flex-col gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <BoxIcon className="size-4 shrink-0 text-foreground" />
            <span className="truncate text-sm font-medium text-foreground">
              {status?.project?.projectName ?? gt`Unity`}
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

        <div className="flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: "overview", label: gt`Overview`, icon: CpuIcon, badge: null },
              {
                id: "playmode",
                label: gt`Play Mode`,
                icon: PlayIcon,
                badge: playMode?.state === "playing" ? 1 : null,
              },
              {
                id: "console",
                label: gt`Console`,
                icon: TerminalIcon,
                badge: errorCount > 0 ? errorCount : null,
              },
              {
                id: "resources",
                label: gt`Resources`,
                icon: FolderOpenIcon,
                badge: totalResourcesCount > 0 ? totalResourcesCount : null,
              },
              {
                id: "packages",
                label: gt`Packages`,
                icon: PackageIcon,
                badge: status?.project?.packages?.length ?? null,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors",
                  active
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                <span>{tab.label}</span>
                {tab.badge !== null && tab.badge > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-px font-mono text-3xs tabular-nums",
                      tab.id === "console" && errorCount > 0
                        ? "bg-destructive/20 text-destructive-foreground"
                        : "bg-background/70 text-muted-foreground",
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {activeTab === "overview" ? (
          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <CpuIcon className="size-3.5" />
                  {gt`Running Unity Editors`}
                </span>
                <span className="tabular-nums">{status?.editors.length ?? 0}</span>
              </div>
              {status && status.editors.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {status.editors.map((editor) => (
                    <div
                      key={editor.pid}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/50 px-3 py-2.5"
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
                      <span className="shrink-0 rounded-md bg-background/80 px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-foreground">
                        {formatRamBytes(editor.rssBytes)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  {isLoading ? gt`Checking running Unity Editors…` : gt`No Unity Editor running`}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <PlugIcon className="size-3.5" />
                  {gt`Unity MCP Connections`}
                </span>
                <span className="tabular-nums">{status?.mcpServers.length ?? 0}</span>
              </div>
              {status && status.mcpServers.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {status.mcpServers.map((server) => (
                    <div
                      key={`${server.source}:${server.name}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/50 px-3 py-2.5"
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
                <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                  {gt`No Unity MCP server configured. Add one in Settings → Tools & MCP or .mcp.json.`}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {activeTab === "console" ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: "all", label: gt`All` },
                  { id: "error", label: gt`Errors` },
                  { id: "warning", label: gt`Warnings` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setConsoleFilter(item.id)}
                  className={cn(
                    "cursor-pointer rounded-md px-2 py-1 text-xs font-medium transition-colors",
                    consoleFilter === item.id
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {filteredConsole.length > 0 ? (
              <div className="flex flex-col gap-2">
                {filteredConsole.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-1.5 rounded-xl border border-border/70 bg-muted/40 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-1.5">
                        {entry.level === "error" ? (
                          <XCircleIcon className="mt-0.5 size-3.5 shrink-0 text-destructive-foreground" />
                        ) : (
                          <AlertTriangleIcon className="mt-0.5 size-3.5 shrink-0 text-warning-foreground" />
                        )}
                        <span className="break-words font-mono text-xs text-foreground">
                          {entry.message}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="shrink-0"
                        onClick={() => handleSendErrorToServant(entry)}
                      >
                        <SendIcon className="size-3" />
                        {gt`Ask Servant`}
                      </Button>
                    </div>
                    {entry.stackTrace ? (
                      <pre className="max-h-28 overflow-auto rounded-lg bg-background/60 p-2 font-mono text-2xs text-muted-foreground">
                        {entry.stackTrace}
                      </pre>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                {gt`No recent errors or warnings found in Unity Editor.log.`}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === "resources" ? (
          <div className="flex flex-col gap-3">
            {status?.project ? (
              <>
                <div className="relative">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={resourceQuery}
                    onChange={(event) => setResourceQuery(event.target.value)}
                    placeholder={gt`Filter Resources assets…`}
                    className="h-8 w-full rounded-lg border border-border bg-muted/50 pr-2.5 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                  />
                </div>

                {filteredDirectories.length > 0 ? (
                  <div className="flex flex-col gap-3">
                    {filteredDirectories.map((dir) => (
                      <div key={dir.relativePath} className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                          <span className="truncate font-mono">{dir.relativePath}</span>
                          <span className="shrink-0 tabular-nums">{dir.assets.length}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {dir.assets.map((asset) => {
                            const isCopied = copiedPath === asset.relativePath;
                            return (
                              <div
                                key={asset.relativePath}
                                className="group flex flex-col gap-1 rounded-xl border border-border/60 bg-muted/50 p-2 transition-colors hover:bg-accent"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <AssetKindIcon kind={asset.kind} />
                                  <button
                                    type="button"
                                    onClick={() => handleCopyResourceLoad(asset)}
                                    aria-label={gt`Copy Resources.Load path`}
                                    className="cursor-pointer rounded p-0.5 text-muted-foreground opacity-70 transition-opacity hover:bg-background/70 hover:text-foreground group-hover:opacity-100"
                                  >
                                    {isCopied ? (
                                      <CheckIcon className="size-3 text-success" />
                                    ) : (
                                      <CopyIcon className="size-3" />
                                    )}
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onOpenFile?.(asset.relativePath)}
                                  className="cursor-pointer text-left"
                                >
                                  <div className="truncate text-xs font-medium text-foreground">
                                    {asset.name}
                                  </div>
                                  <div className="flex items-center justify-between gap-1 font-mono text-3xs text-muted-foreground">
                                    <span className="truncate">{asset.extension || gt`file`}</span>
                                    <span className="shrink-0">
                                      {formatAssetSize(asset.sizeBytes)}
                                    </span>
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                    {resourceQuery.trim()
                      ? gt`No Resources assets match your filter.`
                      : gt`No Resources folders found in Assets/.`}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                {gt`Active project is not a Unity project.`}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === "packages" ? (
          <div className="flex flex-col gap-4">
            {status?.project ? (
              <>
                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                    <span>{gt`Build Scenes`}</span>
                    <span className="tabular-nums">{status.project.buildScenes?.length ?? 0}</span>
                  </div>
                  {status.project.buildScenes && status.project.buildScenes.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {status.project.buildScenes.map((scene) => (
                        <button
                          key={scene.path}
                          type="button"
                          onClick={() => onOpenFile?.(scene.path)}
                          className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1.5 text-left transition-colors hover:bg-accent"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium text-foreground">
                              {scene.name}
                            </div>
                            <div className="truncate font-mono text-3xs text-muted-foreground">
                              {scene.path}
                            </div>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-full px-2 py-0.5 text-3xs font-medium",
                              scene.enabled
                                ? "bg-success/15 text-success-foreground"
                                : "bg-background/70 text-muted-foreground",
                            )}
                          >
                            {scene.enabled ? gt`Enabled` : gt`Disabled`}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      {gt`No build scenes in EditorBuildSettings.asset.`}
                    </div>
                  )}
                </section>

                <section className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                    <span>{gt`UPM Packages`}</span>
                    <span className="tabular-nums">{status.project.packages?.length ?? 0}</span>
                  </div>
                  {status.project.packages && status.project.packages.length > 0 ? (
                    <div className="flex flex-col gap-1">
                      {status.project.packages.map((pkg) => (
                        <div
                          key={pkg.name}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/50 bg-muted/30 px-2.5 py-1.5 text-xs"
                        >
                          <span className="truncate font-mono text-foreground">{pkg.name}</span>
                          <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                            {pkg.version}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                      {gt`No packages found in Packages/manifest.json.`}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                {gt`Active project is not a Unity project.`}
              </div>
            )}
          </div>
        ) : null}

        {activeTab === "playmode" ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium",
                    playMode?.state === "playing"
                      ? "bg-success/15 text-success"
                      : playMode?.state === "paused"
                        ? "bg-warning/15 text-warning"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  <RadioIcon className="size-3" />
                  {playMode?.state === "playing"
                    ? gt`Playing`
                    : playMode?.state === "paused"
                      ? gt`Paused`
                      : gt`Stopped`}
                </span>
                {playMode?.scene ? (
                  <span className="truncate font-mono text-xs text-foreground">
                    {playMode.scene}
                  </span>
                ) : null}
                {playMode?.fps !== null && playMode?.fps !== undefined ? (
                  <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-2xs text-muted-foreground tabular-nums">
                    {Math.round(playMode.fps)} FPS
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant={livePlayMode ? "secondary" : "ghost"}
                  size="xs"
                  onClick={() => setLivePlayMode((current) => !current)}
                >
                  {livePlayMode ? gt`Live (750ms)` : gt`Paused Feed`}
                </Button>
                {workspaceRoot ? (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleInstallBridge}
                    disabled={isInstallingBridge}
                  >
                    {isInstallingBridge
                      ? gt`Installing…`
                      : playMode?.bridgeInstalled
                        ? gt`Update Bridge`
                        : gt`Install Unity Bridge`}
                  </Button>
                ) : null}
              </div>
            </div>

            {bridgeInstallMsg ? (
              <div className="rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-foreground">
                {bridgeInstallMsg}
              </div>
            ) : null}

            {!playMode?.bridgeInstalled ? (
              <div className="rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
                {gt`Install Assets/Editor/MelonBrewBridge.cs to stream live Play Mode logs and Game View frames directly to MelonBrew and your servants.`}
              </div>
            ) : null}

            <section className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>{gt`Game View`}</span>
              </div>
              {playMode?.frameDataUrl ? (
                <div className="overflow-hidden rounded-xl border border-border/60 bg-black">
                  <img
                    src={playMode.frameDataUrl}
                    alt={gt`Unity Game View frame`}
                    className="block h-auto w-full object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-border/60 bg-muted/20 px-3 text-center text-xs text-muted-foreground">
                  {gt`No Game View frame received yet. Enter Play Mode in Unity with MelonBrewBridge installed.`}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>{gt`Live Play Mode Console`}</span>
                <span className="tabular-nums">{playModeLogs.length}</span>
              </div>
              {playModeLogs.length === 0 ? (
                <div className="rounded-xl border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground">
                  {gt`No live Play Mode logs streamed yet.`}
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {playModeLogs
                    .slice()
                    .reverse()
                    .slice(0, 60)
                    .map((entry) => (
                      <div
                        key={entry.seq}
                        className={cn(
                          "rounded-xl border px-2.5 py-2 text-xs",
                          entry.level === "error"
                            ? "border-destructive/40 bg-destructive/10"
                            : entry.level === "warning"
                              ? "border-warning/40 bg-warning/10"
                              : "border-border/50 bg-muted/25",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 font-mono text-3xs text-muted-foreground">
                              <span>#{entry.seq}</span>
                              <span>{entry.level.toUpperCase()}</span>
                            </div>
                            <p className="mt-0.5 break-words font-mono text-2xs text-foreground">
                              {entry.message}
                            </p>
                          </div>
                          {entry.level !== "info" ? (
                            <Button
                              variant="ghost"
                              size="xs"
                              className="shrink-0"
                              onClick={() =>
                                handleSendErrorToServant({
                                  id: `playmode-${entry.seq}`,
                                  level: entry.level === "error" ? "error" : "warning",
                                  message: entry.message,
                                  ...(entry.stackTrace ? { stackTrace: entry.stackTrace } : {}),
                                })
                              }
                            >
                              <span className="inline-flex items-center gap-1">
                                <SendIcon className="size-3" />
                                {gt`Send to Servant`}
                              </span>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
});
