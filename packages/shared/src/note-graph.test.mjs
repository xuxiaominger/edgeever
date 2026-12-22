import { describe, expect, test } from "bun:test";
import {
  buildNoteGraph,
  collectNoteGraphLinkIds,
  filterNoteGraph,
  noteGraphNeighborhood,
} from "./note-graph.ts";
import { createMemoLinkHref } from "./note-links.ts";
import { markdownToDoc } from "./content.ts";

const memo = (id, markdown, overrides = {}) => ({
  id,
  title: `标题 ${id}`,
  notebookId: "nb_main",
  tags: [],
  contentJson: markdownToDoc(markdown),
  contentMarkdown: markdown,
  ...overrides,
});

describe("note graph construction", () => {
  test("creates directed edges from internal note links and counts degrees", () => {
    const graph = buildNoteGraph([
      memo("memo_a", `参见 [B](${createMemoLinkHref("memo_b")}) 和 [C](${createMemoLinkHref("memo_c")})`),
      memo("memo_b", `回链 [A](${createMemoLinkHref("memo_a")})`),
      memo("memo_c", "孤立内容"),
    ]);
    expect(graph.nodes.map((node) => node.id).sort()).toEqual(["memo_a", "memo_b", "memo_c"]);
    expect(graph.edges).toEqual([
      { id: "memo_a→memo_b:link", source: "memo_a", target: "memo_b", kind: "link" },
      { id: "memo_a→memo_c:link", source: "memo_a", target: "memo_c", kind: "link" },
      { id: "memo_b→memo_a:link", source: "memo_b", target: "memo_a", kind: "link" },
    ]);
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    expect(byId.get("memo_a")).toMatchObject({ degree: 3, outgoingCount: 2, incomingCount: 1 });
    expect(byId.get("memo_c")).toMatchObject({ degree: 1, outgoingCount: 0, incomingCount: 1 });
  });

  test("deduplicates repeated links and ignores self references", () => {
    const graph = buildNoteGraph([
      memo("memo_a", `[B](${createMemoLinkHref("memo_b")}) [再次B](${createMemoLinkHref("memo_b", "小节")}) [自己](${createMemoLinkHref("memo_a")})`),
      memo("memo_b", ""),
    ]);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0]).toMatchObject({ source: "memo_a", target: "memo_b", kind: "link" });
  });

  test("keeps dangling links as missing placeholder nodes by default", () => {
    const graph = buildNoteGraph([memo("memo_a", `[丢失](${createMemoLinkHref("memo_gone")})`)]);
    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes.find((node) => node.id === "memo_gone")).toMatchObject({ isMissing: true, title: null });
    const strict = buildNoteGraph([memo("memo_a", `[丢失](${createMemoLinkHref("memo_gone")})`)], { includeMissingTargets: false });
    expect(strict.nodes).toHaveLength(1);
    expect(strict.edges).toHaveLength(0);
  });

  test("excludes trash by default and honors includeDeleted / includeArchived", () => {
    const memos = [
      memo("memo_live", `[删](${createMemoLinkHref("memo_trash")})`),
      memo("memo_trash", "", { isDeleted: true }),
      memo("memo_arch", "", { isArchived: true }),
    ];
    const defaultGraph = buildNoteGraph(memos);
    expect(defaultGraph.nodes.some((node) => node.id === "memo_trash" && !node.isMissing)).toBe(false);
    expect(defaultGraph.nodes.some((node) => node.id === "memo_arch")).toBe(true);
    const withTrash = buildNoteGraph(memos, { includeDeleted: true });
    expect(withTrash.nodes.find((node) => node.id === "memo_trash")).toMatchObject({ isMissing: false });
    const noArchive = buildNoteGraph(memos, { includeArchived: false });
    expect(noArchive.nodes.some((node) => node.id === "memo_arch")).toBe(false);
  });

  test("remaps temporary local ids on both endpoints", () => {
    const graph = buildNoteGraph([
      memo("local_draft", `[B](${createMemoLinkHref("memo_b")})`, { contentJson: null }),
      memo("memo_b", `[草稿](${createMemoLinkHref("local_draft")})`),
    ], { resolveId: (id) => (id === "local_draft" ? "memo_synced" : id) });
    expect(graph.nodes.map((node) => node.id).sort()).toEqual(["memo_b", "memo_synced"]);
    expect(graph.edges.map((edge) => `${edge.source}->${edge.target}`).sort()).toEqual([
      "memo_b->memo_synced",
      "memo_synced->memo_b",
    ]);
  });

  test("adds merge provenance edges", () => {
    const graph = buildNoteGraph([
      memo("memo_merged", "", { sourceMemoIds: ["memo_src"] }),
      memo("memo_src", "", { mergedIntoMemoId: "memo_merged" }),
    ]);
    expect(graph.edges).toEqual([
      { id: "memo_merged→memo_src:merge", source: "memo_merged", target: "memo_src", kind: "merge" },
      { id: "memo_src→memo_merged:merge", source: "memo_src", target: "memo_merged", kind: "merge" },
    ]);
  });

  test("recovers links from markdown-only legacy rows and legacy assistant URLs", () => {
    const markdown = `见 [B](${createMemoLinkHref("memo_b")}) 与 [C](https://edgeever.ai/memo/memo_0123456789abcdef0123456789abcdef)`;
    expect(collectNoteGraphLinkIds({ contentJson: null, contentMarkdown: markdown }).sort()).toEqual([
      "memo_0123456789abcdef0123456789abcdef",
      "memo_b",
    ]);
    expect(collectNoteGraphLinkIds({ contentJson: null, contentMarkdown: "无链接" })).toEqual([]);
  });
});

describe("note graph navigation helpers", () => {
  const graph = buildNoteGraph([
    memo("memo_a", `[B](${createMemoLinkHref("memo_b")})`),
    memo("memo_b", `[C](${createMemoLinkHref("memo_c")})`),
    memo("memo_c", ""),
    memo("memo_orphan", ""),
  ]);

  test("computes local neighborhoods with depth", () => {
    expect([...noteGraphNeighborhood(graph, "memo_a", 1)].sort()).toEqual(["memo_a", "memo_b"]);
    expect([...noteGraphNeighborhood(graph, "memo_a", 2)].sort()).toEqual(["memo_a", "memo_b", "memo_c"]);
    expect([...noteGraphNeighborhood(graph, "memo_orphan", 1)]).toEqual(["memo_orphan"]);
  });

  test("filters by search, notebook, orphans and visible id set", () => {
    const searched = filterNoteGraph(graph, { search: "memo_b" });
    expect(searched.nodes.map((node) => node.id)).toEqual(["memo_b"]);
    expect(searched.edges).toHaveLength(0);

    const noOrphans = filterNoteGraph(graph, { hideOrphans: true });
    expect(noOrphans.nodes.some((node) => node.id === "memo_orphan")).toBe(false);

    const scoped = filterNoteGraph(graph, { visibleIds: noteGraphNeighborhood(graph, "memo_a", 1) });
    expect(scoped.nodes.map((node) => node.id).sort()).toEqual(["memo_a", "memo_b"]);
    expect(scoped.edges).toHaveLength(1);

    const notebookFiltered = filterNoteGraph(
      buildNoteGraph([
        memo("memo_a", `[B](${createMemoLinkHref("memo_b")})`),
        memo("memo_b", "", { notebookId: "nb_other" }),
      ]),
      { notebookId: "nb_main" },
    );
    expect(notebookFiltered.nodes.map((node) => node.id)).toEqual(["memo_a"]);
  });
});