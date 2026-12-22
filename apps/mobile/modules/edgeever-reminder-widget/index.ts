import { Platform } from "react-native";
import { requireNativeModule } from "expo";

type PermissionState = { fullScreenAllowed: boolean; exactAlarmAllowed: boolean };

type EdgeEverReminderWidgetNativeModule = {
  sync: (payloadJson: string) => boolean;
  getPermissionState: () => PermissionState;
  openFullScreenIntentSettings: () => boolean;
  openExactAlarmSettings: () => boolean;
};

let cached: EdgeEverReminderWidgetNativeModule | null | undefined;

const getNative = (): EdgeEverReminderWidgetNativeModule | null => {
  if (Platform.OS !== "android") return null;
  if (cached === undefined) {
    try {
      cached = requireNativeModule<EdgeEverReminderWidgetNativeModule>("EdgeEverReminderWidget");
    } catch {
      cached = null;
    }
  }
  return cached;
};

/** Persist the widget task list and schedule full-screen reminder alarms. */
export const syncAndroidReminderWidgetNative = (payloadJson: string): boolean => {
  const native = getNative();
  if (!native) return false;
  try {
    return Boolean(native.sync(payloadJson));
  } catch {
    return false;
  }
};

export const getReminderWidgetPermissionState = (): PermissionState => {
  const native = getNative();
  if (!native) return { fullScreenAllowed: false, exactAlarmAllowed: false };
  try {
    return native.getPermissionState();
  } catch {
    return { fullScreenAllowed: false, exactAlarmAllowed: false };
  }
};

export const openReminderFullScreenSettings = (): boolean => {
  try {
    return Boolean(getNative()?.openFullScreenIntentSettings());
  } catch {
    return false;
  }
};

export const openReminderExactAlarmSettings = (): boolean => {
  try {
    return Boolean(getNative()?.openExactAlarmSettings());
  } catch {
    return false;
  }
};
