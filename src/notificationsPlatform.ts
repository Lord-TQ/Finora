// An offline web app can display reminders while open. Scheduled system notifications
// require native app support or a web push service.
export async function prepareSystemNotifications(_ask: boolean): Promise<boolean> { return false; }
export async function scheduleMoneyReminders(): Promise<void> {}
export async function sendSpendingAlert(_title: string, _body: string): Promise<void> {}
