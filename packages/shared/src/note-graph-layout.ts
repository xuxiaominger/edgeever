import type { NoteGraph } from "./note-graph";

/**
 * Deterministic force-directed layout for the note graph. Pure TypeScript so
 * Web (SVG/canvas) and Android (react-native-svg) share the exact same
 * simulation; no d3 or DOM dependency. Seeded placement keeps snapshots and
 * tests stable across runs.
 */

export type NoteGraphLayoutNode = {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  degree: number;
  /** Pinned nodes (being dragged) ignore forces. */
  fixed: boolean;
};

export type NoteGraphLayoutEdge = {
  id: string;
  source: string;
  target: string;
};

export type NoteGraphLayout = {
  nodes: NoteGraphLayoutNode[];
  edges: NoteGraphLayoutEdge[];
  /** Simulation heat, 1 → 0. Callers stop requesting frames below ~0.02. */
  alpha: number;
};

export type NoteGraphLabelWidth = number | ((node: NoteGraphLayoutNode) => number);

export type NoteGraphLayoutOptions = {
  /** Target spacing between linked nodes. */
  linkDistance?: number;
  /** Repulsion strength; scales with node degree like Obsidian. */
  repulsion?: number;
  /** Pull towards the origin so disconnected clusters stay on screen. */
  centerStrength?: number;
  width?: number;
  height?: number;
  /** Caption width used by the label de-overlap pass (defaults to a fixed 132px). */
  labelWidth?: NoteGraphLabelWidth;
};

const DEFAULTS = {
  linkDistance: 140,
  repulsion: 5200,
  centerStrength: 0.035,
  width: 1200,
  height: 800,
};

const MIN_ALPHA = 0.001;
const ALPHA_DECAY = 0.96;
const VELOCITY_DECAY = 0.6;
const MAX_VELOCITY = 28;
/** Extra spacing so the caption under each circle keeps clear of neighbours. */
const COLLISION_PADDING = 30;
/** Horizontal clearance for the caption text under each circle. */
const LABEL_COLLISION_PADDING = 130;

export const noteGraphNodeRadius = (degree: number): number =>
  Math.min(22, 5 + Math.sqrt(degree) * 3.2);

/** Small deterministic PRNG so the same graph always lays out identically. */
const seededRandom = (seed: number) => {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
};

const hashString = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

export const createNoteGraphLayout = (graph: NoteGraph, options: NoteGraphLayoutOptions = {}): NoteGraphLayout => {
  const config = { ...DEFAULTS, ...options };
  const random = seededRandom(hashString(graph.nodes.map((node) => node.id).join("|")) || 1);
  // Golden-angle spiral: even initial spread without overlap, deterministic.
  const spread = Math.max(config.linkDistance * 2, Math.sqrt(graph.nodes.length) * config.linkDistance * 0.6);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const nodes = graph.nodes.map((node, index) => {
    const ratio = graph.nodes.length <= 1 ? 0 : index / (graph.nodes.length - 1);
    const distance = spread * Math.sqrt(ratio) * (0.55 + random() * 0.45);
    const angle = index * goldenAngle + random() * 0.5;
    return {
      id: node.id,
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      vx: 0,
      vy: 0,
      radius: noteGraphNodeRadius(node.degree),
      degree: node.degree,
      fixed: false,
    };
  });
  return {
    nodes,
    edges: graph.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target })),
    alpha: 1,
  };
};

/**
 * Advance the simulation one tick in place and return it. O(n²) repulsion is
 * fine for personal note libraries; callers cap the node count for very large
 * workspaces. Barnes-Hut is intentionally avoided to keep the code auditable.
 */
export const tickNoteGraphLayout = (layout: NoteGraphLayout, options: NoteGraphLayoutOptions = {}): NoteGraphLayout => {
  const config = { ...DEFAULTS, ...options };
  const { nodes, edges } = layout;
  if (layout.alpha < MIN_ALPHA || nodes.length === 0) return layout;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const alpha = layout.alpha;

  // Pairwise repulsion with a hard collision floor: circles and their label
  // bands may never overlap, so dense clusters spread instead of stacking.
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i]!;
    for (let j = i + 1; j < nodes.length; j += 1) {
      const b = nodes[j]!;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distanceSquared = dx * dx + dy * dy;
      if (distanceSquared < 1e-4) {
        // Deterministic jitter separates coincident nodes.
        dx = ((i - j) % 7) * 0.13 + 0.05;
        dy = ((i + j) % 5) * 0.11 + 0.05;
        distanceSquared = dx * dx + dy * dy;
      }
      const distance = Math.sqrt(distanceSquared);
      const strength = (config.repulsion * alpha) / distanceSquared;
      let fx = (dx / distance) * strength;
      let fy = (dy / distance) * strength;
      // Labels are wide bands under each circle. Resolve overlap with an
      // anisotropic (elliptical) distance so horizontally adjacent nodes get
      // pushed far enough apart that their captions never touch.
      const ellipseX = a.radius + b.radius + LABEL_COLLISION_PADDING;
      const ellipseY = a.radius + b.radius + COLLISION_PADDING;
      const ex = dx / ellipseX;
      const ey = dy / ellipseY;
      const elliptical = Math.sqrt(ex * ex + ey * ey);
      if (elliptical < 1) {
        // Position-level relaxation (not scaled by alpha): guarantees the
        // final layout has no overlapping caption bands even after cooling.
        const overlap = (1 - elliptical) * 0.5;
        const scale = elliptical || 1;
        const moveX = (ex / scale) * overlap * ellipseX;
        const moveY = (ey / scale) * overlap * ellipseY;
        if (!a.fixed) {
          a.x -= moveX / 2;
          a.y -= moveY / 2;
        }
        if (!b.fixed) {
          b.x += moveX / 2;
          b.y += moveY / 2;
        }
      }
      a.vx -= fx;
      a.vy -= fy;
      b.vx += fx;
      b.vy += fy;
    }
  }

  // Spring attraction along edges.
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) continue;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const distance = Math.max(1, Math.sqrt(dx * dx + dy * dy));
    const desired = config.linkDistance + source.radius + target.radius;
    const strength = ((distance - desired) / distance) * 0.05 * alpha;
    const fx = dx * strength;
    const fy = dy * strength;
    source.vx += fx;
    source.vy += fy;
    target.vx -= fx;
    target.vy -= fy;
  }

  // Gentle gravity to the origin keeps orphan clusters from drifting away.
  for (const node of nodes) {
    node.vx -= node.x * config.centerStrength * alpha;
    node.vy -= node.y * config.centerStrength * alpha;
    if (node.fixed) {
      node.vx = 0;
      node.vy = 0;
      continue;
    }
    node.vx *= VELOCITY_DECAY;
    node.vy *= VELOCITY_DECAY;
    const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
    if (speed > MAX_VELOCITY) {
      node.vx = (node.vx / speed) * MAX_VELOCITY;
      node.vy = (node.vy / speed) * MAX_VELOCITY;
    }
    node.x += node.vx;
    node.y += node.vy;
  }

  layout.alpha = alpha * ALPHA_DECAY;
  return layout;
};

/**
 * Final label-band de-overlap pass. Captions are wide rectangles under each
 * circle; springs alone cannot keep them apart, so resolve rectangle
 * intersections directly along the axis of least penetration.
 */
export const relaxNoteGraphLabels = (
  layout: NoteGraphLayout,
  iterations = 60,
  labelWidth: NoteGraphLabelWidth = 132,
  labelHeight = 34,
): NoteGraphLayout => {
  const nodes = layout.nodes;
  const widthOf = typeof labelWidth === "function" ? labelWidth : () => labelWidth;
  for (let pass = 0; pass < iterations; pass += 1) {
    let moved = false;
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const overlapX = (widthOf(a) + widthOf(b)) / 2 - Math.abs(dx);
        const overlapY = labelHeight - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;
        moved = true;
        if (overlapY <= overlapX) {
          const total = overlapY + 2;
          const direction = dy >= 0 ? 1 : -1;
          if (a.fixed && !b.fixed) b.y += total * direction;
          else if (b.fixed && !a.fixed) a.y -= total * direction;
          else if (!a.fixed && !b.fixed) {
            a.y -= (total / 2) * direction;
            b.y += (total / 2) * direction;
          }
        } else {
          const total = overlapX + 2;
          const direction = dx >= 0 ? 1 : -1;
          if (a.fixed && !b.fixed) b.x += total * direction;
          else if (b.fixed && !a.fixed) a.x -= total * direction;
          else if (!a.fixed && !b.fixed) {
            a.x -= (total / 2) * direction;
            b.x += (total / 2) * direction;
          }
        }
      }
    }
    if (!moved) break;
  }
  return layout;
};

/**
 * Approximate rendered width of a graph caption at the default 11.5px UI size.
 * CJK characters are full-width while Latin glyphs are roughly half as wide;
 * passing this to the label relax pass keeps mixed-language captions apart.
 */
/** Caption band below a node: circle radius + gap to the baseline + glyph height. */
export const NOTE_GRAPH_LABEL_BASELINE_GAP = 13;

export const noteGraphLabelWidth = (label: string, fontScale = 1): number => {
  let width = 0;
  for (const character of label) {
    width += ((character.codePointAt(0) ?? 0) >= 0x2e80 ? 11.5 : 6.6) * fontScale;
  }
  return Math.ceil(width) + 8;
};

/** Run the layout to a settled state (used for tests and static previews). */
export const settleNoteGraphLayout = (layout: NoteGraphLayout, maxTicks = 300, options: NoteGraphLayoutOptions = {}): NoteGraphLayout => {
  for (let tick = 0; tick < maxTicks && layout.alpha >= MIN_ALPHA; tick += 1) {
    tickNoteGraphLayout(layout, options);
  }
  relaxNoteGraphLabels(layout, 60, options.labelWidth ?? 132);
  return layout;
};

/** Reheat after a drag or data change without resetting positions. */
export const reheatNoteGraphLayout = (layout: NoteGraphLayout, alpha = 0.5): NoteGraphLayout => {
  layout.alpha = Math.max(layout.alpha, alpha);
  return layout;
};

export type NoteGraphBounds = { minX: number; minY: number; maxX: number; maxY: number };

export const noteGraphBounds = (layout: NoteGraphLayout): NoteGraphBounds => {
  if (layout.nodes.length === 0) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of layout.nodes) {
    minX = Math.min(minX, node.x - node.radius);
    minY = Math.min(minY, node.y - node.radius);
    maxX = Math.max(maxX, node.x + node.radius);
    maxY = Math.max(maxY, node.y + node.radius);
  }
  return { minX, minY, maxX, maxY };
};

/**
 * Bounds of the whole picture, including the caption drawn under every node.
 * Fitting against these bounds keeps long titles from being clipped by the
 * viewport edge. The caller supplies the same per-node caption width used by
 * the label de-overlap pass.
 */
export const noteGraphLabeledBounds = (
  layout: NoteGraphLayout,
  labelWidth: NoteGraphLabelWidth,
  labelHeight = 16,
): NoteGraphBounds => {
  if (layout.nodes.length === 0) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  const widthOf = typeof labelWidth === "function" ? labelWidth : () => labelWidth;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of layout.nodes) {
    const halfWidth = Math.max(node.radius, widthOf(node) / 2);
    minX = Math.min(minX, node.x - halfWidth);
    maxX = Math.max(maxX, node.x + halfWidth);
    minY = Math.min(minY, node.y - node.radius);
    maxY = Math.max(maxY, node.y + node.radius + NOTE_GRAPH_LABEL_BASELINE_GAP + labelHeight);
  }
  return { minX, minY, maxX, maxY };
};

export type NoteGraphFitOptions = {
  /** When set, captions are included in the fitted bounds. */
  labelWidth?: NoteGraphLabelWidth;
  /** Caption height below a node, in graph-space units (default 16). */
  labelHeight?: number;
};

/** Fit-to-view transform: scale + translation mapping graph space into a viewport. */
export const fitNoteGraphTransform = (
  layout: NoteGraphLayout,
  viewportWidth: number,
  viewportHeight: number,
  padding = 48,
  options: NoteGraphFitOptions = {},
): { scale: number; translateX: number; translateY: number } => {
  const bounds = options.labelWidth === undefined
    ? noteGraphBounds(layout)
    : noteGraphLabeledBounds(layout, options.labelWidth, options.labelHeight);
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(
    2,
    Math.max(0.05, Math.min((viewportWidth - padding * 2) / width, (viewportHeight - padding * 2) / height)),
  );
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  return {
    scale,
    translateX: viewportWidth / 2 - centerX * scale,
    translateY: viewportHeight / 2 - centerY * scale,
  };
};