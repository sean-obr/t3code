import { useAtomValue } from "@effect/atom-react";
import {
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  parseTerminalSshTargetInput,
  type ProjectScript,
  type ScopedThreadRef,
  type TerminalSshTarget,
} from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import {
  projectScriptCwd,
  projectScriptRuntimeEnv,
  projectScriptTerminalInput,
  resolveProjectScripts,
} from "@t3tools/shared/projectScripts";
import { projectScriptMenuLabel } from "@t3tools/shared/projectScriptsCopy";
import type { StackNavigationProp } from "nitro-ui-navigation";

import { useMessages } from "../../i18n/messages.ts";
import { randomUUID } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import {
  readEnvironmentScope,
  serverEnvironment,
  useEnvironmentScope,
} from "../../state/server.ts";
import { terminalEnvironment, useKnownTerminalSessions } from "../../state/terminal.ts";
import { alert, chooseOption, prompt } from "../../ui/uikit.ts";
import {
  environmentThreadDetails,
  environmentThreadShells,
  projectAtomOrNone,
} from "../../state/threads.ts";
import type { MenuItem } from "../../ui/NavigationBar.tsx";
import { msg } from "gt-i18n";
import {
  resolvePreferredThreadWorktreePath,
  stagePendingTerminalLaunch,
} from "./terminalLaunchContext.ts";
import {
  basename,
  buildTerminalMenuSessions,
  getTerminalStatusLabel,
  nextOpenTerminalId,
  projectScriptMenuIcon,
  resolveProjectScriptTerminalId,
} from "./terminalMenu.ts";

/**
 * apps/mobile's thread Terminal menu (threadTerminalMenu): the thread's live shells and a new one
 * first, then the project's scripts, as rows of the thread bar's menu. Empty without terminal
 * access.
 */
export function useThreadTerminalMenu(input: {
  readonly threadRef: ScopedThreadRef;
  readonly navigation: StackNavigationProp<DetailRoutes>;
  readonly onOpenTerminal?: (terminalId?: string) => void;
}): ReadonlyArray<MenuItem> {
  const { threadRef, navigation } = input;
  const { environmentId, threadId } = threadRef;
  const m = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthTerminalReadScope);
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const shell = useAtomValue(environmentThreadShells.quietThreadShellAtom(threadRef));
  const thread = useAtomValue(environmentThreadDetails.quietThreadAtom(threadRef));
  const detailWorktreePath = useAtomValue(environmentThreadDetails.worktreePathAtom(threadRef));
  const project = useAtomValue(
    projectAtomOrNone(environmentId, shell?.projectId ?? thread?.projection.thread.projectId),
  );
  const settings = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.settings;
  const { sessions } = useKnownTerminalSessions({ environmentId, threadId });
  const sshHostsResult = useAtomValue(
    terminalEnvironment.discoverSshHosts({ environmentId, input: undefined }),
  );
  const discoveredSshHosts = AsyncResult.getOrElse(sshHostsResult, () => []);
  const workspaceRoot = project?.workspaceRoot ?? null;
  if (workspaceRoot === null || project === null || (!canRead && !canOperate)) return [];

  const menuSessions = buildTerminalMenuSessions(
    { knownSessions: sessions ?? [], workspaceRoot },
    m,
  );
  const listedIds = menuSessions.map((session) => session.terminalId);
  // Without the session list, a new id must not collide with a terminal it would have shown.
  const uniqueSuffix = () =>
    sessions === null || !readEnvironmentScope(environmentId, AuthTerminalReadScope)
      ? { uniqueSuffix: randomUUID() }
      : {};
  const open = (terminalId?: string) => {
    if (input.onOpenTerminal !== undefined) {
      input.onOpenTerminal(terminalId);
      return;
    }
    navigation.push("ThreadTerminal", {
      environmentId,
      threadId,
      ...(terminalId === undefined ? {} : { terminalId }),
    });
  };

  const runScript = (script: ProjectScript) => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    const terminalId = resolveProjectScriptTerminalId({
      existingTerminalIds: listedIds,
      ...uniqueSuffix(),
      hasRunningTerminal: menuSessions.some(
        (session) => session.status === "running" || session.status === "starting",
      ),
    });
    const worktreePath = resolvePreferredThreadWorktreePath({
      threadShellWorktreePath: shell?.worktreePath ?? null,
      threadDetailWorktreePath: detailWorktreePath ?? null,
    });
    stagePendingTerminalLaunch({
      target: { environmentId, threadId, terminalId },
      launch: {
        cwd: projectScriptCwd({ project: { cwd: workspaceRoot }, worktreePath }),
        worktreePath,
        env: projectScriptRuntimeEnv({ project: { cwd: workspaceRoot }, worktreePath }),
        initialInput: projectScriptTerminalInput(script.command),
        stopOnSettle: script.stopOnSettle ?? false,
      },
    });
    open(terminalId);
  };

  const openSshConsole = async () => {
    if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
    let sshTarget: TerminalSshTarget | null = null;
    if (discoveredSshHosts.length > 0) {
      const options = [
        ...discoveredSshHosts.map((host) => ({
          title: host.username ? `${host.username}@${host.alias}` : host.alias,
          selected: false,
        })),
        { title: m(msg("Custom host...")), selected: false },
      ];
      const chosen = await chooseOption(m(msg("SSH Console")), options);
      if (chosen < 0) return;
      if (chosen < discoveredSshHosts.length) {
        const picked = discoveredSshHosts[chosen]!;
        sshTarget = {
          host: picked.alias.trim() || picked.hostname,
          ...(picked.username ? { username: picked.username } : {}),
          ...(picked.port !== null ? { port: picked.port } : {}),
        };
      }
    }
    if (sshTarget === null) {
      const raw = await prompt({
        title: m(msg("SSH Console")),
        message: m(msg("Enter [user@]host[:port]")),
        placeholder: "user@example.com",
        initialValue: "",
        confirmText: m(msg("Connect")),
      });
      if (raw === undefined) return;
      sshTarget = parseTerminalSshTargetInput(raw);
      if (sshTarget === null) {
        alert(
          m(msg("Invalid SSH host")),
          m(msg("Enter a host such as user@example.com or example.com:2222.")),
        );
        return;
      }
    }
    const terminalId = nextOpenTerminalId({ listedTerminalIds: listedIds, ...uniqueSuffix() });
    const worktreePath = resolvePreferredThreadWorktreePath({
      threadShellWorktreePath: shell?.worktreePath ?? null,
      threadDetailWorktreePath: detailWorktreePath ?? null,
    });
    stagePendingTerminalLaunch({
      target: { environmentId, threadId, terminalId },
      launch: {
        cwd: projectScriptCwd({ project: { cwd: workspaceRoot }, worktreePath }),
        worktreePath,
        sshTarget,
      },
    });
    open(terminalId);
  };

  const scripts = settings === undefined ? [] : resolveProjectScripts(settings, project);
  return [
    ...menuSessions.map((session) => ({
      id: `terminal-session:${session.terminalId}`,
      title: session.displayLabel,
      icon: "terminal",
      subtitle: [
        getTerminalStatusLabel(
          { status: session.status, hasRunningSubprocess: session.hasRunningSubprocess },
          m,
        ),
        basename(session.cwd),
      ]
        .filter(Boolean)
        .join(" · "),
      onPress: () => open(session.terminalId),
    })),
    menuSessions.length === 0 && !canOperate
      ? {
          id: "terminal-open",
          title: m(msg("Terminal")),
          icon: "terminal",
          onPress: () => open(),
        }
      : {
          id: "terminal-new",
          title: m(msg("Open new terminal")),
          icon: "plus",
          subtitle: m(msg("Start another shell for this thread")),
          disabled: !canOperate,
          onPress: () => {
            if (!readEnvironmentScope(environmentId, AuthTerminalOperateScope)) return;
            open(nextOpenTerminalId({ listedTerminalIds: listedIds, ...uniqueSuffix() }));
          },
        },
    {
      id: "terminal-ssh",
      title: m(msg("Open SSH console")),
      icon: "network",
      subtitle: m(msg("Connect to a remote host via SSH")),
      disabled: !canOperate,
      onPress: () => {
        void openSshConsole();
      },
    },
    ...scripts.map((script) => ({
      id: `terminal-script:${script.id}`,
      title: projectScriptMenuLabel(script, m),
      icon: projectScriptMenuIcon(script.icon),
      subtitle: script.command,
      disabled: !canOperate,
      onPress: () => runScript(script),
    })),
  ];
}
