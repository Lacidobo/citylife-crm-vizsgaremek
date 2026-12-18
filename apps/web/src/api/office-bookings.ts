import type { OfficeBooking } from "@crm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

export interface OfficeResponse {
  bookings: OfficeBooking[];
  team: { id: string; name: string }[];
}
export function useOfficeBookings(from: string, to: string, scope: "all" | "mine" = "all") {
  return useQuery({
    queryKey: ["office-bookings", from, to, scope],
    queryFn: () =>
      api<OfficeResponse>(`/api/office-bookings?${new URLSearchParams({ from, to, scope })}`),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}
export function useOfficeBooking(id: string | null) {
  return useQuery({
    queryKey: ["office-booking", id],
    enabled: !!id,
    queryFn: () =>
      api<{ booking: OfficeBooking }>(`/api/office-bookings/${encodeURIComponent(id ?? "")}`),
    refetchInterval: 15_000,
  });
}
export function useOfficeAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ booking: OfficeBooking }>("/api/office-bookings", { body }),
    onSuccess: async ({ booking }) => {
      client.setQueryData(["office-booking", booking.id], { booking });
      await Promise.all([
        client.invalidateQueries({ queryKey: ["office-bookings"] }),
        client.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
    onError: () => client.invalidateQueries({ queryKey: ["office-bookings"] }),
  });
}
