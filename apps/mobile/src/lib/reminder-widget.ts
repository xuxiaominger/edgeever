import { Platform } from "react-native";
import type { MemoDetail } from "@edgeever/shared/mobile-native";
import { syncAndroidReminderWidgetNative } from "../../modules/edgeever-reminder-widget";
import { buildAndroidReminderWidgetPayload } from "./reminder-widget-model";

export { buildAndroidReminderWidgetPayload } from "./reminder-widget-model";
export type {
  AndroidReminderWidgetPayload,
  AndroidReminderWidgetReminder,
  AndroidReminderWidgetTask,
} from "./reminder-widget-model";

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
