// oxlint-disable-next-line effecttsgo/node-builtin-import -- Async Unity editor process inspection runs outside Effect ChildProcess.
import * as NodeChildProcess from "node:child_process";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Async Unity project/log file inspection.
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Path helpers for Unity project discovery.
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";
import {
  type ServerSettings,
  type UnityBuildScene,
  type UnityConsoleEntry,
  type UnityEditorProcess,
  type UnityInstallBridgeInput,
  type UnityInstallBridgeResult,
  type UnityMcpServerStatus,
  type UnityPackageInfo,
  type UnityProjectInfo,
  type UnityResourceAsset,
  type UnityResourceAssetKind,
  type UnityResourcesDirectory,
  type UnityStatus,
  type UnityStatusInput,
  UnityStatusError,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import {
  getUnityPlayModeSnapshot,
  installMelonBrewUnityBridge,
  isUnityBridgeInstalled,
} from "./UnityPlayModeStore.ts";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

const MAX_ASSETS_PER_RESOURCES_DIR = 200;

function extractUnityVersionFromBinary(commandLine: string): string | undefined {
  const match = /\/Hub\/Editor\/([^/]+)\//i.exec(commandLine);
  return match?.[1];
}

function extractProjectPathFromArgs(commandLine: string): string | undefined {
  const quoted = /-projectPath\s+"([^"]+)"|-projectPath\s+'([^']+)'/i.exec(commandLine);
  if (quoted) return (quoted[1] ?? quoted[2])?.trim();
  const unquoted = /-projectPath\s+([^\s]+)/i.exec(commandLine);
  return unquoted?.[1]?.trim();
}

function isUnityEditorProcess(commandLine: string): boolean {
  if (
    /UnityCrashHandler|UnityPackageManager|Unity\.Licensing|UnityHub|UnityShaderCompiler|il2cpp/i.test(
      commandLine,
    )
  ) {
    return false;
  }
  return (
    /\/Unity\.app\/Contents\/MacOS\/Unity(?:\s|$)/i.test(commandLine) ||
    /\/Editor\/Unity(?:\.exe)?(?:\s|$)/i.test(commandLine)
  );
}

async function readUnityProjectVersion(projectRoot: string): Promise<string | undefined> {
  try {
    const content = await NodeFSP.readFile(
      NodePath.join(projectRoot, "ProjectSettings", "ProjectVersion.txt"),
      "utf8",
    );
    const match = /^m_EditorVersion:\s*(.+)$/m.exec(content);
    return match?.[1]?.trim();
  } catch {
    return undefined;
  }
}

async function listRunningProcesses(): Promise<
  Array<{ pid: number; rssBytes: number; args: string }>
> {
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Async Unity process list helper.
  if (NodeOS.platform() === "win32") {
    return [];
  }
  try {
    const { stdout } = await execFileAsync("ps", ["-axo", "pid=,rss=,args="], {
      timeout: 2000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const rows: Array<{ pid: number; rssBytes: number; args: string }> = [];
    for (const rawLine of stdout.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const match = /^(\d+)\s+(\d+)\s+(.+)$/.exec(line);
      if (!match) continue;
      const pid = Number.parseInt(match[1]!, 10);
      const rssKb = Number.parseInt(match[2]!, 10);
      const args = match[3]!;
      if (!Number.isFinite(pid) || !Number.isFinite(rssKb)) continue;
      rows.push({ pid, rssBytes: rssKb * 1024, args });
    }
    return rows;
  } catch {
    return [];
  }
}

async function detectUnityProjectPathByPid(pid: number): Promise<string | undefined> {
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Async Unity lsof helper.
  if (NodeOS.platform() === "win32") return undefined;
  try {
    const { stdout } = await execFileAsync("lsof", ["-Fn", "-p", String(pid)], {
      timeout: 1500,
      maxBuffer: 2 * 1024 * 1024,
    });
    for (const line of stdout.split(/\r?\n/)) {
      if (!line.startsWith("n/")) continue;
      const filePath = line.slice(1);
      const lockMatch = /^(.*)\/Temp\/UnityLockfile$/.exec(filePath);
      if (lockMatch?.[1]) return lockMatch[1];
      const libMatch = /^(.*)\/Library\/(?:PackageCache|ArtifactDB|SourceAssetDB|ShaderCache)/.exec(
        filePath,
      );
      if (libMatch?.[1]) return libMatch[1];
    }
    return undefined;
  } catch {
    return undefined;
  }
}

async function detectUnityEditors(
  processes: ReadonlyArray<{ pid: number; rssBytes: number; args: string }>,
): Promise<Array<UnityEditorProcess>> {
  const editors: Array<UnityEditorProcess> = [];
  for (const proc of processes) {
    if (!isUnityEditorProcess(proc.args)) continue;
    const projectPath =
      extractProjectPathFromArgs(proc.args) ?? (await detectUnityProjectPathByPid(proc.pid));
    const projectName = projectPath ? NodePath.basename(projectPath) : undefined;
    const version =
      extractUnityVersionFromBinary(proc.args) ??
      (projectPath ? await readUnityProjectVersion(projectPath) : undefined);
    editors.push({
      pid: proc.pid,
      rssBytes: proc.rssBytes,
      ...(projectPath ? { projectPath } : {}),
      ...(projectName ? { projectName } : {}),
      ...(version ? { version } : {}),
    });
  }
  return editors;
}

function probeTcpReachable(urlString: string): Promise<boolean> {
  return new Promise((resolve) => {
    let parsed: URL;
    try {
      parsed = new URL(urlString);
    } catch {
      resolve(false);
      return;
    }
    const port =
      parsed.port !== ""
        ? Number.parseInt(parsed.port, 10)
        : parsed.protocol === "https:"
          ? 443
          : 80;
    if (!Number.isFinite(port) || port <= 0) {
      resolve(false);
      return;
    }
    const socket = NodeNet.createConnection({
      host: parsed.hostname || "127.0.0.1",
      port,
    });
    const finish = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(800);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function looksLikeUnityMcp(
  name: string,
  config: { command?: string; args?: ReadonlyArray<string>; url?: string },
): boolean {
  const haystack = [name, config.command ?? "", ...(config.args ?? []), config.url ?? ""].join(" ");
  return /unity/i.test(haystack);
}

async function readProjectMcpJson(
  projectCwd: string | undefined,
): Promise<Array<{ name: string; command?: string; args?: Array<string>; url?: string }>> {
  if (!projectCwd) return [];
  const candidates = [
    NodePath.join(projectCwd, ".mcp.json"),
    NodePath.join(projectCwd, ".cursor", "mcp.json"),
  ];
  const entries: Array<{ name: string; command?: string; args?: Array<string>; url?: string }> = [];
  for (const filePath of candidates) {
    try {
      const raw = await NodeFSP.readFile(filePath, "utf8");
      const parsed = JSON.parse(raw) as {
        mcpServers?: Record<string, { command?: unknown; args?: unknown; url?: unknown }>;
      };
      if (!parsed.mcpServers || typeof parsed.mcpServers !== "object") continue;
      for (const [name, value] of Object.entries(parsed.mcpServers)) {
        if (!value || typeof value !== "object") continue;
        entries.push({
          name,
          ...(typeof value.command === "string" ? { command: value.command } : {}),
          ...(Array.isArray(value.args)
            ? { args: value.args.filter((item): item is string => typeof item === "string") }
            : {}),
          ...(typeof value.url === "string" ? { url: value.url } : {}),
        });
      }
    } catch {
      // Optional file
    }
  }
  return entries;
}

async function detectUnityMcpServers(
  settings: ServerSettings,
  input: UnityStatusInput,
  processes: ReadonlyArray<{ pid: number; rssBytes: number; args: string }>,
): Promise<Array<UnityMcpServerStatus>> {
  const results: Array<UnityMcpServerStatus> = [];
  const seenKeys = new Set<string>();

  const inspectEntry = async (
    name: string,
    source: UnityMcpServerStatus["source"],
    entry: {
      transport: "stdio" | "http" | "sse";
      enabled: boolean;
      command?: string;
      args?: ReadonlyArray<string>;
      url?: string;
    },
  ) => {
    if (!looksLikeUnityMcp(name, entry)) return;
    const key = `${source}:${name}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    const endpoint =
      entry.transport === "stdio"
        ? [entry.command ?? "", ...(entry.args ?? [])].filter(Boolean).join(" ")
        : entry.url;

    if (!entry.enabled) {
      results.push({
        name,
        source,
        transport: entry.transport,
        enabled: false,
        ...(endpoint ? { endpoint } : {}),
        reachable: null,
        statusLabel: "Disabled",
      });
      return;
    }

    if (entry.transport === "http" || entry.transport === "sse") {
      const reachable = entry.url ? await probeTcpReachable(entry.url) : false;
      results.push({
        name,
        source,
        transport: entry.transport,
        enabled: true,
        ...(endpoint ? { endpoint } : {}),
        reachable,
        statusLabel: reachable ? "Connected" : "Offline",
      });
      return;
    }

    const commandNeedle = entry.command ? NodePath.basename(entry.command) : name;
    const running = processes.some(
      (proc) =>
        proc.args.toLowerCase().includes(commandNeedle.toLowerCase()) && /unity/i.test(proc.args),
    );
    results.push({
      name,
      source,
      transport: "stdio",
      enabled: true,
      ...(endpoint ? { endpoint } : {}),
      reachable: running ? true : null,
      statusLabel: running ? "Running (stdio)" : "Configured (stdio)",
    });
  };

  for (const [name, config] of Object.entries(settings.mcpServers)) {
    await inspectEntry(name, "melon-settings", {
      transport: config.transport.type,
      enabled: config.enabled,
      ...("command" in config.transport
        ? { command: config.transport.command, args: config.transport.args }
        : { url: config.transport.url }),
    });
  }

  if (input.projectId) {
    const projectOverrides = settings.projectSettingsOverrides[input.projectId]?.mcpServers ?? {};
    for (const [name, config] of Object.entries(projectOverrides)) {
      if (!config?.transport) continue;
      await inspectEntry(name, "project-override", {
        transport: config.transport.type,
        enabled: config.enabled,
        ...("command" in config.transport
          ? { command: config.transport.command, args: config.transport.args }
          : { url: config.transport.url }),
      });
    }
  }

  const localMcpEntries = await readProjectMcpJson(input.projectCwd);
  for (const entry of localMcpEntries) {
    const transport = entry.url ? "http" : "stdio";
    await inspectEntry(entry.name, "project-mcp-json", {
      transport,
      enabled: true,
      ...(entry.command ? { command: entry.command } : {}),
      ...(entry.args ? { args: entry.args } : {}),
      ...(entry.url ? { url: entry.url } : {}),
    });
  }

  return results;
}

function classifyUnityAsset(ext: string): UnityResourceAssetKind {
  switch (ext.toLowerCase()) {
    case ".prefab":
      return "prefab";
    case ".png":
    case ".jpg":
    case ".jpeg":
    case ".tga":
    case ".psd":
    case ".webp":
    case ".exr":
    case ".hdr":
    case ".tif":
    case ".tiff":
      return "image";
    case ".mat":
    case ".physicmaterial":
    case ".physicsmaterial2d":
      return "material";
    case ".wav":
    case ".mp3":
    case ".ogg":
    case ".aif":
    case ".aiff":
    case ".flac":
    case ".mixer":
      return "audio";
    case ".asset":
      return "scriptable-object";
    case ".unity":
      return "scene";
    case ".shader":
    case ".shadergraph":
    case ".compute":
    case ".hlsl":
    case ".cginc":
      return "shader";
    case ".fbx":
    case ".obj":
    case ".blend":
    case ".dae":
    case ".glb":
    case ".gltf":
      return "model";
    case ".json":
    case ".txt":
    case ".xml":
    case ".yaml":
    case ".bytes":
    case ".csv":
      return "data";
    default:
      return "other";
  }
}

async function collectResourcesAssets(
  projectRoot: string,
  resourcesDir: string,
): Promise<UnityResourcesDirectory> {
  const assets: Array<UnityResourceAsset> = [];
  let totalCount = 0;

  const walk = async (dir: string) => {
    let entries;
    try {
      entries = await NodeFSP.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
        continue;
      }
      if (!entry.isFile() || entry.name.endsWith(".meta")) continue;
      totalCount++;
      if (assets.length >= MAX_ASSETS_PER_RESOURCES_DIR) continue;
      let sizeBytes = 0;
      try {
        const stat = await NodeFSP.stat(fullPath);
        sizeBytes = stat.size;
      } catch {
        // ignore stat errors
      }
      const extension = NodePath.extname(entry.name);
      const baseName = extension ? entry.name.slice(0, -extension.length) : entry.name;
      const relFromResources = NodePath.relative(resourcesDir, fullPath).replaceAll(
        NodePath.sep,
        "/",
      );
      const resourcePath = extension
        ? relFromResources.slice(0, -extension.length)
        : relFromResources;
      assets.push({
        name: baseName,
        fileName: entry.name,
        relativePath: NodePath.relative(projectRoot, fullPath).replaceAll(NodePath.sep, "/"),
        resourcePath,
        extension,
        kind: classifyUnityAsset(extension),
        sizeBytes,
      });
    }
  };

  await walk(resourcesDir);
  return {
    relativePath: NodePath.relative(projectRoot, resourcesDir).replaceAll(NodePath.sep, "/"),
    totalCount,
    assets,
  };
}

async function readUnityPackages(projectRoot: string): Promise<Array<UnityPackageInfo>> {
  try {
    const raw = await NodeFSP.readFile(
      NodePath.join(projectRoot, "Packages", "manifest.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as { dependencies?: Record<string, unknown> };
    if (!parsed.dependencies || typeof parsed.dependencies !== "object") return [];
    return Object.entries(parsed.dependencies)
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([name, version]) => ({ name, version }))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

async function readUnityBuildScenes(projectRoot: string): Promise<Array<UnityBuildScene>> {
  try {
    const raw = await NodeFSP.readFile(
      NodePath.join(projectRoot, "ProjectSettings", "EditorBuildSettings.asset"),
      "utf8",
    );
    const scenes: Array<UnityBuildScene> = [];
    const blockRe = /-\s+enabled:\s*([01])\s*\n\s+path:\s*(.+)/g;
    let match;
    while ((match = blockRe.exec(raw)) !== null) {
      const enabled = match[1] === "1";
      const scenePath = match[2]!.trim().replace(/^['"]|['"]$/g, "");
      if (!scenePath) continue;
      scenes.push({
        path: scenePath,
        name: NodePath.basename(scenePath, NodePath.extname(scenePath)),
        enabled,
      });
    }
    return scenes;
  } catch {
    return [];
  }
}

function resolveEditorLogPath(): string {
  const home = NodeOS.homedir();
  // oxlint-disable-next-line t3code/no-global-process-runtime -- Async Unity Editor.log path lookup.
  const platform = NodeOS.platform();
  if (platform === "darwin") {
    return NodePath.join(home, "Library", "Logs", "Unity", "Editor.log");
  }
  if (platform === "win32") {
    return NodePath.join(
      process.env.LOCALAPPDATA ?? NodePath.join(home, "AppData", "Local"),
      "Unity",
      "Editor",
      "Editor.log",
    );
  }
  return NodePath.join(home, ".config", "unity3d", "Editor.log");
}

async function readRecentEditorConsoleEntries(): Promise<Array<UnityConsoleEntry>> {
  const logPath = resolveEditorLogPath();
  try {
    const handle = await NodeFSP.open(logPath, "r");
    try {
      const stat = await handle.stat();
      const readBytes = Math.min(stat.size, 128 * 1024);
      if (readBytes <= 0) return [];
      const buffer = Buffer.allocUnsafe(readBytes);
      await handle.read(buffer, 0, readBytes, Math.max(0, stat.size - readBytes));
      const lines = buffer.toString("utf8").split(/\r?\n/);
      const entries: Array<UnityConsoleEntry> = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (!line.trim()) continue;
        const isCompilerError = /\(\d+,\d+\):\s*error\s+[A-Z]+\d+:/i.test(line);
        const isCompilerWarn = /\(\d+,\d+\):\s*warning\s+[A-Z]+\d+:/i.test(line);
        const isException =
          /Exception:|Error:|UnityException|NullReferenceException|MissingReferenceException/i.test(
            line,
          );
        const isWarning =
          !isCompilerError && !isException && (isCompilerWarn || /\bwarning\b:/i.test(line));
        if (!isCompilerError && !isException && !isWarning) continue;

        const stackLines: Array<string> = [];
        for (let j = i + 1; j < Math.min(lines.length, i + 7); j++) {
          const next = lines[j]!;
          if (
            !next.trim() ||
            next.startsWith("(") ||
            /^\s+at\s+/.test(next) ||
            /^\s*UnityEngine\./.test(next)
          ) {
            if (next.trim()) stackLines.push(next.trim());
          } else {
            break;
          }
        }
        entries.push({
          id: `${i}:${line.slice(0, 40)}`,
          level: isCompilerError || isException ? "error" : "warning",
          message: line.trim(),
          ...(stackLines.length > 0 ? { stackTrace: stackLines.join("\n") } : {}),
        });
      }
      return entries.slice(-60).reverse();
    } finally {
      await handle.close();
    }
  } catch {
    return [];
  }
}

async function inspectUnityProject(
  projectCwd: string | undefined,
): Promise<UnityProjectInfo | null> {
  if (!projectCwd) return null;
  const assetsDir = NodePath.join(projectCwd, "Assets");
  const projectSettingsDir = NodePath.join(projectCwd, "ProjectSettings");
  try {
    const [assetsStat, settingsStat] = await Promise.all([
      NodeFSP.stat(assetsDir),
      NodeFSP.stat(projectSettingsDir),
    ]);
    if (!assetsStat.isDirectory() || !settingsStat.isDirectory()) return null;
  } catch {
    return null;
  }

  const unityVersion = await readUnityProjectVersion(projectCwd);
  const resourcesDirs: Array<string> = [];
  const skippedDirs = new Set([".git", "Library", "Temp", "Obj", "Logs", "UserSettings"]);

  const findResourcesDirs = async (dir: string) => {
    let entries;
    try {
      entries = await NodeFSP.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") || skippedDirs.has(entry.name)) continue;
      const fullPath = NodePath.join(dir, entry.name);
      if (entry.name === "Resources") {
        resourcesDirs.push(fullPath);
        continue;
      }
      await findResourcesDirs(fullPath);
    }
  };

  await findResourcesDirs(assetsDir);

  const [resourcesDirectories, packages, buildScenes] = await Promise.all([
    Promise.all(resourcesDirs.map((dir) => collectResourcesAssets(projectCwd, dir))),
    readUnityPackages(projectCwd),
    readUnityBuildScenes(projectCwd),
  ]);

  return {
    rootPath: projectCwd,
    projectName: NodePath.basename(projectCwd),
    ...(unityVersion ? { unityVersion } : {}),
    resourcesDirectories,
    packages,
    buildScenes,
  };
}

export const inspectUnityStatus = Effect.fn("UnityStatus.inspect")(function* (input: {
  readonly request: UnityStatusInput;
  readonly settings: ServerSettings;
}): Effect.fn.Return<UnityStatus, UnityStatusError> {
  return yield* Effect.tryPromise({
    try: async () => {
      const processes = await listRunningProcesses();
      const [editors, mcpServers, project, consoleEntries, bridgeInstalled] = await Promise.all([
        detectUnityEditors(processes),
        detectUnityMcpServers(input.settings, input.request, processes),
        inspectUnityProject(input.request.projectCwd),
        readRecentEditorConsoleEntries(),
        input.request.projectCwd ? isUnityBridgeInstalled(input.request.projectCwd) : false,
      ]);
      const playModeSnap = getUnityPlayModeSnapshot();
      return {
        editors,
        mcpServers,
        project,
        consoleEntries,
        playMode: {
          state: playModeSnap.state,
          scene: playModeSnap.scene,
          fps: playModeSnap.fps,
          frameDataUrl: playModeSnap.frameBase64
            ? `data:image/jpeg;base64,${playModeSnap.frameBase64}`
            : null,
          updatedAt: playModeSnap.updatedAt,
          bridgeInstalled,
          logs: [...playModeSnap.logs],
        },
      };
    },
    catch: (cause) =>
      new UnityStatusError({
        message: cause instanceof Error ? cause.message : "Failed to inspect Unity status",
        cause,
      }),
  });
});

export const installUnityBridge = Effect.fn("UnityStatus.installBridge")(function* (input: {
  readonly request: UnityInstallBridgeInput;
  readonly serverPort: number;
}): Effect.fn.Return<UnityInstallBridgeResult, UnityStatusError> {
  return yield* Effect.tryPromise({
    try: async () => {
      const filePath = await installMelonBrewUnityBridge(
        input.request.projectCwd,
        input.serverPort,
      );
      return { filePath };
    },
    catch: (cause) =>
      new UnityStatusError({
        message: cause instanceof Error ? cause.message : "Failed to install Unity bridge script",
        cause,
      }),
  });
});
