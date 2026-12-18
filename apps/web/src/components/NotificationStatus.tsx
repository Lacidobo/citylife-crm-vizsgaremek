import { isInformationalNotification } from "@crm/domain";
import type { AppNotification } from "../api/types";

export function NotificationStatus({ item }: { item: AppNotification }) {
  return (
    <small className="notification-status">
      {isInformationalNotification(item.kind)
        ? item.readAt
          ? "Megtekintett"
          : "Új"
        : item.resolvedAt
          ? "Elintézett"
          : item.requiresResponse
            ? item.readAt
              ? "Megtekintett · Válaszra vár"
              : "Új · Válaszra vár"
            : item.readAt
              ? "Megtekintett, intézendő"
              : "Új"}
    </small>
  );
}
