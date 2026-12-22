import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("note graph workspace integration", () => {
  test("registers the /graph route in the app shell and workspace router", () => {
    expect(read("../app/App.tsx")).toContain('<Route path="/graph" element={<AuthenticatedWorkspace />} />');
    const route = read("../hooks/useWorkspaceRoute.ts");
    expect(route).toContain('export const WORKSPACE_GRAPH_PATH = "/graph";');
    expect(route).toContain("navigateGraph");
  });

  test("renders GraphPane for the graph right view and opens notes through link navigation", () => {
    const app = read("./WorkspaceApp.tsx");
    expect(app).toContain('const GraphPane = lazy(() => import("./GraphPane")');
    expect(app).toContain('rightView === "graph" ? (');
    expect(app).toContain("onOpenMemo={(memoId) => {");
    expect(app).toContain("void handleOpenLinkedMemo(memoId);");
    expect(app).toContain("onOpenGraph={handleOpenGraph}");
    expect(app).toContain('if (rightView === "graph") {');
  });

  test("sidebar and mobile list sheet expose the graph entry", () => {
    const notebookPane = read("./NotebookPane.tsx");
    expect(notebookPane).toContain('label={t("noteGraph.navTitle")} onClick={onOpenGraph}');
    const sheets = read("./MemoListMobileSheets.tsx");
    expect(sheets).toContain('label={t("noteGraph.navTitle")} onClick={onOpenGraph}');
  });

  test("GraphPane builds from the local mirror repository, never per-note remote fetches", () => {
    const pane = read("./GraphPane.tsx");
    expect(pane).toContain("repository.listGraphMemos");
    expect(pane).toContain("buildNoteGraph");
    expect(pane).not.toContain("repository.getMemo(");
    const repository = read("../lib/repository.ts");
    expect(repository).toContain("async listGraphMemos()");
    expect(repository).toContain("listLocalGraphMemos(scope)");
  });

  test("internal note links render violet and bold in the editor and read-only markdown", () => {
    const tokens = read("../styles/globals/theme-tokens.css");
    expect(tokens).toContain("--note-link-text: #6d28d9;");
    expect(tokens).toContain("--note-link-text: #c4b5fd;");
    const prose = read("../styles/globals/editor-prose.css");
    expect(prose).toContain("color: var(--note-link-text);");
    expect(prose).toContain("font-weight: 700;");
    const markdown = read("../styles/globals/markdown-tables-dark.css");
    expect(markdown).toContain(".markdown-content a.edgeever-note-link");
    expect(markdown).toContain("color: var(--note-link-text);");
  });
});