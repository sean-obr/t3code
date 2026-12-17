import { WS_METHODS, type GitTreeStatus } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import * as Persistence from "../platform/persistence.ts";
import { createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createGitTreeEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | Persistence.EnvironmentCacheStore | R, E>,
) {
  return {
    status: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git:tree",
      tag: WS_METHODS.gitTree,
      staleTimeMs: 3_000,
      idleTtlMs: 60_000,
    }),
  };
}

export function gitTreeDirtyCount(status: GitTreeStatus | null | undefined): number {
  if (!status) return 0;
  return status.stagedCount + status.unstagedCount + status.untrackedCount + status.conflictedCount;
}
