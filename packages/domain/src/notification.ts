/** Informational messages stay searchable but never become unfinished work. */
export const informationalNotificationKinds = ["fortune_cookie", "test", "daily"] as const;
export const isInformationalNotification = (kind: string) =>
  informationalNotificationKinds.some((value) => value === kind);

export const notificationCategories = [
  "invitations",
  "tasks",
  "overdue",
  "viewings",
  "office",
  "other",
] as const;
export type NotificationCategory = (typeof notificationCategories)[number];
export const isNotificationCategory = (value: string): value is NotificationCategory =>
  notificationCategories.some((category) => category === value);
export interface NotificationSummary {
  category: NotificationCategory;
  count: number;
}
