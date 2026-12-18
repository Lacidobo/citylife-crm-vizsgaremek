// Az ügyfél Fresh Meat szerepkörei a kartonon (eladó / vevő), a kapcsolt ingatlanokkal. A régi felülethez
// hasonlóan csak akkor jelenik meg, ha a Fresh Meat elérhető az adott felhasználónak.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

interface FreshCustomerCard {
  roles: { seller: boolean; buyer: boolean; buyingReady: boolean };
  properties: { id: number; title: string }[];
}

export function FreshRoles({ leadId }: { leadId: number }) {
  const key = ["fresh-customer", leadId];
  const client = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const card = useQuery({
    queryKey: key,
    queryFn: () => api<FreshCustomerCard>(`/api/fresh-meat?customer=${leadId}`),
    retry: false,
  });
  const addBuyer = useMutation({
    mutationFn: () =>
      api<FreshCustomerCard>("/api/fresh-meat", {
        body: { action: "add_buyer", leadId, confirm: true },
      }),
    onSuccess: (data) => {
      client.setQueryData(key, data);
      setConfirming(false);
      toast("A vevői szerepkör hozzáadva. Töltsd ki a vásárlási igényt.");
    },
    onError: (cause) =>
      toast(cause instanceof Error ? cause.message : "A szerepkör mentése nem sikerült.", "error"),
  });

  if (!card.data?.roles) return null;
  const { roles, properties } = card.data;
  // Egy egyszerű, kész igényű vevőnél nincs mit mutatni: a panel csak eladónál vagy teendőnél jelenik meg.
  if (!roles.seller && roles.buyingReady) return null;
  const label = roles.seller ? (roles.buyer ? "ELADÓ + VEVŐ" : "ELADÓ") : "VEVŐ";

  return (
    <section className="card card-pad stack" aria-labelledby="fresh-szerepkor">
      <div className="section-head">
        <h2 id="fresh-szerepkor">Fresh Meat</h2>
        <span className="chip chip-gold">{label}</span>
      </div>
      {roles.seller && properties.length ? (
        <div className="stack">
          <span className="muted">Kapcsolt Fresh Meat ingatlanok</span>
          {properties.map((property) => (
            <Link
              key={property.id}
              className="btn btn-sm"
              to={`/fresh-meat?property=${property.id}`}
            >
              <Sparkles size={14} /> {property.title}
            </Link>
          ))}
        </div>
      ) : null}
      {roles.seller && !roles.buyer ? (
        <button type="button" className="btn btn-sm" onClick={() => setConfirming(true)}>
          <UserPlus size={14} /> Vevői szerepkör hozzáadása
        </button>
      ) : null}
      {roles.buyer && !roles.buyingReady ? (
        <p className="field-hint">
          A vevői ajánlásokhoz töltsd ki és mentsd a vásárlási igényeket.
        </p>
      ) : null}
      <Modal
        open={confirming}
        narrow
        title="Vevői szerepkör hozzáadása"
        onClose={() => setConfirming(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
              Mégsem
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={addBuyer.isPending}
              onClick={() => addBuyer.mutate()}
            >
              Igen, vevő is
            </button>
          </>
        }
      >
        <p>Ez az ügyfél jelenleg eladóként szerepel a CRM-ben.</p>
        <p>Biztosan vevői szerepkört is szeretnél hozzáadni?</p>
        <p className="muted">Az eladói szerepköre és a meglévő ingatlanjai megmaradnak.</p>
      </Modal>
    </section>
  );
}
