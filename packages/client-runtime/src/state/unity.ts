import { WS_METHODS, type UnityStatus } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import * as Persistence from "../platform/persistence.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createUnityEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | Persistence.EnvironmentCacheStore | R, E>,
) {
  return {
    status: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:unity:status",
      tag: WS_METHODS.unityStatus,
      staleTimeMs: 3_000,
      idleTtlMs: 60_000,
    }),
    installBridge: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:unity:install-bridge",
      tag: WS_METHODS.unityInstallBridge,
    }),
  };
}

export function formatUnityRamBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

export function formatUnityAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

export function hasUnityProjectOrRuntime(status: UnityStatus | null | undefined): boolean {
  if (!status) return false;
  return status.project !== null || status.editors.length > 0 || status.mcpServers.length > 0;
}
