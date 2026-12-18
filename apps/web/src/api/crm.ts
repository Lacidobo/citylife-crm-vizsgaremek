import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import type { CrmAction, CrmSnapshot, NotificationsResponse } from "./types";

export const crmKey = ["crm"] as const;
export const notificationsKey = ["notifications"] as const;

/** Az ügyfél-pillanatkép; minden művelet a friss pillanatképet adja vissza, ezt közvetlenül a cache-be írjuk. */
export function useCrm() {
  return useQuery({
    queryKey: crmKey,
    queryFn: () => api<CrmSnapshot>("/api/crm"),
    staleTime: 15_000,
  });
}

export function useCrmAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CrmAction) => api<CrmSnapshot>("/api/crm", { body }),
    onSuccess: (snapshot) => {
      client.setQueryData(crmKey, snapshot);
      void client.invalidateQueries({ queryKey: notificationsKey });
    },
  });
}

export function useNotifications(before = 0, pendingOnly = false, category = "") {
  const { data: crm } = useCrm();
  const userId = crm?.viewer.id;
  return useQuery({
    queryKey: [...notificationsKey, userId, before, pendingOnly, category],
    enabled: !!userId,
    queryFn: async ({ signal }) => {
      const data = await api<NotificationsResponse>(
        `/api/notifications?before=${before}&pending=${pendingOnly ? 1 : 0}&category=${encodeURIComponent(category)}`,
        { signal },
      );
      if (data.userId !== userId)
        throw new Error("A felhasználó megváltozott. Töltsd újra az oldalt.");
      return data;
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useNotificationAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { action: string; [key: string]: unknown }) =>
      api<{ success: boolean; sent?: boolean }>("/api/notifications", { body }),
    onSuccess: () => client.invalidateQueries({ queryKey: notificationsKey }),
  });
}

/** Saját profil: hivatalos telefonszám, profilkép feltöltése/törlése. Siker után a pillanatkép frissül. */
export function useProfileAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (
      input: { kind: "phone"; officialPhone: string } | { kind: "avatar"; image: Blob | null },
    ) =>
      input.kind === "phone"
        ? api<{ viewer: unknown }>("/api/profile", { body: { officialPhone: input.officialPhone } })
        : input.image
          ? api<{ viewer: unknown }>("/api/profile/avatar", { method: "PUT", blob: input.image })
          : api<{ viewer: unknown }>("/api/profile/avatar", { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: crmKey }),
  });
}
