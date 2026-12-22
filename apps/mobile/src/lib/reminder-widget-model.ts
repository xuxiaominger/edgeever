import type { MemoDetail } from "@edgeever/shared/mobile-native";
import { buildMobileProductivitySnapshot } from "./productivity-task-bridge";
import { formatReminderBody, planReminderNotifications } from "./reminder-plan";

export const ANDROID_REMINDER_WIDGET_MAX_TASKS = 10;

export type AndroidReminderWidgetTask = {
  id: string;
  title: string;
  noteTitle: string;
  memoId: string;
  /** Reminder time, then due time; null when the task has neither. */
  at: number | null;
};

export type AndroidReminderWidgetReminder = {
  id: string;
  title: string;
  body: string;
  memoId: string;
  fireAt: number;
};

export type AndroidReminderWidgetPayload = {
  updatedAt: number;
  tasks: AndroidReminderWidgetTask[];
  reminders: AndroidReminderWidgetReminder[];
};

const dueDayTime = (dueDay: string | undefined): number | null => {
  if (!dueDay) return null;
  const parsed = new Date(`${dueDay}T09:00:00`).getTime();
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Unfinished checklist tasks (max 10), soonest reminder/due first; tasks
 * without a date come last. Also carries the upcoming reminder plan so the
 * native alarm scheduler has the same second-precision instants.
 */
export const buildAndroidReminderWidgetPayload = (
  memos: readonly MemoDetail[],
  now = Date.now(),
): AndroidReminderWidgetPayload => {
  const snapshot = buildMobileProductivitySnapshot([...memos]).snapshot;
  const tasks: AndroidReminderWidgetTask[] = snapshot.tasks
    .filter((task) => !task.done)
    .map((task) => ({
      id: task.id,
      title: task.title,
      noteTitle: task.noteTitle,
      memoId: task.memoId,
      at: task.remindAt ?? task.dueWithTime ?? dueDayTime(task.dueDay),
    }))
    .sort((left, right) =>
      (left.at ?? Number.MAX_SAFE_INTEGER) - (right.at ?? Number.MAX_SAFE_INTEGER)
      || left.title.localeCompare(right.title));
  const reminders: AndroidReminderWidgetReminder[] = planReminderNotifications([...memos], { now })
    .map((reminder) => ({
      id: reminder.id,
      title: reminder.taskTitle,
      body: formatReminderBody(reminder),
      memoId: reminder.memoId,
      fireAt: reminder.fireAt,
    }));
  return {
    updatedAt: now,
    tasks: tasks.slice(0, ANDROID_REMINDER_WIDGET_MAX_TASKS),
    reminders,
  };
};

/** Best effort: widget/alarm failures must never break note sync. */
export const syncAndroidReminderWidget = (
  memos: readonly MemoDetail[],
  now = Date.now(),
): boolean => {
  if (Platform.OS !== "android") return false;
  try {
    return syncAndroidReminderWidgetNative(JSON.stringify(buildAndroidReminderWidgetPayload(memos, now)));
  } catch {
    return false;
  }
};
