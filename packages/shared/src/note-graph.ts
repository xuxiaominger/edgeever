import { parseMemoLinkHref } from "./note-links";
import { resolveMemoContentDoc, type TiptapDoc, type TiptapNode, type TiptapTextNode } from "./content";

/**
 * Obsidian-style note relationship graph shared by Web and Android.
 * Nodes are notes; edges are the internal `#memo=` links an author (or the
 * assistant) placed inside a note, plus merge provenance. Everything here is
 * pure so both runtimes build the identical graph from their local mirror.
 */

export type NoteGraphSourceMemo = {
  id: string;
  title: string | null;
  notebookId: string;
  tags: string[];
  isDeleted?: boolean;
  isArchived?: boolean;
  updatedAt?: string;
  contentJson?: TiptapDoc | null;
  contentMarkdown?: string | null;
  sourceMemoIds?: string[];
  mergedIntoMemoId?: string | null;
};

export type NoteGraphNode = {
  id: string;
  title: string | null;
  notebookId: string;
  tags: string[];
  /** Total incident edges (in + out); drives the node radius. */
  degree: number;
  outgoingCount: number;
  incomingCount: number;
  /** True when the note only appears because another note links to it. */
  isMissing: boolean;
};

export type NoteGraphEdgeKind = "link" | "merge";

export type NoteGraphEdge = {
  /** Stable identity `source→target:kind`, also used as the simulation key. */
  id: string;
  source: string;
  target: string;
  kind: NoteGraphEdgeKind;
};

export type NoteGraph = {
  nodes: NoteGraphNode[];
  edges: NoteGraphEdge[];
};

export type BuildNoteGraphOptions = {
  /** Include notes in the trash as graph nodes. Defaults to false. */
  includeDeleted?: boolean;
  /** Include archived notes. Defaults to true, matching "All notes". */
  includeArchived?: boolean;
  /**
   * Represent links whose target is not in the mirror (deleted or foreign
   * notes) as placeholder nodes, like Obsidian's unresolved links. Defaults
   * to true; dangling edges are never silently dropped.
   */
  includeMissingTargets?: boolean;
  /** Remap temporary local ids (`local_*`) to their synced remote ids. */
  resolveId?: (memoId: string) => string;
};

const LEGACY_ASSISTANT_MEMO_URL = /^https:\/\/edgeever\.ai\/memo\/(memo_[0-9a-f]{32})\/?$/i;

/** Recognize the legacy note URL assistants sometimes invent, mirroring the web parser. */
const parseGraphLinkHref = (href: unknown): string | null => {
  const memoId = parseMemoLinkHref(href);
  if (memoId) return memoId;
  if (typeof href !== "string") return null;
  return LEGACY_ASSISTANT_MEMO_URL.exec(href.trim())?.[1] ?? null;
};

const collectGraphLinkIds = (doc: TiptapDoc): string[] => {
  const memoIds = new Set<string>();
  const visit = (node: TiptapNode | TiptapTextNode) => {
    if ("attrs" in node) {
      const memoId = parseGraphLinkHref(node.attrs?.href);
      if (memoId) memoIds.add(memoId);
    }
    if ("marks" in node) {
      for (const mark of node.marks ?? []) {
        const memoId = parseGraphLinkHref(mark.attrs?.href);
        if (memoId) memoIds.add(memoId);
      }
    }
    if ("content" in node) node.content?.forEach(visit);
  };
  doc.content?.forEach(visit);
  return [...memoIds];
};

/** Outgoing internal links of one note, tolerant of markdown-only legacy rows. */
export const collectNoteGraphLinkIds = (memo: Pick<NoteGraphSourceMemo, "contentJson" | "contentMarkdown">): string[] => {
  const doc = resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown);
  const fromDoc = collectGraphLinkIds(doc);
  if (fromDoc.length > 0) return fromDoc;
  // Older mirrors may keep links only in Markdown (for example AI drafts
  // serialized without a doc). Recover `[label](#memo=…)` targets from text.
  const markdown = memo.contentMarkdown ?? "";
  if (!markdown.includes("#memo=") && !markdown.includes("edgeever.ai/memo/")) return [];
  const ids = new Set<string>();
  for (const match of markdown.matchAll(/\]\(([^)\s]+)\)/g)) {
    const memoId = parseGraphLinkHref(match[1]);
    if (memoId) ids.add(memoId);
  }
  return [...ids];
};

export const buildNoteGraph = (
  memos: readonly NoteGraphSourceMemo[],
  options: BuildNoteGraphOptions = {},
): NoteGraph => {
  const resolveId = options.resolveId ?? ((memoId: string) => memoId);
  const includeDeleted = options.includeDeleted ?? false;
  const includeArchived = options.includeArchived ?? true;
  const includeMissingTargets = options.includeMissingTargets ?? true;

  const nodesById = new Map<string, NoteGraphNode>();
  for (const memo of memos) {
    if (memo.isDeleted && !includeDeleted) continue;
    if (memo.isArchived && !includeArchived) continue;
    const id = resolveId(memo.id);
    if (nodesById.has(id)) continue;
    nodesById.set(id, {
      id,
      title: memo.title,
      notebookId: memo.notebookId,
      tags: memo.tags ?? [],
      degree: 0,
      outgoingCount: 0,
      incomingCount: 0,
      isMissing: false,
    });
  }

  const edgesByKey = new Map<string, NoteGraphEdge>();
  const addEdge = (source: string, target: string, kind: NoteGraphEdgeKind) => {
    if (source === target) return;
    if (!nodesById.has(source)) return;
    if (!nodesById.has(target)) {
      if (!includeMissingTargets) return;
      nodesById.set(target, {
        id: target,
        title: null,
        notebookId: "",
        tags: [],
        degree: 0,
        outgoingCount: 0,
        incomingCount: 0,
        isMissing: true,
      });
    }
    const id = `${source}→${target}:${kind}`;
    if (edgesByKey.has(id)) return;
    edgesByKey.set(id, { id, source, target, kind });
  };

  for (const memo of memos) {
    if (memo.isDeleted && !includeDeleted) continue;
    if (memo.isArchived && !includeArchived) continue;
    const source = resolveId(memo.id);
    for (const targetId of collectNoteGraphLinkIds(memo)) {
      addEdge(source, resolveId(targetId), "link");
    }
    // Merge provenance: the merged note keeps a dashed trail to its sources.
    for (const sourceId of memo.sourceMemoIds ?? []) {
      addEdge(source, resolveId(sourceId), "merge");
    }
    if (memo.mergedIntoMemoId) {
      addEdge(source, resolveId(memo.mergedIntoMemoId), "merge");
    }
  }

  const edges = [...edgesByKey.values()];
  for (const edge of edges) {
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    if (sourceNode) {
      sourceNode.degree += 1;
      sourceNode.outgoingCount += 1;
    }
    if (targetNode) {
      targetNode.degree += 1;
      targetNode.incomingCount += 1;
    }
  }

  return { nodes: [...nodesById.values()], edges };
};

/** Node ids adjacent to `focusId` (both directions) plus the focus itself. */
export const noteGraphNeighborhood = (graph: NoteGraph, focusId: string, depth = 1): Set<string> => {
  const adjacency = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, new Set());
    adjacency.get(edge.source)!.add(edge.target);
    adjacency.get(edge.target)!.add(edge.source);
  }
  const visible = new Set<string>([focusId]);
  let frontier = [focusId];
  for (let level = 0; level < depth; level += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (visible.has(neighbor)) continue;
        visible.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return visible;
};

export type NoteGraphFilter = {
  /** Case-insensitive substring match on the node title. */
  search?: string;
  /** Restrict to one notebook (null = all). */
  notebookId?: string | null;
  /** Hide nodes without any edge, like Obsidian's "orphans" toggle. */
  hideOrphans?: boolean;
  /** Only this neighborhood (computed with noteGraphNeighborhood). */
  visibleIds?: ReadonlySet<string> | null;
  untitledLabel?: string;
};

export const filterNoteGraph = (graph: NoteGraph, filter: NoteGraphFilter): NoteGraph => {
  const search = filter.search?.trim().toLocaleLowerCase() ?? "";
  const keep = new Set<string>();
  for (const node of graph.nodes) {
    if (filter.visibleIds && !filter.visibleIds.has(node.id)) continue;
    if (filter.notebookId && node.notebookId !== filter.notebookId) continue;
    if (filter.hideOrphans && node.degree === 0) continue;
    if (search) {
      const title = (node.title?.trim() || filter.untitledLabel || node.id).toLocaleLowerCase();
      if (!title.includes(search)) continue;
    }
    keep.add(node.id);
  }
  return {
    nodes: graph.nodes.filter((node) => keep.has(node.id)),
    edges: graph.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
  };
};