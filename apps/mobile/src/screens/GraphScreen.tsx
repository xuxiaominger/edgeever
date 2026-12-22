import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator as NativeActivityIndicator, PixelRatio, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { useQuery } from "@tanstack/react-query";
import {
  buildNoteGraph,
  filterNoteGraph,
  getMemoDisplayTitle,
  noteGraphNeighborhood,
  type NoteGraph,
} from "@edgeever/shared/mobile-native";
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
import type { createMobileEdgeEverClient } from "@edgeever/client/mobile";
import { ChevronLeft, Maximize2, RefreshCw, Search, Waypoints, X } from "../components/icons";
import { Pressable, Text, TextInput } from "../components/LocalizedText";
import { listLocalGraphMemos, syncMobileLocalMirror } from "../lib/local-mirror";
import { getMobileCatalog, useMobileLocale } from "../lib/mobile-locale";
import { useMobileTheme } from "../lib/mobile-theme";
import { styles } from "./workspace-styles";
import { graphStyles, refreshGraphThemeStyles } from "./graph-styles";

/** O(n²) forces on a phone: keep the busiest hubs so frames stay smooth. */
const MAX_MOBILE_GRAPH_NODES = 300;

type GraphTransform = { scale: number; translateX: number; translateY: number };

const hitTestNode = (layout: NoteGraphLayout, x: number, y: number, transform: GraphTransform) => {
  const graphX = (x - transform.translateX) / transform.scale;
  const graphY = (y - transform.translateY) / transform.scale;
  let best: { id: string; distance: number } | null = null;
  for (const node of layout.nodes) {
    const distance = Math.hypot(node.x - graphX, node.y - graphY);
    // Touch target: at least 22px on screen regardless of zoom.
    const radius = Math.max(node.radius + 6, 22 / transform.scale);
    if (distance <= radius && (!best || distance < best.distance)) best = { id: node.id, distance };
  }
  return best?.id ?? null;
};

export const GraphScreen = ({
  client,
  dataScope,
  onClose,
  onOpenMemo,
}: {
  client: ReturnType<typeof createMobileEdgeEverClient> | null;
  dataScope: string;
  onClose: () => void;
  onOpenMemo: (memoId: string) => void;
}) => {
  const { resolvedTheme } = useMobileTheme();
  refreshGraphThemeStyles(resolvedTheme);
  const { resolvedLocale, translate } = useMobileLocale();
  const copy = getMobileCatalog(resolvedLocale).noteGraph;
  const isDark = resolvedTheme === "dark";
  const colors = useMemo(() => ({
    node: isDark ? "#34d399" : "#16a06e",
    missing: isDark ? "#475569" : "#cbd5e1",
    edge: isDark ? "#64748b" : "#94a3b8",
    edgeActive: isDark ? "#34d399" : "#16a06e",
    label: isDark ? "#e2e8f0" : "#334155",
    labelHalo: isDark ? "#020617" : "#f8fafc",
    focusRing: isDark ? "#f8fafc" : "#24292f",
    nodeRing: isDark ? "#0f172a" : "#ffffff",
  }), [isDark]);

  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [search, setSearch] = useState("");
  const [hideOrphans, setHideOrphans] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [transform, setTransform] = useState<GraphTransform>({ scale: 1, translateX: 0, translateY: 0 });
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const layoutRef = useRef<NoteGraphLayout | null>(null);
  const frameRef = useRef<number | null>(null);
  const [, setFrameTick] = useState(0);
  const dragNodeRef = useRef<{ id: string | null; startScale: number; startX: number; startY: number }>({
    id: null, startScale: 1, startX: 0, startY: 0,
  });

  const graphQuery = useQuery({
    queryKey: ["mobile", "note-graph", dataScope],
    queryFn: async () => {
      let local = await listLocalGraphMemos(dataScope);
      if (!local && client) {
        await syncMobileLocalMirror(client, dataScope);
        local = await listLocalGraphMemos(dataScope);
      }
      if (!local) throw new Error("note_graph_unavailable");
      const graph = buildNoteGraph(local.memos, {
        resolveId: (memoId) => local!.idMappings.get(memoId) ?? memoId,
      });
      if (graph.nodes.length <= MAX_MOBILE_GRAPH_NODES) return { graph, truncated: false };
      const keep = new Set(
        [...graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, MAX_MOBILE_GRAPH_NODES).map((node) => node.id),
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
      untitledLabel: copy.untitled,
    });
  }, [fullGraph, search, hideOrphans, focusId, copy.untitled]);

  const nodeById = useMemo(
    () => new Map((visibleGraph?.nodes ?? []).map((node) => [node.id, node])),
    [visibleGraph],
  );

  const displayTitle = (node: { title: string | null; isMissing: boolean }) =>
    node.isMissing ? copy.missingNode : getMemoDisplayTitle(node.title, copy.untitled);

  // react-native-svg text follows the OS font scale; the layout has to know
  // that a 1.25× caption is wider or labels will overlap on the device.
  const fontScale = PixelRatio.getFontScale();
  const labelWidthFor = useCallback((layoutNode: NoteGraphLayoutNode) => {
    const node = nodeById.get(layoutNode.id);
    if (!node) return 132;
    const title = displayTitle(node);
    const label = title.length > 18 ? `${title.slice(0, 17)}…` : title;
    return Math.max(96, noteGraphLabelWidth(label, fontScale));
  }, [nodeById, copy.missingNode, copy.untitled, fontScale]);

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
      tickNoteGraphLayout(layout);
      setFrameTick((tick) => tick + 1);
      if (layout.alpha >= 0.03 || dragNodeRef.current.id) {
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
    if (viewport.width <= 0 || viewport.height <= 0) return;
    // Fit the captions too: node-only bounds let long titles clip at the edge.
    setTransform(fitNoteGraphTransform(layout, viewport.width, viewport.height, 36, {
      labelWidth: labelWidthFor,
      labelHeight: Math.ceil(11 * fontScale * 1.3),
    }));
  }, [viewport.width, viewport.height, labelWidthFor, fontScale]);

  const graphKey = useMemo(
    () => (visibleGraph ? visibleGraph.nodes.map((node) => node.id).join("|") + "#" + visibleGraph.edges.length : ""),
    [visibleGraph],
  );
  useEffect(() => {
    if (!visibleGraph || viewport.width <= 0 || viewport.height <= 0) return;
    const layout = createNoteGraphLayout(visibleGraph, { width: viewport.width, height: viewport.height });
    // Fully settle before the first paint: phones show a stable map instantly.
    settleNoteGraphLayout(layout, 320, { labelWidth: labelWidthFor });
    layoutRef.current = layout;
    fitToView(layout);
    setFrameTick((tick) => tick + 1);
    return stopAnimation;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphKey, viewport.width > 0, viewport.height > 0]);

  useEffect(() => stopAnimation, [stopAnimation]);

  const openNode = useCallback((nodeId: string) => {
    const node = nodeById.get(nodeId);
    if (node && !node.isMissing) onOpenMemo(node.id);
  }, [nodeById, onOpenMemo]);

  const zoomBy = useCallback((factor: number) => {
    setTransform((current) => {
      const scale = Math.min(4, Math.max(0.08, current.scale * factor));
      const cx = viewport.width / 2;
      const cy = viewport.height / 2;
      const ratio = scale / current.scale;
      return {
        scale,
        translateX: cx - (cx - current.translateX) * ratio,
        translateY: cy - (cy - current.translateY) * ratio,
      };
    });
  }, [viewport.width, viewport.height]);

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart(() => {
      dragNodeRef.current.startScale = transformRef.current.scale;
      dragNodeRef.current.startX = transformRef.current.translateX;
      dragNodeRef.current.startY = transformRef.current.translateY;
    })
    .onUpdate((event) => {
      const state = dragNodeRef.current;
      const scale = Math.min(4, Math.max(0.08, state.startScale * event.scale));
      const ratio = scale / state.startScale;
      setTransform({
        scale,
        translateX: event.focalX - (event.focalX - state.startX) * ratio,
        translateY: event.focalY - (event.focalY - state.startY) * ratio,
      });
    });

  const pan = Gesture.Pan()
    .minDistance(6)
    .runOnJS(true)
    .onStart((event) => {
      const layout = layoutRef.current;
      const nodeId = layout ? hitTestNode(layout, event.x, event.y, transformRef.current) : null;
      dragNodeRef.current = {
        id: nodeId,
        startScale: transformRef.current.scale,
        startX: transformRef.current.translateX,
        startY: transformRef.current.translateY,
      };
      if (nodeId && layout) {
        const node = layout.nodes.find((item) => item.id === nodeId);
        if (node) {
          node.fixed = true;
          reheatNoteGraphLayout(layout, 0.25);
          runAnimation();
        }
      }
    })
    .onUpdate((event) => {
      const state = dragNodeRef.current;
      if (event.numberOfPointers > 1) return;
      if (!state.id) {
        setTransform({
          scale: state.startScale,
          translateX: state.startX + event.translationX,
          translateY: state.startY + event.translationY,
        });
        return;
      }
      const layout = layoutRef.current;
      const node = layout?.nodes.find((item) => item.id === state.id);
      if (!layout || !node) return;
      const current = transformRef.current;
      node.x = (event.x - current.translateX) / current.scale;
      node.y = (event.y - current.translateY) / current.scale;
      node.vx = 0;
      node.vy = 0;
      reheatNoteGraphLayout(layout, 0.2);
      runAnimation();
    })
    .onFinalize(() => {
      const state = dragNodeRef.current;
      if (state.id) {
        const layout = layoutRef.current;
        const node = layout?.nodes.find((item) => item.id === state.id);
        if (node) node.fixed = false;
        if (layout) {
          relaxNoteGraphLabels(layout, 60, labelWidthFor);
          setFrameTick((tick) => tick + 1);
        }
      }
      dragNodeRef.current = { id: null, startScale: 1, startX: 0, startY: 0 };
    });

  const tap = Gesture.Tap()
    .maxDistance(10)
    .runOnJS(true)
    .onEnd((event, success) => {
      if (!success) return;
      const layout = layoutRef.current;
      if (!layout) return;
      const nodeId = hitTestNode(layout, event.x, event.y, transformRef.current);
      if (nodeId) openNode(nodeId);
    });

  const longPress = Gesture.LongPress()
    .minDuration(450)
    .maxDistance(10)
    .runOnJS(true)
    .onStart((event) => {
      const layout = layoutRef.current;
      if (!layout) return;
      const nodeId = hitTestNode(layout, event.x, event.y, transformRef.current);
      if (nodeId) setFocusId((current) => (current === nodeId ? null : nodeId));
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(10)
    .runOnJS(true)
    .onEnd((_event, success) => {
      if (!success) return;
      const layout = layoutRef.current;
      if (layout) fitToView(layout);
    });

  const gesture = Gesture.Race(Gesture.Simultaneous(pinch, pan), Gesture.Exclusive(doubleTap, tap), longPress);

  const layout = layoutRef.current;
  const showLabels = transform.scale >= 0.55;
  const focusNode = focusId ? fullGraph?.nodes.find((node) => node.id === focusId) ?? null : null;
  return (
    <View style={graphStyles.screen}>
      <View style={styles.settingsHeader}>
        <Pressable accessibilityLabel={translate("返回")} accessibilityRole="button" onPress={onClose} style={styles.settingsBackButton}>
          <ChevronLeft color="#64748b" size={21} />
        </Pressable>
        <View style={styles.settingsHeaderTitle}>
          <Waypoints color="#047857" size={17} />
          <Text numberOfLines={1} style={styles.settingsTitle}>{copy.title}</Text>
        </View>
        <Pressable
          accessibilityLabel={copy.refresh}
          accessibilityRole="button"
          onPress={() => void graphQuery.refetch()}
          style={styles.settingsBackButton}
        >
          <RefreshCw color="#64748b" size={18} />
        </Pressable>
      </View>

      <View style={graphStyles.toolbar}>
        <View style={graphStyles.searchBox}>
          <Search color="#94a3b8" size={15} />
          <TextInput
            accessibilityLabel={copy.searchPlaceholder}
            onChangeText={setSearch}
            placeholder={copy.searchPlaceholder}
            placeholderTextColor={isDark ? "#64748b" : "#94a3b8"}
            style={graphStyles.searchInput}
            value={search}
          />
          {search ? (
            <Pressable accessibilityLabel={copy.clearSearch} accessibilityRole="button" onPress={() => setSearch("")}>
              <X color="#94a3b8" size={15} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: hideOrphans }}
          onPress={() => setHideOrphans((value) => !value)}
          style={[graphStyles.orphanToggle, hideOrphans && graphStyles.orphanToggleActive]}
        >
          <Text numberOfLines={1} style={[graphStyles.orphanToggleText, hideOrphans && graphStyles.orphanToggleTextActive]}>
            {copy.hideOrphans}
          </Text>
        </Pressable>
      </View>

      {focusNode ? (
        <Pressable
          accessibilityLabel={copy.closeFocus}
          accessibilityRole="button"
          onPress={() => setFocusId(null)}
          style={graphStyles.focusBadge}
        >
          <Text numberOfLines={1} style={graphStyles.focusBadgeText}>{copy.focusBadge.replace("{{title}}", displayTitle(focusNode))}</Text>
          <X color="#475569" size={14} />
        </Pressable>
      ) : null}

      <View
        style={graphStyles.canvas}
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setViewport({ width, height });
        }}
      >
        {graphQuery.isLoading ? (
          <View style={graphStyles.centerState}>
            <NativeActivityIndicator color={colors.node} />
            <Text style={graphStyles.centerStateText}>{copy.loading}</Text>
          </View>
        ) : graphQuery.isError ? (
          <View style={graphStyles.centerState}>
            <Text style={graphStyles.centerStateText}>{copy.loadFailed}</Text>
            <Pressable accessibilityRole="button" onPress={() => void graphQuery.refetch()} style={graphStyles.retryButton}>
              <Text style={graphStyles.retryButtonText}>{copy.retry}</Text>
            </Pressable>
          </View>
        ) : visibleGraph && visibleGraph.nodes.length === 0 ? (
          <View style={graphStyles.centerState}>
            <Text style={graphStyles.centerStateText}>
              {fullGraph && fullGraph.nodes.length > 0 ? copy.emptyFiltered : copy.empty}
            </Text>
          </View>
        ) : layout ? (
          <GestureDetector gesture={gesture}>
            <View collapsable={false} style={graphStyles.gestureSurface}>
              <Svg height={viewport.height} width={viewport.width}>
                <G transform={`translate(${transform.translateX},${transform.translateY}) scale(${transform.scale})`}>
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
                    const isActive = focusId !== null && (edge.source === focusId || edge.target === focusId);
                    return (
                      <Line
                        key={edge.id}
                        x1={source.x + ux * source.radius}
                        y1={source.y + uy * source.radius}
                        x2={target.x - ux * target.radius}
                        y2={target.y - uy * target.radius}
                        stroke={isActive ? colors.edgeActive : colors.edge}
                        strokeDasharray={graphEdge?.kind === "merge" ? "5 4" : undefined}
                        strokeOpacity={isActive ? 0.9 : 0.55}
                        strokeWidth={isActive ? 1.8 : 1.1}
                      />
                    );
                  })}
                  {layout.nodes.map((layoutNode) => {
                    const node = nodeById.get(layoutNode.id);
                    if (!node) return null;
                    const isFocused = node.id === focusId;
                    const label = displayTitle(node);
                    return (
                      <G key={node.id} transform={`translate(${layoutNode.x},${layoutNode.y})`}>
                        <Circle
                          r={layoutNode.radius}
                          fill={node.isMissing ? colors.missing : colors.node}
                          fillOpacity={node.isMissing ? 0.75 : 0.9}
                          stroke={isFocused ? colors.focusRing : colors.nodeRing}
                          strokeWidth={isFocused ? 2.5 : 1.5}
                        />
                        {showLabels || isFocused ? (
                          <SvgText
                            y={layoutNode.radius + 13}
                            textAnchor="middle"
                            fill={colors.label}
                            fontSize={11}
                            fontWeight={isFocused ? "700" : "500"}
                          >
                            {label.length > 18 ? `${label.slice(0, 17)}…` : label}
                          </SvgText>
                        ) : null}
                      </G>
                    );
                  })}
                </G>
              </Svg>
            </View>
          </GestureDetector>
        ) : null}

        {graphQuery.data?.truncated ? (
          <View pointerEvents="none" style={graphStyles.truncatedNotice}>
            <Text style={graphStyles.truncatedNoticeText}>{copy.truncated.replace("{{max}}", String(MAX_MOBILE_GRAPH_NODES))}</Text>
          </View>
        ) : null}

        <View style={graphStyles.zoomControls}>
          <Pressable accessibilityLabel={copy.zoomIn} accessibilityRole="button" onPress={() => zoomBy(1.25)} style={graphStyles.zoomButton}>
            <Text style={graphStyles.zoomButtonText}>＋</Text>
          </Pressable>
          <Pressable accessibilityLabel={copy.zoomOut} accessibilityRole="button" onPress={() => zoomBy(0.8)} style={graphStyles.zoomButton}>
            <Text style={graphStyles.zoomButtonText}>－</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={copy.fit}
            accessibilityRole="button"
            onPress={() => {
              const current = layoutRef.current;
              if (current) fitToView(current);
            }}
            style={graphStyles.zoomButton}
          >
            <Maximize2 color="#475569" size={16} />
          </Pressable>
        </View>

        {visibleGraph && visibleGraph.nodes.length > 0 ? (
          <View pointerEvents="none" style={graphStyles.statsPill}>
            <Text style={graphStyles.statsPillText}>
              {copy.stats.replace("{{notes}}", String(visibleGraph.nodes.length)).replace("{{links}}", String(visibleGraph.edges.length))}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
};