<p align="center">
  <img src="./apps/mobile-nitro/src/assets/melonbrew-melon.png" width="80" height="80" alt="MelonBrew logo" />
</p>

<h1 align="center">MelonBrew</h1>

<p align="center">Track and steer coding agents while they build your Unity game.</p>

<p align="center">
  <img src="./.github/readme/git-panel.webp" width="100%" alt="MelonBrew with an agent thread in a Unity project, next to the Git panel showing the branch graph and uncommitted changes" />
</p>

MelonBrew runs coding agents on your machine and puts them next to your Unity Editor. You can watch Play Mode, read the console, look at the Game View, and check your Git history without leaving the thread. Your agents can use the same Unity data, so they can test their own changes.

MelonBrew is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code). It is not affiliated with or endorsed by T3 Tools, Inc.

## What you get

- **A Unity panel.** See the running editors, the open project, its Unity version, packages, build scenes, Resources assets, and console errors and warnings.
- **Live Play Mode.** A small editor bridge (`Assets/Editor/MelonBrewBridge.cs`) streams Play Mode state, the active scene, FPS, logs, and Game View frames. Install it from the Unity panel with one click.
- **Unity tools for agents.** Agents in a thread can read Play Mode logs and capture the current Game View frame over MCP. They can enter Play Mode, read the errors, and fix the code in one loop.
- **A Git panel.** A commit graph for each project, plus Git status in the composer. Threads can still work in their own worktrees, and you can commit, push, and open a pull request with one button.
- **A kanban sidebar.** Sort threads into columns so you can see what each agent is working on, what waits for review, and what is done.
- **Shader previews.** Shader code blocks in chat render as live WebGL previews.
- **Every agent in one place.** Use Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, and any [ACP](./docs/user/providers-acp.md) agent with the subscriptions you already have. If a thread hits a usage limit, continue it on another provider.
- **Desktop, web, and phone.** One server, and every client shows the same threads. The mobile apps include the Unity and Git views, so you can check a build from your phone.

## Screens

<table>
  <tr>
    <td width="50%"><img src="./.github/readme/unity-panel.webp" alt="Unity panel showing the project's Unity version with Overview, Play Mode, Console, Resources, and Packages tabs" /></td>
    <td width="50%"><img src="./.github/readme/kanban.webp" alt="Sidebar expanded into a kanban board with Settled, In progress, and Finished columns of threads" /></td>
  </tr>
  <tr>
    <td align="center"><b>Unity panel</b>: editors, Play Mode, console, and assets.</td>
    <td align="center"><b>Kanban sidebar</b>: every thread as a card, by status.</td>
  </tr>
</table>

<p align="center">The top screenshot shows a thread next to the <b>Git panel</b>: the branch graph and uncommitted changes.</p>

## Get started

MelonBrew has no prebuilt releases yet. Build it from source:

```bash
git clone https://github.com/sean-obr/t3code.git melonbrew
cd melonbrew
vp i
vp run dev          # server + web app
vp run dev:desktop  # or the Electron desktop app
```

The [development runbook](./docs/operations/00_development.md#first-checkout) covers prerequisites and the other dev commands.

### Sign in to an agent

MelonBrew needs one agent that is installed and signed in. For example, install [Claude Code](https://claude.com/product/claude-code) and run `claude auth login`, or install [Codex CLI](https://developers.openai.com/codex/cli) and run `codex login`. [Provider setup](./docs/user/install.md#providers) has the steps for each agent.

### Connect a Unity project

1. Add your Unity project folder as a project in MelonBrew.
2. Open the project in the Unity Editor.
3. Open the Unity panel. MelonBrew finds the running editor and reads the project.
4. Select **Install Unity Bridge** to add `MelonBrewBridge.cs` to `Assets/Editor`. Unity recompiles, and Play Mode data starts to stream.

The bridge is an editor-only script, so it is not included in player builds. Delete the file to remove it.

## Documentation

- [Remote access from a phone or another machine](./docs/user/remote-access.md)
- [Permission modes](./docs/user/permission-modes.md)
- [Source control](./docs/user/source-control.md)
- [Connect outside agents over MCP](./docs/user/outside-agents.md)
- [Architecture overview](./docs/internals/01_architecture.md)

[All docs](./docs/README.md) has the full list. Most docs come from T3 Code and may still use its name.

## License

The source code is licensed under the [MIT License](./LICENSE).

MelonBrew is built on [T3 Code](https://github.com/pingdotgg/t3code) by T3 Tools, Inc. The T3 Code name, logos, and branding belong to T3 Tools, Inc. and are not used by this fork. See [TRADEMARK.md](./TRADEMARK.md).
