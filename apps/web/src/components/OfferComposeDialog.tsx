import { type AddressMode, MAX_OFFER_MATCHES, offerTemplate } from "@crm/domain";
import { AlertTriangle, Mail } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ApiError, api } from "../api/client";
import { Modal } from "./Modal";

interface OfferData {
  lead: { id: number; name: string; email: string; addressMode: AddressMode };
  viewer: { name: string; phone: string };
  matches: { id: number; title: string; price: string; url: string | null; eligible: boolean }[];
  sender: string | null;
  configured: boolean;
  template: { subject: string };
}

/** Ajánlólevél az ügyfélnek a kijelölt párosított ingatlanokról (a régi /ajanlat-kuldes oldal). */
export function OfferComposeDialog({
  leadId,
  initialMatchIds,
  onClose,
}: {
  leadId: number;
  initialMatchIds: number[];
  onClose: () => void;
}) {
  const [data, setData] = useState<OfferData | null>(null);
  const [selected, setSelected] = useState<number[]>(initialMatchIds);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [status, setStatus] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  const chosen = useMemo(
    () => (data?.matches ?? []).filter((match) => selected.includes(match.id)),
    [data, selected],
  );

  /** A levél szövege a kijelölésből; új szöveghez új küldési azonosító tartozik. */
  const regenerate = (loaded: OfferData, ids: number[]) => {
    const items = loaded.matches.filter((match) => ids.includes(match.id));
    const template = offerTemplate(
      loaded.lead.name,
      items.map((match) => ({ title: match.title, price: match.price, url: match.url ?? "" })),
      { name: loaded.viewer.name, officialPhone: loaded.viewer.phone },
      loaded.lead.addressMode,
    );
    setBody(template.body);
    setEdited(false);
    setRequestId(crypto.randomUUID());
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: a betöltés csak megnyitáskor fut
  useEffect(() => {
    let cancelled = false;
    api<OfferData>(`/api/property-offers?leadId=${leadId}`)
      .then((loaded) => {
        if (cancelled) return;
        const ids = initialMatchIds.filter((id) =>
          loaded.matches.some((match) => match.id === id && match.eligible),
        );
        setData(loaded);
        setSelected(ids);
        setSubject(loaded.template.subject);
        regenerate(loaded, ids);
        setStatus(
          !loaded.sender
            ? "A saját céges feladói címed még nincs beállítva. Kérd az adminisztrátort, hogy adja meg az Adminisztráció → Munkatársak oldalon."
            : !loaded.configured
              ? "Az ajánlat előkészíthető. A küldés a szerveroldali Gmail-hitelesítés bekötése után lesz elérhető."
              : !loaded.lead.email
                ? "Rögzítsd az ügyfél e-mail-címét a kartonon."
                : "Ellenőrizd a címzettet és a levél szövegét, majd kattints a Küldés gombra.",
        );
      })
      .catch((error) => {
        if (!cancelled)
          setStatus(error instanceof Error ? error.message : "Az ajánlat nem tölthető be.");
      });
    return () => {
      cancelled = true;
    };
  }, [leadId]);

  const toggle = (id: number, checked: boolean) => {
    if (!data) return;
    const next = checked ? [...selected, id] : selected.filter((item) => item !== id);
    if (next.length > MAX_OFFER_MATCHES) {
      setStatus("Egy levélbe legfeljebb 20 ingatlan kerülhet.");
      return;
    }
    if (
      edited &&
      !window.confirm("A kijelölés megváltoztatása újragenerálja a levél szövegét. Folytatod?")
    )
      return;
    setSelected(next);
    regenerate(data, next);
  };

  const canSend =
    !busy && !sent && !!data?.configured && !!data.sender && !!data.lead.email && chosen.length > 0;

  const submit = async () => {
    if (!canSend) return;
    setBusy(true);
    setStatus("Levél küldése…");
    try {
      const result = await api<{ sent?: boolean; historyPending?: boolean }>(
        "/api/property-offers",
        {
          body: { leadId, matchIds: chosen.map((match) => match.id), subject, body, requestId },
        },
      );
      if (!result.sent) throw new Error("A küldést nem sikerült igazolni.");
      setSent(true);
      setStatus(
        result.historyPending
          ? "A Gmail elfogadta a levelet. A CRM-előzmény rögzítését ellenőrizni kell. Ne küldd újra."
          : "A Gmail elfogadta a levelet, a küldés bekerült az ügyfél előzményeibe.",
      );
    } catch (error) {
      // Ha a levél biztosan nem ment el, új azonosítóval újra lehet próbálni.
      if (error instanceof ApiError && (error.body as { retrySafe?: boolean } | null)?.retrySafe)
        setRequestId(crypto.randomUUID());
      setStatus(error instanceof Error ? error.message : "A küldés nem sikerült.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      wide
      title="Ajánlat küldése az ügyfélnek"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {sent ? "Bezárás" : "Mégse"}
          </button>
          <button type="button" className="btn btn-primary" disabled={!canSend} onClick={submit}>
            <Mail size={15} /> {sent ? "Elküldve" : busy ? "Küldés…" : "Küldés"}
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="notice" role="status">
          {status.startsWith("A saját") || status.includes("nem ") ? (
            <AlertTriangle size={16} />
          ) : null}{" "}
          {status}
        </p>
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Feladó</span>
            <input className="input" readOnly value={data?.sender ?? ""} />
          </label>
          <label className="field">
            <span className="field-label">Címzett</span>
            <input className="input" readOnly value={data?.lead.email ?? ""} />
          </label>
        </div>

        <fieldset className="stack" disabled={sent}>
          <legend className="field-label">Ingatlanok (legfeljebb {MAX_OFFER_MATCHES})</legend>
          {(data?.matches ?? []).map((match) => (
            <label key={match.id} className="check">
              <input
                type="checkbox"
                checked={selected.includes(match.id)}
                disabled={!match.eligible}
                onChange={(event) => toggle(match.id, event.target.checked)}
              />
              <span>
                <b>{match.title}</b>
                <small className="cell-sub">
                  {[match.price, match.eligible ? "" : "Nincs érvényes ingatlan.com-link"]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {match.url ? (
                  <a href={match.url} target="_blank" rel="noopener noreferrer">
                    {match.url}
                  </a>
                ) : null}
              </span>
            </label>
          ))}
        </fieldset>

        <label className="field full">
          <span className="field-label">Tárgy</span>
          <input
            className="input"
            maxLength={200}
            value={subject}
            disabled={sent}
            onChange={(event) => {
              setSubject(event.target.value);
              setEdited(true);
            }}
          />
        </label>
        <label className="field full">
          <span className="field-label">Levél szövege</span>
          <textarea
            className="textarea"
            rows={14}
            maxLength={12000}
            value={body}
            disabled={sent}
            onChange={(event) => {
              setBody(event.target.value);
              setEdited(true);
            }}
          />
        </label>
        <p className="field-hint">
          Csak https ingatlan.com hirdetés-link küldhető. A levél a saját céges Gmail-fiókodból
          megy, a válasz is oda érkezik. Percenként egy, naponta legfeljebb 20 ajánlólevél küldhető.
        </p>
      </div>
    </Modal>
  );
}
