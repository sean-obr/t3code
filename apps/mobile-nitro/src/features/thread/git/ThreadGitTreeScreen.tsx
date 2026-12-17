import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { gitTreeDirtyCount } from "@t3tools/client-runtime/state/gitTree";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { msg } from "gt-i18n";
import { useRoute } from "nitro-ui-navigation";
import { View } from "nitro-ui-renderer";

import { useMessages } from "../../../i18n/messages.ts";
import type { DetailRoutes } from "../../../routes.ts";
import { gitTreeQuery } from "../../../state/projects.ts";
import { Button } from "../../../ui/Button.tsx";
import { GroupedRow, GroupedSection } from "../../../ui/Grouped.tsx";
import { ScrollPage } from "../../../ui/ScrollPage.tsx";
import { useTheme } from "../../../ui/theme.ts";
import { useThreadWorkspace } from "../../files/threadWorkspace.ts";

export function ThreadGitTreeScreen() {
  const m = useMessages();
  const theme = useTheme();
  const params = useRoute().params as DetailRoutes["ThreadGitTree"];
  const { cwd, thread } = useThreadWorkspace(params);
  const projectId = thread?.projection.thread.projectId;
  const queryAtom = gitTreeQuery({
    environmentId: params.environmentId,
    input: {
      ...(cwd ? { projectCwd: cwd } : {}),
      ...(projectId ? { projectId } : {}),
      limit: 20,
    },
  });
  const result = useAtomValue(queryAtom);
  const refresh = useAtomRefresh(queryAtom);
  const status = AsyncResult.isSuccess(result) ? result.value : null;
  const dirtyCount = gitTreeDirtyCount(status);

  return (
    <ScrollPage>
      <View layout={{ flexDirection: "row", justifyContent: "flex-end", paddingBottom: 4 }}>
        <Button label={m(msg("Refresh"))} icon="arrow.clockwise" onPress={() => refresh()} />
      </View>

      {AsyncResult.isInitial(result) && status === null ? (
        <GroupedSection title={m(msg("Git tree"))}>
          <GroupedRow title={m(msg("Loading Git tree…"))} />
        </GroupedSection>
      ) : null}

      {AsyncResult.isFailure(result) && status === null ? (
        <GroupedSection title={m(msg("Git tree"))}>
          <GroupedRow title={m(msg("Could not read Git tree"))} tint={theme.danger} />
        </GroupedSection>
      ) : null}

      {status !== null ? (
        <>
          <GroupedSection title={m(msg("Repository"))}>
            {status.isGitRepo ? (
              <>
                <GroupedRow
                  icon="arrow.triangle.branch"
                  title={status.currentBranch ?? m(msg("Detached HEAD"))}
                  subtitle={status.repoName ?? status.repoRoot ?? undefined}
                  detail={status.headHash ? status.headHash.slice(0, 7) : undefined}
                />
                <GroupedRow
                  icon="doc.text"
                  title={m(msg("Working tree"))}
                  detail={dirtyCount > 0 ? `${dirtyCount} ${m(msg("changes"))}` : m(msg("Clean"))}
                />
              </>
            ) : (
              <GroupedRow icon="arrow.triangle.branch" title={m(msg("Not a Git repository"))} />
            )}
          </GroupedSection>

          {status.workingFiles.length > 0 ? (
            <GroupedSection title={m(msg("Working Files"))}>
              {status.workingFiles.slice(0, 30).map((file) => (
                <GroupedRow
                  key={`${file.staged ? "s" : "u"}:${file.path}`}
                  icon="doc"
                  title={file.path}
                  detail={`${file.status}${file.staged ? " · staged" : ""}`}
                />
              ))}
            </GroupedSection>
          ) : null}

          {status.commits.length > 0 ? (
            <GroupedSection title={m(msg("Recent Commits"))}>
              {status.commits.map((commit) => (
                <GroupedRow
                  key={commit.hash}
                  icon="circle.fill"
                  title={commit.subject}
                  subtitle={`${commit.shortHash} · ${commit.authorName}`}
                  detail={commit.refs.map((ref) => ref.name).join(", ") || undefined}
                />
              ))}
            </GroupedSection>
          ) : null}

          {status.branches.length > 0 ? (
            <GroupedSection title={m(msg("Branches"))}>
              {status.branches.slice(0, 25).map((branch) => (
                <GroupedRow
                  key={`${branch.isRemote ? "r" : "l"}:${branch.name}`}
                  icon="arrow.triangle.branch"
                  title={branch.name}
                  subtitle={branch.upstream}
                  detail={branch.isCurrent ? m(msg("Current")) : undefined}
                />
              ))}
            </GroupedSection>
          ) : null}
        </>
      ) : null}
    </ScrollPage>
  );
}
