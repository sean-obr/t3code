import * as Schema from "effect/Schema";
import { ProjectId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const UnityResourceAssetKind = Schema.Literals([
  "prefab",
  "image",
  "material",
  "audio",
  "scriptable-object",
  "scene",
  "shader",
  "model",
  "data",
  "other",
]);
export type UnityResourceAssetKind = typeof UnityResourceAssetKind.Type;

export const UnityEditorProcess = Schema.Struct({
  pid: Schema.Int,
  rssBytes: Schema.Number,
  projectPath: Schema.optional(Schema.String),
  projectName: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
});
export type UnityEditorProcess = typeof UnityEditorProcess.Type;

export const UnityMcpServerStatus = Schema.Struct({
  name: Schema.String,
  source: Schema.Literals(["melon-settings", "project-override", "project-mcp-json"]),
  transport: Schema.Literals(["stdio", "http", "sse"]),
  enabled: Schema.Boolean,
  endpoint: Schema.optional(Schema.String),
  reachable: Schema.NullOr(Schema.Boolean),
  statusLabel: Schema.String,
});
export type UnityMcpServerStatus = typeof UnityMcpServerStatus.Type;

export const UnityResourceAsset = Schema.Struct({
  name: Schema.String,
  fileName: Schema.String,
  relativePath: Schema.String,
  resourcePath: Schema.String,
  extension: Schema.String,
  kind: UnityResourceAssetKind,
  sizeBytes: Schema.Number,
});
export type UnityResourceAsset = typeof UnityResourceAsset.Type;

export const UnityResourcesDirectory = Schema.Struct({
  relativePath: Schema.String,
  totalCount: Schema.Int,
  assets: Schema.Array(UnityResourceAsset),
});
export type UnityResourcesDirectory = typeof UnityResourcesDirectory.Type;

export const UnityConsoleEntry = Schema.Struct({
  id: Schema.String,
  level: Schema.Literals(["error", "warning", "info"]),
  message: Schema.String,
  stackTrace: Schema.optional(Schema.String),
});
export type UnityConsoleEntry = typeof UnityConsoleEntry.Type;

export const UnityPackageInfo = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
});
export type UnityPackageInfo = typeof UnityPackageInfo.Type;

export const UnityBuildScene = Schema.Struct({
  path: Schema.String,
  name: Schema.String,
  enabled: Schema.Boolean,
});
export type UnityBuildScene = typeof UnityBuildScene.Type;

export const UnityProjectInfo = Schema.Struct({
  rootPath: Schema.String,
  projectName: Schema.String,
  unityVersion: Schema.optional(Schema.String),
  resourcesDirectories: Schema.Array(UnityResourcesDirectory),
  packages: Schema.optional(Schema.Array(UnityPackageInfo)),
  buildScenes: Schema.optional(Schema.Array(UnityBuildScene)),
});
export type UnityProjectInfo = typeof UnityProjectInfo.Type;

export const UnityStatusInput = Schema.Struct({
  projectCwd: Schema.optional(TrimmedNonEmptyString),
  projectId: Schema.optional(ProjectId),
});
export type UnityStatusInput = typeof UnityStatusInput.Type;

export const UnityPlayModeLog = Schema.Struct({
  seq: Schema.Int,
  timestamp: Schema.String,
  level: Schema.Literals(["error", "warning", "info"]),
  message: Schema.String,
  stackTrace: Schema.optional(Schema.String),
});
export type UnityPlayModeLog = typeof UnityPlayModeLog.Type;

export const UnityPlayModeStatus = Schema.Struct({
  state: Schema.Literals(["playing", "paused", "stopped"]),
  scene: Schema.NullOr(Schema.String),
  fps: Schema.NullOr(Schema.Number),
  frameDataUrl: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
  bridgeInstalled: Schema.Boolean,
  logs: Schema.Array(UnityPlayModeLog),
});
export type UnityPlayModeStatus = typeof UnityPlayModeStatus.Type;

export const UnityInstallBridgeInput = Schema.Struct({
  projectCwd: TrimmedNonEmptyString,
});
export type UnityInstallBridgeInput = typeof UnityInstallBridgeInput.Type;

export const UnityInstallBridgeResult = Schema.Struct({
  filePath: Schema.String,
});
export type UnityInstallBridgeResult = typeof UnityInstallBridgeResult.Type;

export const UnityStatus = Schema.Struct({
  editors: Schema.Array(UnityEditorProcess),
  mcpServers: Schema.Array(UnityMcpServerStatus),
  project: Schema.NullOr(UnityProjectInfo),
  consoleEntries: Schema.optional(Schema.Array(UnityConsoleEntry)),
  playMode: Schema.optional(UnityPlayModeStatus),
});
export type UnityStatus = typeof UnityStatus.Type;

export class UnityStatusError extends Schema.TaggedError<UnityStatusError>()("UnityStatusError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
