import { expect, test } from "bun:test";
import { buildAndroidReminderWidgetPayload } from "./reminder-widget-model.ts";

const memo = (id, title, markdown) => ({
  id,
  title,
  notebookId: "nb",
  tags: [],
  contentJson: { type: "doc", content: [] },
  contentMarkdown: markdown,
});

test("widget payload keeps only unfinished tasks and sorts by reminder then due time", () => {
  const now = new Date(2026, 11, 23, 9, 0, 0).getTime();
  const payload = buildAndroidReminderWidgetPayload([
    memo("n1", "笔记 A", [
      "- [x] 已完成 [remind:: 2026-12-23 09:30]",
      "- [ ] 最晚 [due:: 2026-12-25]",
      "- [ ] 最早 [due:: 2026-12-23 10:00]",
      "- [ ] 提醒优先 [due:: 2026-12-24] [remind:: 2026-12-23 09:30]",
    ].join("\n")),
    memo("n2", "笔记 B", "- [ ] 无日期"),
  ], now);

  expect(payload.tasks.map((task) => task.title)).toEqual(["提醒优先", "最早", "最晚", "无日期"]);
  expect(payload.tasks[0].at).toBe(new Date(2026, 11, 23, 9, 30, 0).getTime());
  expect(payload.tasks[3].at).toBeNull();
  expect(payload.reminders.map((item) => item.fireAt)).toEqual([new Date(2026, 11, 23, 9, 30, 0).getTime()]);
  expect(payload.reminders[0].memoId).toBe("n1");
});

test("widget payload is capped at 10 tasks", () => {
  const now = new Date(2026, 11, 23, 9, 0, 0).getTime();
  const markdown = Array.from({ length: 14 }, (_, index) => `- [ ] 任务${index}`).join("\n");
  const payload = buildAndroidReminderWidgetPayload([memo("n1", "大量任务", markdown)], now);
  expect(payload.tasks).toHaveLength(10);
});
