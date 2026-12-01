import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isListedThreadLineage,
  sidebarParentThreadIdOf,
  type EnvironmentId,
  type OrchestrationV2AppThreadLineage,
  type ThreadId,
} from "@t3tools/contracts";

/** The fields the tree reads; every sidebar thread shell has them. */
export interface ThreadTreeInput {
  readonly id: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly projectId: string;
  readonly archivedAt: string | null;
  readonly createdAt: string;
  readonly lineage: Pick<
    OrchestrationV2AppThreadLineage,
    | "parentThreadId"
    | "relationshipToParent"
    | "sidebarParentThreadId"
    | "sideChat"
    | "workflowStep"
  >;
}

export interface ThreadTree<T extends ThreadTreeInput> {
  /** Direct children by parent thread key, oldest first so a branch reads in the order it grew. */
  readonly childrenByParentKey: ReadonlyMap<string, readonly T[]>;
  readonly parentByKey: ReadonlyMap<string, string>;
  /** Thread keys that sit under a parent; the list must not draw them a second time at the top. */
  readonly nestedKeys: ReadonlySet<string>;
  /** The top of a thread's chain of parents, the thread itself when it has none. */
  readonly rootKeyOf: (key: string) => string;
}

/** The sidebar's thread key, so branch state and the open thread compare with its rows. */
const keyOf = (thread: Pick<ThreadTreeInput, "id" | "environmentId">) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/**
 * Groups threads under the thread that spawned them, such as forks, launched threads and threads
 * moved under a peer. Subagents, side chats and workflow steps live in their parent's view, never in the list.
 * A thread whose parent is missing, archived or itself a descendant stays at the top level,
 * so no thread disappears from the sidebar.
 */
export function buildThreadTree<T extends ThreadTreeInput>(threads: readonly T[]): ThreadTree<T> {
  const byKey = new Map<string, T>();
  for (const thread of threads) {
    if (thread.archivedAt === null && isListedThreadLineage(thread.lineage)) {
      byKey.set(keyOf(thread), thread);
    }
  }
  const parentKeyOf = (thread: T): string | null => {
    const parentThreadId = sidebarParentThreadIdOf(thread.lineage);
    if (parentThreadId === null) return null;
    const parentKey = keyOf({ id: parentThreadId, environmentId: thread.environmentId });
    // A branch stays inside one project, or a fork moved elsewhere would vanish from its folder.
    return byKey.get(parentKey)?.projectId === thread.projectId ? parentKey : null;
  };
  const children = new Map<string, T[]>();
  const nested = new Set<string>();
  const parentByKey = new Map<string, string>();
  for (const thread of byKey.values()) {
    const parentKey = parentKeyOf(thread);
    if (parentKey === null) continue;
    // A parent chain that loops back would hide every thread in it.
    if (reachesItself(keyOf(thread), parentKey, byKey, parentKeyOf)) continue;
    nested.add(keyOf(thread));
    parentByKey.set(keyOf(thread), parentKey);
    const siblings = children.get(parentKey);
    if (siblings === undefined) children.set(parentKey, [thread]);
    else siblings.push(thread);
  }
  for (const siblings of children.values()) {
    siblings.sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || keyOf(left).localeCompare(keyOf(right)),
    );
  }
  const rootKeyOf = (key: string): string => {
    let cursor = key;
    for (
      let parent = parentByKey.get(cursor);
      parent !== undefined;
      parent = parentByKey.get(cursor)
    ) {
      cursor = parent;
    }
    return cursor;
  };
  return { childrenByParentKey: children, parentByKey, nestedKeys: nested, rootKeyOf };
}

export function sidebarParentCandidates<T extends ThreadTreeInput>(
  source: T,
  candidates: readonly T[],
  threads: readonly T[],
): T[] {
  const byKey = new Map(threads.map((thread) => [keyOf(thread), thread]));
  const currentParentId = sidebarParentThreadIdOf(source.lineage);
  const parentKeyOf = (thread: T) => {
    const id = sidebarParentThreadIdOf(thread.lineage);
    return id === null ? null : keyOf({ id, environmentId: thread.environmentId });
  };
  return candidates.filter(
    (thread) =>
      thread.environmentId === source.environmentId &&
      thread.projectId === source.projectId &&
      thread.archivedAt === null &&
      isListedThreadLineage(thread.lineage) &&
      thread.id !== currentParentId &&
      !reachesItself(keyOf(source), keyOf(thread), byKey, parentKeyOf),
  );
}

function reachesItself<T extends ThreadTreeInput>(
  startKey: string,
  firstParentKey: string,
  byKey: ReadonlyMap<string, T>,
  parentKeyOf: (thread: T) => string | null,
): boolean {
  const seen = new Set<string>([startKey]);
  let cursor: string | null = firstParentKey;
  while (cursor !== null) {
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    const thread = byKey.get(cursor);
    cursor = thread === undefined ? null : parentKeyOf(thread);
  }
  return false;
}

export interface ThreadTreeRow<T extends ThreadTreeInput> {
  readonly thread: T;
  readonly key: string;
  /** The row this one hangs under, for keyboard navigation; null for the top-level thread. */
  readonly parentKey: string | null;
  readonly depth: number;
  readonly childCount: number;
  readonly expanded: boolean;
}

/**
 * Flattens one top-level thread and its open branches into rows, depth first.
 * A branch is open when the user opened it or when it holds `revealKey`, the thread on screen.
 */
export function flattenThreadBranch<T extends ThreadTreeInput>(
  root: T,
  tree: ThreadTree<T>,
  expandedKeys: ReadonlySet<string>,
  revealKey: string | null,
): ThreadTreeRow<T>[] {
  const rows: ThreadTreeRow<T>[] = [];
  const holdsReveal = (key: string): boolean => {
    if (revealKey === null) return false;
    for (const child of tree.childrenByParentKey.get(key) ?? []) {
      const childKey = keyOf(child);
      if (childKey === revealKey || holdsReveal(childKey)) return true;
    }
    return false;
  };
  const visit = (thread: T, depth: number, parentKey: string | null) => {
    const key = keyOf(thread);
    const kids = tree.childrenByParentKey.get(key) ?? [];
    const expanded = kids.length > 0 && (expandedKeys.has(key) || holdsReveal(key));
    rows.push({ thread, key, parentKey, depth, childCount: kids.length, expanded });
    if (expanded) for (const child of kids) visit(child, depth + 1, key);
  };
  visit(root, 0, null);
  return rows;
}
