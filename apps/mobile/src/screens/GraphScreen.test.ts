import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("workspace registers the graph view with a bottom tab and hardware back handling", () => {
  const screen = read("./WorkspaceScreen.tsx");
  expect(screen).toContain('type MobileView = "notes" | "productivity" | "graph" | "settings"');
  expect(screen).toContain('import { GraphScreen } from "./GraphScreen";');
  expect(screen).toContain('{activeView === "graph" ? (');
  expect(screen).toContain("onOpenMemo={(memoId) => setSelectedMemoId(memoId)}");
  expect(screen).toContain('label="图谱"');
  // The existing activeView !== "notes" back handler returns from graph too.
  expect(screen).toContain('if (activeView !== "notes") {');
});

test("graph screen builds from one mirror snapshot and shares the pure layout engine", () => {
  const screen = read("./GraphScreen.tsx");
  expect(screen).toContain("listLocalGraphMemos(dataScope)");
  expect(screen).toContain('from "@edgeever/shared/mobile-native"');
  expect(screen).toContain('from "@edgeever/shared/note-graph-layout"');
  expect(screen).toContain("settleNoteGraphLayout");
  expect(screen).not.toContain("client.getMemo(");
});

test("note list actions sheet exposes the graph entry", () => {
  const sheets = read("./WorkspaceActionSheets.tsx");
  expect(sheets).toContain('label="关系图谱"');
  expect(sheets).toContain("onOpenGraph");
});

test("internal note links are violet, bold and tappable in the DOM editor", () => {
  const editor = read("../components/LocalTiptapEditor.tsx");
  expect(editor).toContain(".edgeever-editor-content a.edgeever-note-link");
  expect(editor).toContain('"#6d28d9"');
  expect(editor).toContain('"#c4b5fd"');
  expect(editor).toContain("font-weight: 700;");
  // Viewer click interception opens the referenced note.
  expect(editor).toContain("a.edgeever-note-link, a[href*=\"#memo=\"]");
});