import type { Partner, PartnerNote, WorkItem } from "@crm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { useCrm } from "./crm";
export interface PartnerDetail {
  userId: string;
  partner: Partner;
  personal: { notes: string; revision: number };
  notes: PartnerNote[];
  categories: string[];
}
async function ownResponse<T extends { userId: string }>(
  path: string,
  user: string,
  signal: AbortSignal,
): Promise<T> {
  const result = await api<T>(path, { signal });
  if (result.userId !== user) throw new Error("A felhasználó megváltozott. Töltsd újra az oldalt.");
  return result;
}
export function usePartners(q = "", scope = "all", before = 0) {
  const { data } = useCrm();
  const user = data?.viewer.id;
  return useQuery({
    queryKey: ["partners", user, q, scope, before],
    enabled: !!user,
    queryFn: ({ signal }) =>
      ownResponse<{
        userId: string;
        partners: Partner[];
        categories: string[];
        hasMore: boolean;
        nextCursor: number | null;
      }>(
        `/api/partners?${new URLSearchParams({ q, scope, before: String(before) })}`,
        user!,
        signal,
      ),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
}
export function usePartner(id: number) {
  const { data } = useCrm();
  const user = data?.viewer.id;
  return useQuery({
    queryKey: ["partner", user, id],
    enabled: !!user && id > 0,
    queryFn: ({ signal }) => ownResponse<PartnerDetail>(`/api/partners?id=${id}`, user!, signal),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}
export function usePersonalWork(partnerId?: number, from = "", to = "", enabled = true) {
  const { data } = useCrm();
  const user = data?.viewer.id;
  const query = new URLSearchParams({
    ...(partnerId ? { partnerId: String(partnerId) } : {}),
    ...(from ? { from, to } : {}),
  });
  return useQuery({
    queryKey: ["work", user, partnerId, from, to],
    enabled: !!user && enabled,
    queryFn: ({ signal }) =>
      ownResponse<{ userId: string; tasks: WorkItem[]; events: WorkItem[] }>(
        `/api/work?${query}`,
        user!,
        signal,
      ),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    retry: false,
  });
}
export function usePartnerAction(work = false) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ id: number }>(work ? "/api/work" : "/api/partners", { body }),
    onSuccess: () =>
      Promise.all(
        ["partners", "partner", "work", "notifications"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      ),
  });
}
