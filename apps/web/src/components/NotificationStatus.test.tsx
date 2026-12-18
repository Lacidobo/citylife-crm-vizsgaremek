import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AppNotification } from "../api/types";
import { NotificationStatus } from "./NotificationStatus";

describe("informational notification status", () => {
  it.each(["fortune_cookie", "test", "daily"])(
    "%s is viewed information, not unfinished work",
    (kind) => {
      render(
        <NotificationStatus
          item={{ kind, readAt: "2026-11-13", resolvedAt: "" } as AppNotification}
        />,
      );
      expect(screen.getByText("Megtekintett")).toBeInTheDocument();
      expect(screen.queryByText(/intézendő/i)).not.toBeInTheDocument();
    },
  );
});
