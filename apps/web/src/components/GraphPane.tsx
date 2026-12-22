import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronLeft, Loader2, Maximize2, Minus, Plus, RefreshCw, Search, Waypoints, X } from "lucide-react";
import {
  buildNoteGraph,
  filterNoteGraph,
  getMemoDisplayTitle,
  noteGraphNeighborhood,
  type NoteGraph,
  type NoteGraphNode,
} from "@edgeever/shared";
import {
  createNoteGraphLayout,
  fitNoteGraphTransform,
  noteGraphLabelWidth,
  reheatNoteGraphLayout,
  relaxNoteGraphLabels,
  settleNoteGraphLayout,
  tickNoteGraphLayout,
  type NoteGraphLayout,
  type NoteGraphLayoutNode,
} from "@edgeever/shared/note-graph-layout";
import { Button } from "@/components/ui/button";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { WORKSPACE_PAGE_TITLE_CLASSNAME } from "@/lib/workspace-ui";
import type { EdgeEverRepository } from "@/lib/repository";
import { ExecutionCenterButton } from "@/components/execution/ExecutionCenterButton";

/** Above this the O(n²) simulation would jank the UI; keep the busiest hubs. */
const MAX_GRAPH_NODES = 600;

type GraphTransform = { scale: number; translateX: number; translateY: number };

type GraphPaneProps = {
  onClose: () => void;
  repository: EdgeEverRepository;
  onOpenMemo: (memoId: string) => void;
  onOpenExecutionCenter: () => void;
};

const useElementSize = (ref: React.RefObject<HTMLDivElement | null>) => {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
};

export const GraphPane = ({ onClose, repository, onOpenMemo, onOpenExecutionCenter }: GraphPaneProps) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { width, height } = useElementSize(containerRef);
  const [search, setSearch] = useState("");
  const [hideOrphans, setHideOrphans] = useState(false);
  const [showArrows, setShowArrows] = useState(true);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [transform, setTransform] = useState<GraphTransform>({ scale: 1, translateX: 0, translateY: 0 });
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const layoutRef = useRef<NoteGraphLayout | null>(null);
  const frameRef = useRef<number | null>(null);
  const [, setFrameTick] = useState(0);
  const dragRef = useRef<
    | { kind: "pan"; startX: number; startY: number; origin: GraphTransform }
    | { kind: "node"; nodeId: string; moved: boolean }
    | null
  >(null);
  const pinchRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const openTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ nodeId: string; time: number } | null>(null);
  useEffect(() => () => {
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
  }, []);

  const graphQuery = useQuery({
    queryKey: ["note-graph"],
    queryFn: async () => {
      if (!repository.listGraphMemos) throw new Error("note_graph_unavailable");
      const { memos, idMappings } = await repository.listGraphMemos();
      const graph = buildNoteGraph(memos, {
        resolveId: (memoId) => idMappings.get(memoId) ?? memoId,
      });
      if (graph.nodes.length <= MAX_GRAPH_NODES) return { graph, truncated: false };
      // Keep the most connected notes so the map stays readable and fast.
      const keep = new Set(
        [...graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, MAX_GRAPH_NODES).map((node) => node.id),
      );
      return {
        graph: {
          nodes: graph.nodes.filter((node) => keep.has(node.id)),
          edges: graph.edges.filter((edge) => keep.has(edge.source) && keep.has(edge.target)),
        } satisfies NoteGraph,
        truncated: true,
      };
    },
    staleTime: 30_000,
  });

  const fullGraph = graphQuery.data?.graph ?? null;

  const visibleGraph = useMemo(() => {
    if (!fullGraph) return null;
    return filterNoteGraph(fullGraph, {
      search,
      hideOrphans,
      visibleIds: focusId ? noteGraphNeighborhood(fullGraph, focusId, 1) : null,
      untitledLabel: t("noteGraph.untitled"),
    });
  }, [fullGraph, search, hideOrphans, focusId, t]);

  const nodeById = useMemo(
    () => new Map((visibleGraph?.nodes ?? []).map((node) => [node.id, node])),
    [visibleGraph],
  );

  const displayTitle = useCallback(
    (node: NoteGraphNode) =>
      node.isMissing ? t("noteGraph.missingNode") : getMemoDisplayTitle(node.title, t("noteGraph.untitled")),
    [t],
  );

  const labelWidthFor = useCallback(
    (layoutNode: NoteGraphLayoutNode) => {
      const node = nodeById.get(layoutNode.id);
      if (!node) return 132;
      const title = displayTitle(node);
      const label = title.length > 16 ? `${title.slice(0, 15)}…` : title;
      return Math.max(96, noteGraphLabelWidth(label));
    },
    [displayTitle, nodeById],
  );

  const stopAnimation = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const runAnimation = useCallback(() => {
    stopAnimation();
    const step = () => {
      const layout = layoutRef.current;
      if (!layout) return;
      // Two ticks per frame settle quickly without a long animation tail.
      tickNoteGraphLayout(layout);
      tickNoteGraphLayout(layout);
      setFrameTick((tick) => tick + 1);
      if (layout.alpha >= 0.02 || dragRef.current?.kind === "node") {
        frameRef.current = requestAnimationFrame(step);
      } else {
        relaxNoteGraphLabels(layout, 60, labelWidthFor);
        setFrameTick((tick) => tick + 1);
        frameRef.current = null;
      }
    };
    frameRef.current = requestAnimationFrame(step);
  }, [stopAnimation, labelWidthFor]);

  const fitToView = useCallback((layout: NoteGraphLayout) => {
    if (width <= 0 || height <= 0) return;
    // Fit the captions too: node-only bounds let long titles clip at the edge.
    setTransform(fitNoteGraphTransform(layout, width, height, 48, {
      labelWidth: labelWidthFor,
      labelHeight: 18,
    }));
  }, [width, height, labelWidthFor]);

  // Rebuild the simulation whenever the visible graph changes.
  const graphKey = useMemo(
    () => (visibleGraph ? visibleGraph.nodes.map((node) => node.id).join("|") + "#" + visibleGraph.edges.length : ""),
    [visibleGraph],
  );
  useEffect(() => {
    if (!visibleGraph || width <= 0 || height <= 0) return;
    const layout = createNoteGraphLayout(visibleGraph, { width, height });
    // Settle fully (including the label de-overlap pass) so the first paint
    // is already a readable, stable map. Drags reheat the simulation live.
    settleNoteGraphLayout(layout, 400, { labelWidth: labelWidthFor });
    layoutRef.current = layout;
    fitToView(layout);
    setFrameTick((tick) => tick + 1);
    return stopAnimation;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey, width > 0, height > 0]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const zoomBy = useCallback((factor: number, centerX?: number, centerY?: number) => {
    setTransform((current) => {
      const scale = Math.min(4, Math.max(0.08, current.scale * factor));
      const cx = centerX ?? width / 2;
      const cy = centerY ?? height / 2;
      const ratio = scale / current.scale;
      return {
        scale,
        translateX: cx - (cx - current.translateX) * ratio,
        translateY: cy - (cy - current.translateY) * ratio,
      };
    });
  }, [width, height]);

  const handleWheel = useCallback((event: React.WheelEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    zoomBy(Math.exp(-event.deltaY * 0.0016), event.clientX - rect.left, event.clientY - rect.top);
  }, [zoomBy]);

  const toGraphPoint = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const current = transformRef.current;
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - current.translateX) / current.scale,
      y: (clientY - rect.top - current.translateY) / current.scale,
    };
  }, []);

  const handlePointerDown = useCallback((event: React.PointerEvent) => {
    if (event.pointerType === "touch") {
      pinchRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchRef.current.size === 2) {
        dragRef.current = null;
        return;
      }
    }
    const target = event.target instanceof Element ? event.target.closest("[data-graph-node-id]") : null;
    const nodeId = target?.getAttribute("data-graph-node-id") ?? null;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    if (nodeId && layoutRef.current) {
      const node = layoutRef.current.nodes.find((item) => item.id === nodeId);
      if (node) {
        node.fixed = true;
        dragRef.current = { kind: "node", nodeId, moved: false };
        reheatNoteGraphLayout(layoutRef.current, 0.3);
        runAnimation();
        return;
      }
    }
    dragRef.current = { kind: "pan", startX: event.clientX, startY: event.clientY, origin: transformRef.current };
  }, [runAnimation]);

  const handlePointerMove = useCallback((event: React.PointerEvent) => {
    if (event.pointerType === "touch" && pinchRef.current.has(event.pointerId)) {
      const previous = pinchRef.current.get(event.pointerId)!;
      pinchRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchRef.current.size === 2) {
        const [a, b] = [...pinchRef.current.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const prevA = event.pointerId === [...pinchRef.current.keys()][0] ? previous : a;
        const prevB = event.pointerId === [...pinchRef.current.keys()][1] ? previous : b;
        const prevDistance = Math.hypot(prevA.x - prevB.x, prevA.y - prevB.y);
        if (prevDistance > 0 && distance > 0) {
          const rect = containerRef.current?.getBoundingClientRect();
          zoomBy(distance / prevDistance, rect ? (a.x + b.x) / 2 - rect.left : undefined, rect ? (a.y + b.y) / 2 - rect.top : undefined);
        }
        return;
      }
    }
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pan") {
      setTransform({
        ...drag.origin,
        translateX: drag.origin.translateX + (event.clientX - drag.startX),
        translateY: drag.origin.translateY + (event.clientY - drag.startY),
      });
      return;
    }
    const layout = layoutRef.current;
    const node = layout?.nodes.find((item) => item.id === drag.nodeId);
    if (!layout || !node) return;
    const point = toGraphPoint(event.clientX, event.clientY);
    if (Math.hypot(point.x - node.x, point.y - node.y) > 2) drag.moved = true;
    node.x = point.x;
    node.y = point.y;
    node.vx = 0;
    node.vy = 0;
    reheatNoteGraphLayout(layout, 0.25);
    runAnimation();
  }, [runAnimation, toGraphPoint, zoomBy]);

  const handlePointerUp = useCallback((event: React.PointerEvent) => {
    pinchRef.current.delete(event.pointerId);
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.kind !== "node") return;
    const layout = layoutRef.current;
    const node = layout?.nodes.find((item) => item.id === drag.nodeId);
    if (node) node.fixed = false;
    if (drag.moved && layout) {
      relaxNoteGraphLabels(layout, 60, labelWidthFor);
      setFrameTick((tick) => tick + 1);
    }
    if (!drag.moved) {
      // Pointer capture retargets click/dblclick to the container, so detect
      // the double-tap here: second tap on the same node focuses instead.
      const nodeId = drag.nodeId;
      const now = Date.now();
      const last = lastTapRef.current;
      if (last && last.nodeId === nodeId && now - last.time < 320) {
        lastTapRef.current = null;
        if (openTimerRef.current !== null) {
          window.clearTimeout(openTimerRef.current);
          openTimerRef.current = null;
        }
        setFocusId((current) => (current === nodeId ? null : nodeId));
        return;
      }
      lastTapRef.current = { nodeId, time: now };
      // Defer the single-click open so a double-tap (focus) can cancel it.
      if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current);
      openTimerRef.current = window.setTimeout(() => {
        openTimerRef.current = null;
        const graphNode = nodeById.get(nodeId);
        if (graphNode && !graphNode.isMissing) onOpenMemo(graphNode.id);
      }, 320);
    }
  }, [nodeById, onOpenMemo, labelWidthFor]);

  const layout = layoutRef.current;
  const activeId = hoverId ?? focusId;
  const highlightIds = useMemo(() => {
    if (!activeId || !visibleGraph) return null;
    return noteGraphNeighborhood(visibleGraph, activeId, 1);
  }, [activeId, visibleGraph]);

  const focusNode = focusId ? nodeById.get(focusId) ?? fullGraph?.nodes.find((node) => node.id === focusId) ?? null : null;
  const showLabels = transform.scale >= 0.5;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-card">
      <header className="flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-end justify-between border-b border-slate-200 px-6 pb-3 pt-[env(safe-area-inset-top)] lg:h-16 lg:items-center lg:pb-0 lg:pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <ButtonTooltip title={t("common.back")}>
            <Button size="icon" variant="ghost" aria-label={t("common.back")} onClick={onClose} className="h-9 w-9 rounded-lg hover:bg-slate-100">
              <ChevronLeft className="h-5 w-5 text-slate-500" />
            </Button>
          </ButtonTooltip>
          <div className="min-w-0">
            <h1 className={`flex items-center gap-2 ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}><Waypoints className="h-4 w-4 text-slate-900" />{t("noteGraph.title")}</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              {visibleGraph
                ? t("noteGraph.stats", { notes: visibleGraph.nodes.length, links: visibleGraph.edges.length })
                : t("noteGraph.loading")}
            </p>
          </div>
        </div>
        <ExecutionCenterButton onClick={onOpenExecutionCenter} />
      </header>

      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 px-4 py-2 lg:px-6">
        <div className="relative min-w-0 flex-1 basis-52 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="h-9 pl-8 pr-8"
            value={search}
            placeholder={t("noteGraph.searchPlaceholder")}
            aria-label={t("noteGraph.searchPlaceholder")}
            onChange={(event) => setSearch(event.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label={t("noteGraph.clearSearch")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              onClick={() => setSearch("")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
          <Switch checked={hideOrphans} onCheckedChange={setHideOrphans} aria-label={t("noteGraph.hideOrphans")} />
          {t("noteGraph.hideOrphans")}
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
          <Switch checked={showArrows} onCheckedChange={setShowArrows} aria-label={t("noteGraph.showArrows")} />
          {t("noteGraph.showArrows")}
        </label>
        {focusNode && (
          <button
            type="button"
            className="flex min-w-0 items-center gap-1.5 rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            onClick={() => setFocusId(null)}
          >
            <span className="max-w-48 truncate">{t("noteGraph.focusBadge", { title: displayTitle(focusNode) })}</span>
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        )}
        <ButtonTooltip title={t("noteGraph.refresh")}>
          <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("noteGraph.refresh")} onClick={() => void graphQuery.refetch()}>
            <RefreshCw className={cn("h-4 w-4", graphQuery.isFetching && "animate-spin")} />
          </Button>
        </ButtonTooltip>
      </div>

      <div
        ref={containerRef}
        className="relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-workspace-canvas"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        role="application"
        aria-label={t("noteGraph.title")}
      >
        {graphQuery.isLoading ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500" role="status">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("noteGraph.loading")}
          </div>
        ) : graphQuery.isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-slate-600">{t("noteGraph.loadFailed")}</p>
            <Button variant="outline" size="sm" onClick={() => void graphQuery.refetch()}>{t("noteGraph.retry")}</Button>
          </div>
        ) : visibleGraph && visibleGraph.nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-sm leading-6 text-slate-500">
            {fullGraph && fullGraph.nodes.length > 0 ? t("noteGraph.emptyFiltered") : t("noteGraph.empty")}
          </div>
        ) : layout ? (
          <svg className="h-full w-full" width={width} height={height}>
            <defs>
              <marker id="edgeever-graph-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="rgb(var(--slate-400-rgb))" />
              </marker>
              <marker id="edgeever-graph-arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 1 L 9 5 L 0 9 z" fill="var(--brand-green)" />
              </marker>
            </defs>
            <g transform={`translate(${transform.translateX},${transform.translateY}) scale(${transform.scale})`}>
              {layout.edges.map((edge) => {
                const source = layout.nodes.find((node) => node.id === edge.source);
                const target = layout.nodes.find((node) => node.id === edge.target);
                if (!source || !target) return null;
                const graphEdge = visibleGraph?.edges.find((item) => item.id === edge.id);
                const dx = target.x - source.x;
                const dy = target.y - source.y;
                const distance = Math.max(1, Math.hypot(dx, dy));
                const ux = dx / distance;
                const uy = dy / distance;
                const x1 = source.x + ux * source.radius;
                const y1 = source.y + uy * source.radius;
                const x2 = target.x - ux * (target.radius + (showArrows ? 5 : 0));
                const y2 = target.y - uy * (target.radius + (showArrows ? 5 : 0));
                const isActive = Boolean(highlightIds && highlightIds.has(edge.source) && highlightIds.has(edge.target) && (edge.source === activeId || edge.target === activeId));
                const dimmed = Boolean(highlightIds && !isActive);
                return (
                  <line
                    key={edge.id}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={isActive ? "var(--brand-green)" : "rgb(var(--slate-400-rgb))"}
                    strokeWidth={isActive ? 1.8 : 1.1}
                    strokeOpacity={dimmed ? 0.12 : isActive ? 0.9 : 0.5}
                    strokeDasharray={graphEdge?.kind === "merge" ? "5 4" : undefined}
                    markerEnd={showArrows ? `url(#edgeever-graph-arrow${isActive ? "-active" : ""})` : undefined}
                  />
                );
              })}
              {layout.nodes.map((layoutNode) => {
                const node = nodeById.get(layoutNode.id);
                if (!node) return null;
                const dimmed = Boolean(highlightIds && !highlightIds.has(node.id));
                const isFocused = node.id === focusId;
                const label = displayTitle(node);
                return (
                  <g
                    key={node.id}
                    data-graph-node-id={node.id}
                    transform={`translate(${layoutNode.x},${layoutNode.y})`}
                    opacity={dimmed ? 0.18 : 1}
                    className="cursor-pointer"
                    onPointerEnter={() => setHoverId(node.id)}
                    onPointerLeave={() => setHoverId((current) => (current === node.id ? null : current))}
                    tabIndex={0}
                    role="button"
                    aria-label={label}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !node.isMissing) onOpenMemo(node.id);
                      if (event.key === " ") {
                        event.preventDefault();
                        setFocusId((current) => (current === node.id ? null : node.id));
                      }
                    }}
                  >
                    <circle
                      r={layoutNode.radius}
                      fill={node.isMissing ? "rgb(var(--slate-300-rgb))" : "var(--brand-green)"}
                      fillOpacity={node.isMissing ? 0.7 : 0.85}
                      stroke={isFocused ? "rgb(var(--slate-950-rgb))" : "hsl(var(--card))"}
                      strokeWidth={isFocused ? 2.5 : 1.5}
                    />
                  </g>
                );
              })}
              {/* Labels render above every circle so captions stay legible. */}
              {layout.nodes.map((layoutNode) => {
                const node = nodeById.get(layoutNode.id);
                if (!node) return null;
                const isFocused = node.id === focusId;
                if (!showLabels && node.id !== activeId && !isFocused) return null;
                const dimmed = Boolean(highlightIds && !highlightIds.has(node.id));
                const label = displayTitle(node);
                return (
                  <text
                    key={`label-${node.id}`}
                    x={layoutNode.x}
                    y={layoutNode.y + layoutNode.radius + 13}
                    textAnchor="middle"
                    className="pointer-events-none"
                    fill="rgb(var(--slate-700-rgb))"
                    fontSize={11.5}
                    fontWeight={isFocused || node.id === activeId ? 700 : 500}
                    stroke="hsl(var(--card))"
                    strokeWidth={3}
                    paintOrder="stroke"
                    opacity={dimmed ? 0.18 : 1}
                  >
                    {label.length > 16 ? `${label.slice(0, 15)}…` : label}
                  </text>
                );
              })}
            </g>
          </svg>
        ) : null}

        {graphQuery.data?.truncated && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
            {t("noteGraph.truncated", { max: MAX_GRAPH_NODES })}
          </div>
        )}

        <div className="absolute bottom-3 right-3 flex flex-col gap-1 rounded-lg border border-slate-200 bg-card p-1 shadow-sm">
          <ButtonTooltip title={t("noteGraph.zoomIn")}>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("noteGraph.zoomIn")} onClick={() => zoomBy(1.25)}>
              <Plus className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
          <ButtonTooltip title={t("noteGraph.zoomOut")}>
            <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t("noteGraph.zoomOut")} onClick={() => zoomBy(0.8)}>
              <Minus className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
          <ButtonTooltip title={t("noteGraph.fit")}>
            <Button
              size="icon"
              variant="ghost"
              className="h-8 w-8"
              aria-label={t("noteGraph.fit")}
              onClick={() => {
                const current = layoutRef.current;
                if (current) fitToView(current);
              }}
            >
              <Maximize2 className="h-4 w-4" />
            </Button>
          </ButtonTooltip>
        </div>

        {visibleGraph && visibleGraph.nodes.length > 0 && (
          <div className="pointer-events-none absolute bottom-3 left-3 hidden rounded-md bg-card/85 px-3 py-1.5 text-[11px] leading-4 text-slate-500 shadow-sm sm:block">
            {t("noteGraph.hint")}
          </div>
        )}
      </div>
    </div>
  );
};