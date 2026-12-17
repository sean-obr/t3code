import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { useNavigation, type StaticScreenProps } from "@react-navigation/native";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { gitTreeDirtyCount } from "@t3tools/client-runtime/state/gitTree";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react-native";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../../components/ui/AppText";
import { ListSection } from "../../../components/ui/ListSection";
import { ScreenContent } from "../../../components/ui/ScreenContent";
import { SheetHeader } from "../../../components/ui/SheetHeader";
import { environmentProjects, gitTreeQuery } from "../../../state/projects";
import { environmentThreadShells } from "../../../state/threads";

type GitTreeTarget = { readonly environmentId: EnvironmentId; readonly threadId: ThreadId };

export function ThreadGitTreeSheet({ route }: StaticScreenProps<GitTreeTarget>) {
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
  const queryAtom = gitTreeQuery({
    environmentId: target.environmentId,
    input: {
      ...(cwd ? { projectCwd: cwd } : {}),
      ...(thread?.projectId ? { projectId: thread.projectId } : {}),
      limit: 20,
    },
  });
  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status = AsyncResult.isSuccess(result) ? result.value : null;
  const dirtyCount = gitTreeDirtyCount(status);

  return (
    <ScreenContent surface="sheet">
      <SheetHeader
        title={gt`Git tree`}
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
          <Text className="pt-4 text-sm text-foreground-muted">{gt`Loading Git tree…`}</Text>
        ) : null}

        {AsyncResult.isFailure(result) && status === null ? (
          <Text className="pt-4 text-sm text-danger-foreground">
            {gt`Could not read Git tree.`}
          </Text>
        ) : null}

        {status !== null ? (
          <>
            <ListSection title={gt`Repository`}>
              <View className="gap-2 p-3.5">
                {status.isGitRepo ? (
                  <>
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 font-t3-medium text-sm text-foreground">
                        {status.currentBranch ?? gt`Detached HEAD`}
                      </Text>
                      {status.headHash ? (
                        <Text className="font-mono text-xs text-foreground-muted">
                          {status.headHash.slice(0, 7)}
                        </Text>
                      ) : null}
                    </View>
                    <Text className="text-xs text-foreground-muted">
                      {dirtyCount > 0 ? gt`${{ count: dirtyCount }} working changes` : gt`Clean`}
                    </Text>
                  </>
                ) : (
                  <Text className="text-sm text-foreground-muted">{gt`Not a Git repository`}</Text>
                )}
              </View>
            </ListSection>

            {status.workingFiles.length > 0 ? (
              <ListSection title={gt`Working Files`}>
                <View className="gap-2 p-3.5">
                  {status.workingFiles.slice(0, 30).map((file) => (
                    <View
                      key={`${file.staged ? "s" : "u"}:${file.path}`}
                      className="flex-row items-center justify-between gap-2"
                    >
                      <Text className="flex-1 text-xs text-foreground" numberOfLines={1}>
                        {file.path}
                      </Text>
                      <Text className="text-xs text-foreground-muted">{file.status}</Text>
                    </View>
                  ))}
                </View>
              </ListSection>
            ) : null}

            {status.commits.length > 0 ? (
              <ListSection title={gt`Recent Commits`}>
                <View className="gap-2 p-3.5">
                  {status.commits.map((commit) => (
                    <View key={commit.hash} className="gap-0.5">
                      <Text className="text-xs text-foreground" numberOfLines={1}>
                        {commit.subject}
                      </Text>
                      <Text className="text-2xs text-foreground-muted" numberOfLines={1}>
                        {commit.shortHash} · {commit.authorName}
                      </Text>
                    </View>
                  ))}
                </View>
              </ListSection>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </ScreenContent>
  );
}
