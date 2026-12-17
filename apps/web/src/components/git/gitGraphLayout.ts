import type { GitTreeCommit } from "@t3tools/contracts";

export interface GitGraphEdge {
  fromLane: number;
  toLane: number;
  colorLane: number;
}

export interface GitGraphRow {
  commit: GitTreeCommit;
  lane: number;
  /** Lanes continuing straight through the top half (above the dot). */
  incomingPassThroughLanes: ReadonlyArray<number>;
  /** Lanes converging into `lane` in the top half (above the dot). */
  incomingMergeLanes: ReadonlyArray<number>;
  /** Lanes continuing straight through the bottom half (below the dot). */
  outgoingPassThroughLanes: ReadonlyArray<number>;
  /** Edges from `lane` to parent lanes in the bottom half (below the dot). */
  outgoingEdges: ReadonlyArray<GitGraphEdge>;
  isMerge: boolean;
}

export interface GitGraphLayout {
  rows: ReadonlyArray<GitGraphRow>;
  laneCount: number;
}

export function computeGitGraphLayout(commits: ReadonlyArray<GitTreeCommit>): GitGraphLayout {
  const activeLanes: Array<string | null> = [];
  const rows: Array<GitGraphRow> = [];
  let maxLaneCount = 1;

  const findOrAllocateLane = (hash: string): number => {
    const existing = activeLanes.indexOf(hash);
    if (existing >= 0) return existing;
    const free = activeLanes.indexOf(null);
    if (free >= 0) {
      activeLanes[free] = hash;
      return free;
    }
    activeLanes.push(hash);
    return activeLanes.length - 1;
  };

  for (const commit of commits) {
    let lane = activeLanes.indexOf(commit.hash);
    const wasTracked = lane >= 0;
    if (!wasTracked) {
      lane = findOrAllocateLane(commit.hash);
    }

    const incomingPassThroughLanes: Array<number> = [];
    const incomingMergeLanes: Array<number> = [];

    for (let i = 0; i < activeLanes.length; i++) {
      const waitingFor = activeLanes[i];
      if (!waitingFor) continue;
      if (i === lane) {
        if (wasTracked) {
          incomingPassThroughLanes.push(i);
        }
      } else if (waitingFor === commit.hash) {
        incomingMergeLanes.push(i);
        activeLanes[i] = null;
      } else {
        incomingPassThroughLanes.push(i);
      }
    }

    // Clear the current lane slot before assigning parents.
    activeLanes[lane] = null;

    const outgoingPassThroughLanes: Array<number> = [];
    for (let i = 0; i < activeLanes.length; i++) {
      if (activeLanes[i] !== null) {
        outgoingPassThroughLanes.push(i);
      }
    }

    const outgoingEdges: Array<GitGraphEdge> = [];
    const [firstParent, ...otherParents] = commit.parents;

    if (firstParent) {
      const existingParentLane = activeLanes.indexOf(firstParent);
      if (existingParentLane >= 0) {
        outgoingEdges.push({
          fromLane: lane,
          toLane: existingParentLane,
          colorLane: lane,
        });
      } else {
        activeLanes[lane] = firstParent;
        outgoingEdges.push({
          fromLane: lane,
          toLane: lane,
          colorLane: lane,
        });
      }
    }

    for (const parentHash of otherParents) {
      const existingParentLane = activeLanes.indexOf(parentHash);
      if (existingParentLane >= 0) {
        outgoingEdges.push({
          fromLane: lane,
          toLane: existingParentLane,
          colorLane: existingParentLane,
        });
      } else {
        const free = activeLanes.indexOf(null);
        const targetLane = free >= 0 ? free : activeLanes.length;
        activeLanes[targetLane] = parentHash;
        outgoingEdges.push({
          fromLane: lane,
          toLane: targetLane,
          colorLane: targetLane,
        });
      }
    }

    while (activeLanes.length > 0 && activeLanes[activeLanes.length - 1] === null) {
      activeLanes.pop();
    }

    maxLaneCount = Math.max(maxLaneCount, lane + 1, activeLanes.length);

    rows.push({
      commit,
      lane,
      incomingPassThroughLanes,
      incomingMergeLanes,
      outgoingPassThroughLanes,
      outgoingEdges,
      isMerge: commit.parents.length > 1,
    });
  }

  return { rows, laneCount: maxLaneCount };
}
