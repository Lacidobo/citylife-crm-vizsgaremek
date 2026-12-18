import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { App } from "./App";
import { ApiError } from "./api/client";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/ui.css";
import "./styles/features.css";
import "./styles/pages.css";
import "./styles/wizard.css";
import "./styles/admin.css";
import "./styles/calendar.css";
import "./styles/office-bookings.css";
import "./styles/responsive.css";
import "./styles/notifications.css";
import "./styles/partners.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Csak átmeneti szerverhibánál próbáljuk újra; 401/403 esetén azonnal a belépőképernyő jön.
      retry: (count, error) => error instanceof ApiError && error.status >= 500 && count < 2,
      refetchOnWindowFocus: false,
    },
  },
});

// Adat-router: a nem mentett űrlapok elhagyását (useBlocker) csak ez tudja megfogni.
const router = createBrowserRouter([{ path: "*", element: <App /> }]);

const root = document.getElementById("root");
if (!root) throw new Error("Hiányzik a #root elem.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
