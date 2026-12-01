import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  buildThreadTree,
  flattenThreadBranch,
  sidebarParentCandidates,
  type ThreadTreeInput,
} from "./threadTree";

const environmentId = EnvironmentId.make("env");
const key = (id: string) => scopedThreadKey(scopeThreadRef(environmentId, ThreadId.make(id)));

function thread(
  id: string,
  parent: string | null = null,
  options: {
    relationship?: "fork" | "subagent";
    archivedAt?: string | null;
    createdAt?: string;
    sideChat?: boolean;
    projectId?: string;
    sidebarParentThreadId?: string | null;
  } = {},
): ThreadTreeInput {
  return {
    id: ThreadId.make(id),
    environmentId,
    projectId: options.projectId ?? "project",
    archivedAt: options.archivedAt ?? null,
    createdAt: options.createdAt ?? `2026-12-01T00:00:${id.length.toString().padStart(2, "0")}Z`,
    lineage: {
      parentThreadId: parent === null ? null : ThreadId.make(parent),
      relationshipToParent: parent === null ? null : (options.relationship ?? "subagent"),
      ...(options.sideChat === undefined ? {} : { sideChat: options.sideChat }),
      ...(options.sidebarParentThreadId === undefined
        ? {}
        : {
            sidebarParentThreadId:
              options.sidebarParentThreadId === null
                ? null
                : ThreadId.make(options.sidebarParentThreadId),
          }),
    },
  };
}

describe("buildThreadTree", () => {
  it("uses a manual parent for ordinary threads and can explicitly lift a fork", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("ordinary", null, { sidebarParentThreadId: "main" }),
      thread("lifted", "main", { relationship: "fork", sidebarParentThreadId: null }),
    ]);
    expect([...tree.nestedKeys]).toEqual([key("ordinary")]);
  });

  it("nests forks under their parent and leaves subagents to the parent's view", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("sub", "main"),
      thread("fork", "main", { relationship: "fork" }),
    ]);
    expect(tree.childrenByParentKey.get(key("main"))?.map((t) => t.id)).toEqual(["fork"]);
    expect([...tree.nestedKeys]).toEqual([key("fork")]);
  });

  it("keeps a thread at the top when its parent is missing or archived", () => {
    const tree = buildThreadTree([
      thread("orphan", "gone"),
      thread("main", null, { archivedAt: "2026-12-01T00:00:00Z" }),
      thread("child", "main"),
    ]);
    expect(tree.nestedKeys.size).toBe(0);
  });

  it("never hides threads in a parent loop", () => {
    const tree = buildThreadTree([thread("a", "b"), thread("b", "a")]);
    expect(tree.nestedKeys.size).toBe(0);
  });

  it("keeps a thread in its own project's folder", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("moved", "main", { relationship: "fork", projectId: "other" }),
    ]);
    expect(tree.nestedKeys.size).toBe(0);
  });

  it("finds the top of a chain of parents", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("child", "main", { relationship: "fork" }),
      thread("leaf", "child", { relationship: "fork" }),
    ]);
    expect(tree.rootKeyOf(key("leaf"))).toBe(key("main"));
    expect(tree.rootKeyOf(key("main"))).toBe(key("main"));
  });

  it("leaves side chats out of the tree", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("side", "main", { relationship: "fork", sideChat: true }),
    ]);
    expect(tree.nestedKeys.size).toBe(0);
  });

  it("orders siblings oldest first", () => {
    const tree = buildThreadTree([
      thread("main"),
      thread("late", "main", { relationship: "fork", createdAt: "2026-12-01T10:00:00Z" }),
      thread("early", "main", { relationship: "fork", createdAt: "2026-12-01T09:00:00Z" }),
    ]);
    expect(tree.childrenByParentKey.get(key("main"))?.map((t) => t.id)).toEqual(["early", "late"]);
  });
});

describe("sidebarParentCandidates", () => {
  it("keeps eligible project peers and excludes the source, current parent and descendants", () => {
    const source = thread("source", null, { sidebarParentThreadId: "parent" });
    const threads = [
      source,
      thread("parent"),
      thread("child", "source", { relationship: "fork" }),
      thread("grandchild", null, { sidebarParentThreadId: "child" }),
      thread("peer"),
      thread("other-project", null, { projectId: "other" }),
      { ...thread("elsewhere"), environmentId: EnvironmentId.make("other") },
      thread("archived", null, { archivedAt: "2026-12-01T00:00:00Z" }),
    ];
    expect(
      sidebarParentCandidates(source, threads, threads).map((candidate) => candidate.id),
    ).toEqual(["peer"]);
  });
});

describe("flattenThreadBranch", () => {
  const all = [
    thread("main"),
    thread("child", "main", { relationship: "fork", createdAt: "2026-12-01T09:00:00Z" }),
    thread("grandchild", "child", { relationship: "fork" }),
  ];
  const tree = buildThreadTree(all);
  const root = all[0]!;

  it("lists only the parent while its branch is closed", () => {
    const rows = flattenThreadBranch(root, tree, new Set(), null);
    expect(rows.map((row) => [row.thread.id, row.depth, row.expanded])).toEqual([
      ["main", 0, false],
    ]);
    expect(rows[0]?.childCount).toBe(1);
  });

  it("lists open branches depth first", () => {
    const rows = flattenThreadBranch(root, tree, new Set([key("main"), key("child")]), null);
    expect(rows.map((row) => [row.thread.id, row.depth])).toEqual([
      ["main", 0],
      ["child", 1],
      ["grandchild", 2],
    ]);
  });

  it("opens every branch above the thread on screen", () => {
    const rows = flattenThreadBranch(root, tree, new Set(), key("grandchild"));
    expect(rows.map((row) => row.thread.id)).toEqual(["main", "child", "grandchild"]);
  });
});
