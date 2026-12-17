import { OrchestratorMcpFailure, UnityPlayModeLog } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const PlayModeState = Schema.Literals(["stopped", "playing", "paused"]);

export const UnityPlayModeLogsTool = Tool.make("unity_playmode_logs", {
  description:
    "Read live Unity Play Mode state (playing/paused/stopped, active scene, FPS) and console logs streamed from the Unity Editor via MelonBrewBridge. Use `sinceSeq` to tail only new entries.",
  parameters: Schema.Struct({
    sinceSeq: Schema.optional(
      Schema.Int.annotate({
        description: "Only return log entries with `seq` greater than this value.",
      }),
    ),
    level: Schema.optional(
      Schema.Literals(["info", "warning", "error"]).annotate({
        description: "Filter logs to a specific severity level.",
      }),
    ),
    limit: Schema.optional(
      Schema.Int.annotate({
        description: "Maximum number of recent log entries to return (default 50, max 200).",
      }),
    ),
  }),
  success: Schema.Struct({
    state: PlayModeState,
    scene: Schema.NullOr(Schema.String),
    fps: Schema.NullOr(Schema.Number),
    updatedAt: Schema.NullOr(Schema.String),
    logs: Schema.Array(UnityPlayModeLog),
  }),
  failure: OrchestratorMcpFailure,
  dependencies: [McpInvocationContext.McpInvocationContext],
})
  .annotate(Tool.Title, "Read Unity Play Mode logs")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const UnityGameViewFrameTool = Tool.make("unity_gameview_frame", {
  description:
    "Capture the latest live Unity Game View frame as a JPEG image along with Play Mode state, active scene, and FPS.",
  // An empty struct serializes as `anyOf [object, array]`, which some
  // providers reject and then drop every tool on the server with it.
  parameters: Schema.Struct({
    detail: Schema.optional(
      Schema.Literals(["summary", "full"]).annotate({
        description: "Optional metadata detail level.",
      }),
    ),
  }),
  success: Schema.Struct({
    state: PlayModeState,
    scene: Schema.NullOr(Schema.String),
    fps: Schema.NullOr(Schema.Number),
    updatedAt: Schema.NullOr(Schema.String),
    screenshot: Schema.Struct({
      mimeType: Schema.Literal("image/jpeg"),
      data: Schema.String,
      width: Schema.Int,
      height: Schema.Int,
    }),
  }),
  failure: OrchestratorMcpFailure,
  dependencies: [McpInvocationContext.McpInvocationContext],
})
  .annotate(Tool.Title, "Capture Unity Game View frame")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const UnityStandardToolkit = Toolkit.make(UnityPlayModeLogsTool);

export const UnityGameViewToolkit = Toolkit.make(UnityGameViewFrameTool);

export const UnityToolkit = Toolkit.make(UnityPlayModeLogsTool, UnityGameViewFrameTool);
