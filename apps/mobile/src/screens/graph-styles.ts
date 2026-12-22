import { StyleSheet } from "react-native";
import { resolveMobileThemeStyles, type MobileResolvedTheme } from "../lib/mobile-theme";

const baseGraphStyles = StyleSheet.create({
  screen: {
    backgroundColor: "#f8fafc",
    flex: 1,
  },
  toolbar: {
    alignItems: "center",
    borderBottomColor: "#f1f5f9",
    borderBottomWidth: 1,
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchBox: {
    alignItems: "center",
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    flexDirection: "row",
    gap: 6,
    height: 38,
    paddingHorizontal: 10,
  },
  searchInput: {
    color: "#0f172a",
    flex: 1,
    fontSize: 14,
    height: 36,
    paddingVertical: 0,
  },
  orphanToggle: {
    borderColor: "#e2e8f0",
    borderRadius: 10,
    borderWidth: 1,
    height: 38,
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  orphanToggleActive: {
    backgroundColor: "#0f172a",
    borderColor: "#0f172a",
  },
  orphanToggleText: {
    color: "#475569",
    fontSize: 12,
    fontWeight: "600",
  },
  orphanToggleTextActive: {
    color: "#ffffff",
  },
  focusBadge: {
    alignItems: "center",
    alignSelf: "flex-start",
    backgroundColor: "#f1f5f9",
    borderColor: "#cbd5e1",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    marginLeft: 12,
    marginTop: 8,
    maxWidth: "80%",
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  focusBadgeText: {
    color: "#334155",
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "700",
  },
  canvas: {
    flex: 1,
    overflow: "hidden",
  },
  gestureSurface: {
    flex: 1,
  },
  centerState: {
    alignItems: "center",
    flex: 1,
    gap: 12,
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  centerStateText: {
    color: "#64748b",
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
  },
  retryButton: {
    backgroundColor: "#0f172a",
    borderRadius: 10,
    paddingHorizontal: 18,
    paddingVertical: 9,
  },
  retryButtonText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  truncatedNotice: {
    backgroundColor: "#fffbeb",
    borderColor: "#fde68a",
    borderRadius: 8,
    borderWidth: 1,
    left: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    position: "absolute",
    top: 12,
  },
  truncatedNoticeText: {
    color: "#92400e",
    fontSize: 11,
  },
  zoomControls: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 12,
    borderWidth: 1,
    bottom: 16,
    position: "absolute",
    right: 12,
  },
  zoomButton: {
    alignItems: "center",
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  zoomButtonText: {
    color: "#475569",
    fontSize: 18,
    fontWeight: "700",
  },
  statsPill: {
    backgroundColor: "#ffffff",
    borderColor: "#e2e8f0",
    borderRadius: 999,
    borderWidth: 1,
    bottom: 16,
    left: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    position: "absolute",
  },
  statsPillText: {
    color: "#64748b",
    fontSize: 11,
    fontWeight: "600",
  },
});

export let graphStyles = baseGraphStyles;
let graphStylesTheme: MobileResolvedTheme = "light";

export const refreshGraphThemeStyles = (theme: MobileResolvedTheme) => {
  if (graphStylesTheme === theme) return;
  graphStyles = resolveMobileThemeStyles(baseGraphStyles, theme);
  graphStylesTheme = theme;
};