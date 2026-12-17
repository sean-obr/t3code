import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { formatUnityAssetSize, formatUnityRamBytes } from "@t3tools/client-runtime/state/unity";
import type { UnityResourceAssetKind } from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { useRoute } from "nitro-ui-navigation";
import { Image, View } from "nitro-ui-renderer";
import { useEffect, useState } from "react";

import { useMessages } from "../../i18n/messages.ts";
import type { DetailRoutes } from "../../routes.ts";
import { unityInstallBridge, unityStatusQuery } from "../../state/projects.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { Button } from "../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../ui/Grouped.tsx";
import { imageLoaderFor } from "../../ui/RemoteImage.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useThreadWorkspace } from "../files/threadWorkspace.ts";

function assetIcon(kind: UnityResourceAssetKind): string {
  switch (kind) {
    case "prefab":
      return "cube";
    case "image":
      return "photo";
    case "material":
      return "paintpalette";
    case "audio":
      return "waveform";
    case "scriptable-object":
      return "square.stack.3d.up";
    case "scene":
      return "film";
    case "shader":
      return "chevron.left.forwardslash.chevron.right";
    case "model":
      return "cube.transparent";
    default:
      return "doc";
  }
}

export function ThreadUnityScreen() {
  const m = useMessages();
  const theme = useTheme();
  const params = useRoute().params as DetailRoutes["ThreadUnity"];
  const { cwd, thread } = useThreadWorkspace(params);
  const projectId = thread?.projection.thread.projectId;
  const queryAtom = unityStatusQuery({
    environmentId: params.environmentId,
    input: {
      ...(cwd ? { projectCwd: cwd } : {}),
      ...(projectId ? { projectId } : {}),
    },
  });
  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status = AsyncResult.isSuccess(result) ? result.value : null;
  const playMode = status?.playMode;

  const [livePlayMode, setLivePlayMode] = useState(true);
  const [isInstallingBridge, setIsInstallingBridge] = useState(false);
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!livePlayMode) return;
    const id = setInterval(() => {
      refresh();
    }, 750);
    return () => clearInterval(id);
  }, [livePlayMode, refresh]);

  const handleInstallBridge = () => {
    if (!cwd || isInstallingBridge) return;
    setIsInstallingBridge(true);
    setBridgeMessage(null);
    void runAtomCommand(
      appAtomRegistry,
      unityInstallBridge,
      { environmentId: params.environmentId, input: { projectCwd: cwd } },
      { reportFailure: false },
    ).then((res) => {
      setIsInstallingBridge(false);
      if (res._tag === "Success") {
        setBridgeMessage(m(msg("Installed Assets/Editor/MelonBrewBridge.cs")));
        refresh();
      } else {
        setBridgeMessage(m(msg("Failed to install Unity bridge.")));
      }
    });
  };

  return (
    <ScrollPage>
      <View layout={{ flexDirection: "row", justifyContent: "flex-end", paddingBottom: 4 }}>
        <Button label={m(msg("Refresh"))} icon="arrow.clockwise" onPress={() => refresh()} />
      </View>

      {AsyncResult.isInitial(result) && status === null ? (
        <GroupedSection title={m(msg("Unity"))}>
          <GroupedRow title={m(msg("Inspecting Unity project…"))} />
        </GroupedSection>
      ) : null}

      {AsyncResult.isFailure(result) && status === null ? (
        <GroupedSection title={m(msg("Unity"))}>
          <GroupedRow title={m(msg("Could not read Unity status"))} tint={theme.danger} />
        </GroupedSection>
      ) : null}

      {status !== null ? (
        <>
          <GroupedSection title={m(msg("Project & Editor"))}>
            {status.project ? (
              <GroupedRow
                icon="cube"
                title={status.project.projectName}
                subtitle={status.project.rootPath}
                detail={status.project.unityVersion ?? m(msg("Unknown version"))}
              />
            ) : (
              <GroupedRow icon="cube" title={m(msg("No Unity project detected"))} />
            )}
            {status.editors.length === 0 ? (
              <GroupedRow icon="cpu" title={m(msg("Editor not running"))} />
            ) : (
              status.editors.map((editor) => (
                <GroupedRow
                  key={editor.pid}
                  icon="cpu"
                  title={editor.projectName ?? m(msg("Unity Editor"))}
                  subtitle={`PID ${editor.pid}${editor.version ? ` · ${editor.version}` : ""}`}
                  detail={formatUnityRamBytes(editor.rssBytes)}
                />
              ))
            )}
          </GroupedSection>

          <GroupedSection title={m(msg("Play Mode"))}>
            <GroupedRow
              icon="play"
              title={
                playMode?.state === "playing"
                  ? m(msg("Playing"))
                  : playMode?.state === "paused"
                    ? m(msg("Paused"))
                    : m(msg("Stopped"))
              }
              subtitle={
                playMode?.scene ??
                (playMode?.bridgeInstalled
                  ? m(msg("MelonBrewBridge installed"))
                  : m(msg("MelonBrewBridge not installed")))
              }
              detail={
                playMode?.fps !== null && playMode?.fps !== undefined
                  ? `${Math.round(playMode.fps)} FPS`
                  : undefined
              }
              tint={
                playMode?.state === "playing"
                  ? theme.done
                  : playMode?.state === "paused"
                    ? theme.warning
                    : undefined
              }
            />
            {bridgeMessage ? <GroupedRow icon="checkmark.circle" title={bridgeMessage} /> : null}
          </GroupedSection>

          <View layout={{ flexDirection: "row", gap: 8, paddingBottom: 4 }}>
            <Button
              label={livePlayMode ? m(msg("Live (750ms)")) : m(msg("Paused Feed"))}
              icon={livePlayMode ? "pause" : "play"}
              onPress={() => setLivePlayMode((current) => !current)}
            />
            {cwd ? (
              <Button
                label={
                  isInstallingBridge
                    ? m(msg("Installing…"))
                    : playMode?.bridgeInstalled
                      ? m(msg("Update Bridge"))
                      : m(msg("Install Bridge"))
                }
                icon="arrow.down.circle"
                onPress={handleInstallBridge}
              />
            ) : null}
          </View>

          {playMode?.frameDataUrl ? (
            <View
              layout={{ width: "100%", height: 190, overflow: "hidden" }}
              style={{ cornerRadius: 12, background: "#000000" }}
            >
              <Image
                image={imageLoaderFor(playMode.frameDataUrl)}
                resizeMode="contain"
                layout={{ width: "100%", height: 190 }}
              />
            </View>
          ) : null}

          {playMode && playMode.logs.length > 0 ? (
            <GroupedSection title={m(msg("Live Play Mode Console"))}>
              {playMode.logs
                .slice()
                .reverse()
                .slice(0, 20)
                .map((entry) => (
                  <GroupedRow
                    key={String(entry.seq)}
                    icon={
                      entry.level === "error"
                        ? "xmark.octagon"
                        : entry.level === "warning"
                          ? "exclamationmark.triangle"
                          : "info.circle"
                    }
                    title={entry.message}
                    subtitle={`#${entry.seq} · ${entry.level.toUpperCase()}`}
                    tint={
                      entry.level === "error"
                        ? theme.danger
                        : entry.level === "warning"
                          ? theme.warning
                          : undefined
                    }
                  />
                ))}
            </GroupedSection>
          ) : null}

          <GroupedSection title={m(msg("Unity MCP Servers"))}>
            {status.mcpServers.length === 0 ? (
              <GroupedRow icon="network" title={m(msg("No Unity MCP servers configured"))} />
            ) : (
              status.mcpServers.map((server) => (
                <GroupedRow
                  key={`${server.source}:${server.name}`}
                  icon="network"
                  title={server.name}
                  subtitle={`${server.transport}${server.endpoint ? ` · ${server.endpoint}` : ""}`}
                  detail={server.statusLabel}
                  tint={
                    server.reachable === true
                      ? theme.done
                      : server.reachable === false
                        ? theme.danger
                        : undefined
                  }
                />
              ))
            )}
          </GroupedSection>

          {status.project?.buildScenes && status.project.buildScenes.length > 0 ? (
            <GroupedSection title={m(msg("Build Scenes"))}>
              {status.project.buildScenes.map((scene) => (
                <GroupedRow
                  key={scene.path}
                  icon="film"
                  title={scene.name}
                  subtitle={scene.path}
                  detail={scene.enabled ? m(msg("Enabled")) : m(msg("Disabled"))}
                />
              ))}
            </GroupedSection>
          ) : null}

          {status.project && status.project.resourcesDirectories.length > 0 ? (
            <GroupedSection title={m(msg("Resources"))}>
              {status.project.resourcesDirectories.flatMap((dir) =>
                dir.assets
                  .slice(0, 30)
                  .map((asset) => (
                    <GroupedRow
                      key={asset.relativePath}
                      icon={assetIcon(asset.kind)}
                      title={asset.name}
                      subtitle={asset.resourcePath}
                      detail={formatUnityAssetSize(asset.sizeBytes)}
                    />
                  )),
              )}
            </GroupedSection>
          ) : null}

          {status.consoleEntries && status.consoleEntries.length > 0 ? (
            <GroupedSection title={m(msg("Console"))}>
              {status.consoleEntries.slice(0, 25).map((entry) => (
                <GroupedRow
                  key={entry.id}
                  icon={
                    entry.level === "error"
                      ? "xmark.octagon"
                      : entry.level === "warning"
                        ? "exclamationmark.triangle"
                        : "info.circle"
                  }
                  title={entry.message}
                  subtitle={entry.stackTrace}
                  tint={
                    entry.level === "error"
                      ? theme.danger
                      : entry.level === "warning"
                        ? theme.warning
                        : undefined
                  }
                />
              ))}
            </GroupedSection>
          ) : null}
        </>
      ) : (
        <View />
      )}
    </ScrollPage>
  );
}
