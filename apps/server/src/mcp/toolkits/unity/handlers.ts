import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { getUnityPlayModeSnapshot } from "../../../unity/UnityPlayModeStore.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { UnityGameViewToolkit, UnityStandardToolkit } from "./tools.ts";

export const layerStandard = McpToolAccess.toLayer(UnityStandardToolkit, {
  unity_playmode_logs: McpToolAccess.reads(({ sinceSeq, level, limit }) =>
    Effect.sync(() => {
      const snap = getUnityPlayModeSnapshot();
      const maxEntries = Math.max(1, Math.min(limit ?? 50, 200));
      let filtered = snap.logs;
      if (sinceSeq !== undefined) {
        filtered = filtered.filter((entry) => entry.seq > sinceSeq);
      }
      if (level !== undefined) {
        filtered = filtered.filter((entry) => entry.level === level);
      }
      const logs = filtered.slice(-maxEntries).map((entry) => ({
        seq: entry.seq,
        timestamp: entry.timestamp,
        level: entry.level,
        message: entry.message,
        ...(entry.stackTrace ? { stackTrace: entry.stackTrace } : {}),
      }));
      return {
        state: snap.state,
        scene: snap.scene,
        fps: snap.fps,
        updatedAt: snap.updatedAt,
        logs,
      };
    }),
  ),
});

export const layerGameView = McpToolAccess.toLayer(UnityGameViewToolkit, {
  unity_gameview_frame: McpToolAccess.reads(() =>
    Effect.suspend(() => {
      const snap = getUnityPlayModeSnapshot();
      if (!snap.frameBase64 || !snap.frameWidth || !snap.frameHeight) {
        return Effect.fail(
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message:
              "No Unity Game View frame captured yet. Ensure Unity is running with Assets/Editor/MelonBrewBridge.cs installed (or click 'Install Unity Bridge' in the Unity panel) and Play Mode is active.",
          }),
        );
      }
      return Effect.succeed({
        state: snap.state,
        scene: snap.scene,
        fps: snap.fps,
        updatedAt: snap.updatedAt,
        screenshot: {
          mimeType: "image/jpeg" as const,
          data: snap.frameBase64,
          width: snap.frameWidth,
          height: snap.frameHeight,
        },
      });
    }),
  ),
});
