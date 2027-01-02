import { useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Expense, spendingDate, nextSpendingReset } from "./domain";
import { DAILY_REMINDER_HOUR, DailyNotificationHistory, freshNotificationHistory, nextSpendNotification, reminderFor, spendingOnDate } from "./spendingNotifications";
import { prepareSystemNotifications, scheduleMoneyReminders, sendSpendingAlert } from "./notificationsPlatform";

const HISTORY_KEY = "finora.notifications.v1";
const PERMISSION_KEY = "finora.notifications.permission-asked.v1";

export function useDailyNotifications(expenses: Expense[]) {
  const [clock, setClock] = useState(() => new Date());
  const date = spendingDate(clock);
  const spent = spendingOnDate(expenses, date);
  const reminderDue = clock.getHours() >= DAILY_REMINDER_HOUR;
  const [history, setHistory] = useState<DailyNotificationHistory>(() => freshNotificationHistory(date));
  const [systemEnabled, setSystemEnabled] = useState(false);
  const [incoming, setIncoming] = useState<{ id: string; message: string } | null>(null);
  const queue = useRef(Promise.resolve());
  const permission = useRef(Promise.resolve(false));

  useEffect(() => {
    const timer = setTimeout(() => setClock(new Date()), nextSpendingReset(clock).getTime() - Date.now());
    return () => clearTimeout(timer);
  }, [clock]);

  function configure(ask = false) {
    permission.current = permission.current.then(async () => {
      try {
        const alreadyAsked = await AsyncStorage.getItem(PERMISSION_KEY);
        const shouldAsk = ask || !alreadyAsked;
        const granted = await prepareSystemNotifications(shouldAsk);
        if (shouldAsk) await AsyncStorage.setItem(PERMISSION_KEY, "yes");
        setSystemEnabled(granted);
        if (granted) void scheduleMoneyReminders().catch(() => {});
        return granted;
      } catch {
        setSystemEnabled(false);
        return false;
      }
    });
    return permission.current;
  }

  useEffect(() => {
    void configure();
    const timer = setInterval(() => setClock(new Date()), 30_000);
    const listener = AppState.addEventListener("change", status => {
      if (status === "active") {
        setClock(new Date());
        void configure();
      }
    });
    return () => { clearInterval(timer); listener.remove(); };
  }, []);

  useEffect(() => {
    queue.current = queue.current.then(async () => {
      const raw = await AsyncStorage.getItem(HISTORY_KEY);
      const records = (raw ? JSON.parse(raw) : {}) as Record<string, DailyNotificationHistory>;
      const previous = records[date] || freshNotificationHistory(date);
      const alert = nextSpendNotification(spent, previous);
      const showReminder = reminderDue && !previous.reminderShown;
      const next: DailyNotificationHistory = {
        ...previous,
        lastSpend: spent,
        alerts: alert ? [...previous.alerts, alert] : previous.alerts,
        reminderShown: previous.reminderShown || showReminder,
      };
      records[date] = next;
      const retained = Object.fromEntries(Object.keys(records).sort().slice(-60).map(day => [day, records[day]]));
      if (JSON.stringify(next) !== JSON.stringify(previous) || !raw) await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(retained));
      setHistory(next);
      if (alert) {
        setIncoming({ id: `${date}-${alert.id}`, message: `${alert.title} ${alert.body}` });
        if (await permission.current) await sendSpendingAlert("Finora spending reminder", "Open Finora to review your daily spending.");
      } else if (showReminder && Platform.OS === "web") {
        setIncoming({ id: `${date}-reminder`, message: reminderFor(date) });
      }
    }).catch(() => {});
  }, [date, spent, reminderDue]);

  const visibleHistory = history.date === date ? history : freshNotificationHistory(date);
  const messages = visibleHistory.alerts.map(alert => ({ id: alert.id, title: alert.title, body: alert.body }));
  const dailyMessages = visibleHistory.reminderShown
    ? [{ id: "reminder", title: "A little money wisdom", body: reminderFor(date) }, ...messages]
    : messages;
  return { date, spent, dailyMessages, systemEnabled, incoming, enableSystemNotifications: () => configure(true) };
}
