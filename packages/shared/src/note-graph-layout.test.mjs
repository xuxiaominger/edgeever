import { describe, expect, test } from "bun:test";
import { buildNoteGraph } from "./note-graph.ts";
import { createMemoLinkHref } from "./note-links.ts";
import { markdownToDoc } from "./content.ts";
import {
  createNoteGraphLayout,
  fitNoteGraphTransform,
  noteGraphBounds,
  noteGraphLabeledBounds,
  noteGraphLabelWidth,
  noteGraphNodeRadius,
  relaxNoteGraphLabels,
  reheatNoteGraphLayout,
  settleNoteGraphLayout,
  tickNoteGraphLayout,
} from "./note-graph-layout.ts";

const memo = (id, markdown) => ({
  id,
  title: id,
  notebookId: "nb",
  tags: [],
  contentJson: markdownToDoc(markdown),
  contentMarkdown: markdown,
});

const sampleGraph = () => buildNoteGraph([
  memo("memo_a", `[B](${createMemoLinkHref("memo_b")}) [C](${createMemoLinkHref("memo_c")})`),
  memo("memo_b", `[C](${createMemoLinkHref("memo_c")})`),
  memo("memo_c", ""),
  memo("memo_orphan", ""),
]);

describe("note graph force layout", () => {
  test("is deterministic for identical input", () => {
    const first = settleNoteGraphLayout(createNoteGraphLayout(sampleGraph()));
    const second = settleNoteGraphLayout(createNoteGraphLayout(sampleGraph()));
    expect(first.nodes.map((node) => [node.id, node.x, node.y]))
      .toEqual(second.nodes.map((node) => [node.id, node.x, node.y]));
  });

  test("separates nodes and cools down", () => {
    const layout = createNoteGraphLayout(sampleGraph());
    expect(layout.alpha).toBe(1);
    settleNoteGraphLayout(layout);
    expect(layout.alpha).toBeLessThan(0.02);
    for (let i = 0; i < layout.nodes.length; i += 1) {
      for (let j = i + 1; j < layout.nodes.length; j += 1) {
        const a = layout.nodes[i];
        const b = layout.nodes[j];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        expect(distance).toBeGreaterThan(a.radius + b.radius);
      }
    }
  });

  test("linked nodes settle near the spring length, not collapsed or far apart", () => {
    const layout = settleNoteGraphLayout(createNoteGraphLayout(sampleGraph()));
    const byId = new Map(layout.nodes.map((node) => [node.id, node]));
    for (const edge of layout.edges) {
      const source = byId.get(edge.source);
      const target = byId.get(edge.target);
      const distance = Math.hypot(source.x - target.x, source.y - target.y);
      expect(distance).toBeGreaterThan(source.radius + target.radius);
      expect(distance).toBeLessThan(400);
    }
  });

  test("fixed nodes stay put while dragging", () => {
    const layout = createNoteGraphLayout(sampleGraph());
    const pinned = layout.nodes[0];
    pinned.fixed = true;
    pinned.x = 123;
    pinned.y = -45;
    for (let tick = 0; tick < 50; tick += 1) tickNoteGraphLayout(layout);
    expect(pinned.x).toBe(123);
    expect(pinned.y).toBe(-45);
  });

  test("reheat revives a settled simulation without moving nodes", () => {
    const layout = settleNoteGraphLayout(createNoteGraphLayout(sampleGraph()));
    const positions = layout.nodes.map((node) => [node.x, node.y]);
    reheatNoteGraphLayout(layout, 0.5);
    expect(layout.alpha).toBe(0.5);
    expect(layout.nodes.map((node) => [node.x, node.y])).toEqual(positions);
  });

  test("node radius grows with degree but stays bounded", () => {
    expect(noteGraphNodeRadius(0)).toBeLessThan(noteGraphNodeRadius(4));
    expect(noteGraphNodeRadius(4)).toBeLessThan(noteGraphNodeRadius(100));
    expect(noteGraphNodeRadius(10000)).toBeLessThanOrEqual(22);
  });

  test("fit transform centers the graph inside the viewport", () => {
    const layout = settleNoteGraphLayout(createNoteGraphLayout(sampleGraph()));
    const { scale, translateX, translateY } = fitNoteGraphTransform(layout, 800, 600);
    const bounds = noteGraphBounds(layout);
    const centerX = ((bounds.minX + bounds.maxX) / 2) * scale + translateX;
    const centerY = ((bounds.minY + bounds.maxY) / 2) * scale + translateY;
    expect(Math.abs(centerX - 400)).toBeLessThan(1);
    expect(Math.abs(centerY - 300)).toBeLessThan(1);
    expect((bounds.maxX - bounds.minX) * scale).toBeLessThanOrEqual(800);
    expect((bounds.maxY - bounds.minY) * scale).toBeLessThanOrEqual(600);
  });

  test("label relax accepts per-node caption widths so wide CJK labels stay apart", () => {
    const layout = {
      nodes: [
        { id: "a", x: 0, y: 0, vx: 0, vy: 0, radius: 10, degree: 0, fixed: false },
        { id: "b", x: 100, y: 0, vx: 0, vy: 0, radius: 10, degree: 0, fixed: false },
      ],
      edges: [],
      alpha: 0,
    };
    const widthFor = (node) => (node.id === "a" ? 220 : 80);
    relaxNoteGraphLabels(layout, 60, widthFor);
    const dx = Math.abs(layout.nodes[0].x - layout.nodes[1].x);
    const dy = Math.abs(layout.nodes[0].y - layout.nodes[1].y);
    // The pass resolves along the axis of least penetration: either the
    // horizontal gap covers both caption widths or the vertical bands clear.
    expect(dx >= (220 + 80) / 2 || dy >= 34).toBe(true);
    expect(noteGraphLabelWidth("图谱验证 · 项目计划")).toBeGreaterThan(noteGraphLabelWidth("Visual Design"));
  });

  test("fit bounds include captions so long titles never clip at the viewport edge", () => {
    const layout = {
      nodes: [
        { id: "a", x: 0, y: 0, vx: 0, vy: 0, radius: 10, degree: 0, fixed: false },
        { id: "b", x: 200, y: 0, vx: 0, vy: 0, radius: 10, degree: 0, fixed: false },
      ],
      edges: [],
      alpha: 0,
    };
    const plain = fitNoteGraphTransform(layout, 400, 300, 20);
    const captionWidth = () => 200;
    const labeled = fitNoteGraphTransform(layout, 400, 300, 20, { labelWidth: captionWidth, labelHeight: 16 });
    expect(labeled.scale).toBeLessThan(plain.scale);
    for (const node of layout.nodes) {
      const left = (node.x - captionWidth(node) / 2) * labeled.scale + labeled.translateX;
      const right = (node.x + captionWidth(node) / 2) * labeled.scale + labeled.translateX;
      expect(left).toBeGreaterThanOrEqual(-1e-6);
      expect(right).toBeLessThanOrEqual(400 + 1e-6);
    }
    const bounds = noteGraphLabeledBounds(layout, captionWidth, 16);
    expect(bounds.minX).toBe(-100);
    expect(bounds.maxX).toBe(300);
    expect(bounds.maxY).toBeGreaterThan(layout.nodes[0].y + layout.nodes[0].radius);
  });

  test("caption width scales with the system font scale", () => {
    expect(noteGraphLabelWidth("笔记标题", 1.25)).toBeGreaterThan(noteGraphLabelWidth("笔记标题"));
  });

  test("handles empty and single-node graphs", () => {
    const empty = createNoteGraphLayout({ nodes: [], edges: [] });
    expect(tickNoteGraphLayout(empty).alpha).toBe(1);
    expect(fitNoteGraphTransform(empty, 800, 600).scale).toBeGreaterThan(0);
    const single = settleNoteGraphLayout(createNoteGraphLayout(buildNoteGraph([memo("memo_only", "")])));
    expect(single.nodes).toHaveLength(1);
    expect(Number.isFinite(single.nodes[0].x)).toBe(true);
  });
});