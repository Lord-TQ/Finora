import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { localDate } from "./domain";
import { DAILY_REMINDER_HOUR, reminderFor } from "./spendingNotifications";

const CHANNEL = "finora-money";
const PREFIX = "finora-money-reminder-";
let scheduling: Promise<void> | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export async function prepareSystemNotifications(
  ask: boolean,
): Promise<boolean> {
  if (Platform.OS === "android")
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Finora money reminders",
      importance: Notifications.AndroidImportance.HIGH,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain)
    permission = await Notifications.requestPermissionsAsync();
  return (
    permission.granted ||
    permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export function scheduleMoneyReminders(): Promise<void> {
  if (scheduling) return scheduling;
  scheduling = fillReminderSchedule().finally(() => {
    scheduling = null;
  });
  return scheduling;
}

async function fillReminderSchedule() {
  const existing = new Set(
    (await Notifications.getAllScheduledNotificationsAsync()).map(
      (notification) => notification.identifier,
    ),
  );
  const now = new Date();
  for (let offset = 0; offset < 30; offset++) {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    date.setHours(DAILY_REMINDER_HOUR, 0, 0, 0);
    const day = localDate(date);
    const identifier = PREFIX + day;
    if (date.getTime() <= now.getTime() || existing.has(identifier)) continue;
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: {
        title: "A little money wisdom",
        body: reminderFor(day),
        sound: true,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date,
        channelId: CHANNEL,
      },
    });
  }
}

let delivery = Promise.resolve();
export function sendSpendingAlert(title: string, body: string) {
  delivery = delivery
    .catch(() => {})
    .then(async () => {
      const day = localDate(new Date()),
        key = "finora.alert-limit.v1";
      const last = JSON.parse((await AsyncStorage.getItem(key)) ?? "null");
      const count = last?.day === day ? last.count : 0;
      if (count >= 2 || (title === "Finora" && count >= 1)) return;
      await AsyncStorage.setItem(
        key,
        JSON.stringify({ day, count: count + 1 }),
      );
      await Notifications.scheduleNotificationAsync({
        content: { title, body, sound: true },
        trigger: Platform.OS === "android" ? { channelId: CHANNEL } : null,
      });
    });
  return delivery;
}
