import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { crmKey, useCrm } from "../api/crm";
import type { Lead } from "../api/types";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

interface SharingResponse {
  workspaces: { id: number; ownerId: string; ownerName: string; status: string }[];
}

export function CustomerSharingDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { data: crm } = useCrm();
  const client = useQueryClient();
  const toast = useToast();
  const [ownerId, setOwnerId] = useState("");
  const key = ["customer-sharing", lead.id];
  const query = useQuery({
    queryKey: key,
    queryFn: () => api<SharingResponse>(`/api/customer-sharing/${lead.id}`),
  });
  const save = useMutation({
    mutationFn: () => api(`/api/customer-sharing/${lead.id}`, { body: { ownerId } }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: crmKey }),
        client.invalidateQueries({ queryKey: key }),
      ]);
      setOwnerId("");
      toast("A kolléga külön, üres ügyfél-munkateret kapott.");
    },
  });
  const members = query.data?.workspaces ?? [];
  const available = (crm?.team ?? []).filter((p) => !members.some((w) => w.ownerId === p.id));
  return (
    <Modal open title="Ügyfél megosztása" onClose={onClose}>
      <div className="stack">
        <p>
          A kolléga csak a nevet, telefonszámot, címet és e-mailt kapja meg. Saját igényei,
          előzményei, dokumentumai és eseményei üresen indulnak. Az eredeti munkatér megmarad.
        </p>
        {query.isLoading ? <p>Betöltés…</p> : null}
        {query.error ? <p role="alert">{query.error.message}</p> : null}
        <ul className="list">
          {members.map((w) => (
            <li className="list-row" key={w.id}>
              <Link to={`/ugyfelek/${w.id}`} onClick={onClose}>
                {w.ownerName} munkatere
              </Link>
            </li>
          ))}
        </ul>
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            if (ownerId) save.mutate();
          }}
        >
          <label className="field">
            <span className="field-label">Új kolléga</span>
            <select
              className="select"
              required
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
            >
              <option value="">Válassz kollégát…</option>
              {available.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {save.error ? <p role="alert">{save.error.message}</p> : null}
          <button
            className="btn btn-primary"
            type="submit"
            disabled={!ownerId || save.isPending || !query.data}
          >
            {save.isPending ? "Megosztás…" : "Üres munkatér létrehozása"}
          </button>
        </form>
      </div>
    </Modal>
  );
}
