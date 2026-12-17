import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { formatUnityAssetSize, formatUnityRamBytes } from "@t3tools/client-runtime/state/unity";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { useEffect, useState } from "react";
import { Image, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ListSection } from "../../components/ui/ListSection";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { environmentProjects, unityInstallBridge, unityStatusQuery } from "../../state/projects";
import { environmentThreadShells } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";

type UnityTarget = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

export function ThreadUnitySheet({ route }: StaticScreenProps<UnityTarget>) {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const target = route.params;
  const threadRef = scopeThreadRef(target.environmentId, target.threadId);
  const thread = useAtomValue(environmentThreadShells.threadShellAtom(threadRef));
  const project = useAtomValue(
    environmentProjects.projectAtom(
      thread?.projectId
        ? { environmentId: target.environmentId, projectId: thread.projectId }
        : { environmentId: target.environmentId, projectId: "" as never },
    ),
  );
  const cwd = thread?.worktreePath ?? project?.workspaceRoot ?? undefined;
  const queryAtom = unityStatusQuery({
    environmentId: target.environmentId,
    input: {
      ...(cwd ? { projectCwd: cwd } : {}),
      ...(thread?.projectId ? { projectId: thread.projectId } : {}),
    },
  });
  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status = AsyncResult.isSuccess(result) ? result.value : null;
  const playMode = status?.playMode;

  const [livePlayMode, setLivePlayMode] = useState(true);
  const [isInstallingBridge, setIsInstallingBridge] = useState(false);
  const [bridgeMessage, setBridgeMessage] = useState<string | null>(null);
  const installBridge = useAtomCommand(unityInstallBridge, { reportFailure: false });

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
    void installBridge({ environmentId: target.environmentId, input: { projectCwd: cwd } }).then(
      (res) => {
        setIsInstallingBridge(false);
        if (res._tag === "Success") {
          setBridgeMessage(gt`Installed Assets/Editor/MelonBrewBridge.cs`);
          refresh();
        } else {
          setBridgeMessage(gt`Failed to install Unity bridge.`);
        }
      },
    );
  };

  return (
    <ScreenContent surface="sheet">
      <SheetHeader
        title={gt`Unity`}
        onClose={() => navigation.goBack()}
        actions={[
          {
            icon: "arrow.clockwise",
            accessibilityLabel: gt`Refresh`,
            onPress: () => refresh(),
          },
        ]}
      />
      <ScrollView
        className="flex-1 px-4"
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 8, gap: 16 }}
      >
        {AsyncResult.isInitial(result) && status === null ? (
          <Text className="pt-4 text-sm text-foreground-muted">{gt`Inspecting Unity project…`}</Text>
        ) : null}

        {AsyncResult.isFailure(result) && status === null ? (
          <Text className="pt-4 text-sm text-danger-foreground">
            {gt`Could not read Unity status.`}
          </Text>
        ) : null}

        {status !== null ? (
          <>
            <ListSection title={gt`Project & Editor`}>
              <View className="gap-2 p-3.5">
                {status.project ? (
                  <View className="gap-0.5">
                    <Text className="font-t3-medium text-sm text-foreground">
                      {status.project.projectName}
                    </Text>
                    <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                      {status.project.unityVersion ?? gt`Unknown version`} ·{" "}
                      {status.project.rootPath}
                    </Text>
                  </View>
                ) : (
                  <Text className="text-sm text-foreground-muted">
                    {gt`No Unity project detected`}
                  </Text>
                )}
                {status.editors.length === 0 ? (
                  <Text className="text-xs text-foreground-muted">{gt`Editor not running`}</Text>
                ) : (
                  status.editors.map((editor) => (
                    <View key={editor.pid} className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 text-xs text-foreground" numberOfLines={1}>
                        {gt`${{ label: editor.projectName ?? gt`Unity Editor` }} (PID ${{ pid: editor.pid }})`}
                      </Text>
                      <Text className="text-xs tabular-nums text-foreground-muted">
                        {formatUnityRamBytes(editor.rssBytes)}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </ListSection>

            <ListSection title={gt`Play Mode`}>
              <View className="gap-3 p-3.5">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="flex-1 gap-0.5">
                    <Text className="font-t3-medium text-sm text-foreground">
                      {playMode?.state === "playing"
                        ? gt`Playing`
                        : playMode?.state === "paused"
                          ? gt`Paused`
                          : gt`Stopped`}
                    </Text>
                    <Text className="text-xs text-foreground-muted" numberOfLines={1}>
                      {playMode?.scene ?? gt`No active scene`}
                      {playMode?.fps !== null && playMode?.fps !== undefined
                        ? ` · ${gt`${Math.round(playMode.fps)} FPS`}`
                        : ""}
                    </Text>
                  </View>
                  <Button
                    size="compact"
                    tone={livePlayMode ? "primary" : "secondary"}
                    label={livePlayMode ? gt`Live` : gt`Paused`}
                    onPress={() => setLivePlayMode((current) => !current)}
                  />
                </View>

                {playMode?.frameDataUrl ? (
                  <Image
                    source={{ uri: playMode.frameDataUrl }}
                    resizeMode="contain"
                    className="w-full rounded-lg bg-black"
                    style={{ aspectRatio: 16 / 9 }}
                  />
                ) : (
                  <Text className="text-xs text-foreground-muted">
                    {playMode?.bridgeInstalled
                      ? gt`No Game View frame received yet. Enter Play Mode in Unity.`
                      : gt`Install MelonBrewBridge.cs to stream live Play Mode logs and Game View frames.`}
                  </Text>
                )}

                {cwd ? (
                  <Button
                    size="compact"
                    tone="secondary"
                    loading={isInstallingBridge}
                    label={
                      playMode?.bridgeInstalled ? gt`Update Unity Bridge` : gt`Install Unity Bridge`
                    }
                    onPress={handleInstallBridge}
                  />
                ) : null}

                {bridgeMessage ? (
                  <Text className="text-xs text-foreground-muted">{bridgeMessage}</Text>
                ) : null}

                {playMode && playMode.logs.length > 0 ? (
                  <View className="gap-1.5 border-t border-border/60 pt-2">
                    {playMode.logs
                      .slice()
                      .reverse()
                      .slice(0, 15)
                      .map((entry) => (
                        <View key={entry.seq} className="gap-0.5">
                          <Text
                            className={
                              entry.level === "error"
                                ? "text-xs text-danger-foreground"
                                : entry.level === "warning"
                                  ? "text-xs text-warning-foreground"
                                  : "text-xs text-foreground"
                            }
                          >
                            #{entry.seq} {entry.level.toUpperCase()}: {entry.message}
                          </Text>
                        </View>
                      ))}
                  </View>
                ) : null}
              </View>
            </ListSection>

            <ListSection title={gt`Unity MCP Servers`}>
              <View className="gap-2 p-3.5">
                {status.mcpServers.length === 0 ? (
                  <Text className="text-xs text-foreground-muted">
                    {gt`No Unity MCP servers configured`}
                  </Text>
                ) : (
                  status.mcpServers.map((server) => (
                    <View
                      key={`${server.source}:${server.name}`}
                      className="flex-row items-center justify-between gap-2"
                    >
                      <Text className="flex-1 text-xs text-foreground" numberOfLines={1}>
                        {server.name} ({server.transport})
                      </Text>
                      <Text className="text-xs text-foreground-muted">{server.statusLabel}</Text>
                    </View>
                  ))
                )}
              </View>
            </ListSection>

            {status.project && status.project.resourcesDirectories.length > 0 ? (
              <ListSection title={gt`Resources`}>
                <View className="gap-2 p-3.5">
                  {status.project.resourcesDirectories.flatMap((dir) =>
                    dir.assets.slice(0, 30).map((asset) => (
                      <View
                        key={asset.relativePath}
                        className="flex-row items-center justify-between gap-2"
                      >
                        <Text className="flex-1 text-xs text-foreground" numberOfLines={1}>
                          {asset.name}
                        </Text>
                        <Text className="text-xs tabular-nums text-foreground-muted">
                          {formatUnityAssetSize(asset.sizeBytes)}
                        </Text>
                      </View>
                    )),
                  )}
                </View>
              </ListSection>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </ScreenContent>
  );
}
