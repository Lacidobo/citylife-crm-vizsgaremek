import {
  calendarQuickTimes,
  customerCalendarDefault,
  shiftCalendarQuarter,
  type TemplateSelection,
  toggleCalendarTemplate,
  trackCalendarSelections,
} from "@crm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCrm } from "../api/crm";
import { customerCalendarLink, saveCustomerCalendar, useCalendarSettings } from "../api/modules";
import { AddToCalendar } from "./AddToCalendar";
import { CalendarStartPicker } from "./CalendarStartPicker";
import { Modal, ModalCancel } from "./Modal";
import { useToast } from "./Toast";

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
const REMINDERS: [number, string][] = [
  [0, "Induláskor"],
  [15, "15 perccel előtte"],
  [30, "30 perccel előtte"],
  [60, "1 órával előtte"],
  [120, "2 órával előtte"],
  [1440, "1 nappal előtte"],
];
const NO_REMINDER = -1;

/**
 * Gyors naptárbejegyzés az irányítópultról (a régi rendszer ablaka): szöveg, sablonok, kezdés,
 * időtartam és két jelzés; a Naptár oldal sablonjaiból és a mentett beállításokból tölt, és az
 * eseményt a CRM naptárába menti, majd Google vagy eszköznaptárban is megnyithatja.
 */
export function QuickCalendarDialog({
  onClose,
  leadId = "",
  initialText = "",
  initialStart,
}: {
  onClose: () => void;
  /** Ügyfélkartonról nyitva az ügyfél előre kijelölve, és a leírásba kerül. */
  leadId?: string;
  /** Az esemény kezdő szövege (kartonról az ügyfél neve, mint a régi naptárablakban). */
  initialText?: string;
  /** A Naptár rácsáról nyitva a kattintott időpont (helyi `YYYY-MM-DDTHH:MM`). */
  initialStart?: string;
}) {
  const { data } = useCrm();
  const settings = useCalendarSettings();
  const client = useQueryClient();
  const toast = useToast();
  const eventId = useRef(crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [text, setText] = useState(initialText);
  const [selections, setSelections] = useState<TemplateSelection[]>([]);
  const [localStart, setLocalStart] = useState(initialStart ?? customerCalendarDefault());
  const [duration, setDuration] = useState(30);
  const [first, setFirst] = useState(60);
  const [second, setSecond] = useState(30);
  const [lead, setLead] = useState(leadId);
  const applied = useRef(false);
  const quick = calendarQuickTimes();

  // A mentett beállítások (utoljára használt időtartam és jelzések) az első betöltéskor érvényesülnek.
  useEffect(() => {
    const preferences = settings.data?.preferences;
    if (!preferences || applied.current) return;
    applied.current = true;
    setDuration(preferences.durationMinutes);
    setFirst(preferences.reminders[0] ?? NO_REMINDER);
    setSecond(preferences.reminders[1] ?? NO_REMINDER);
  }, [settings.data]);

  const changeText = (next: string) => {
    setSelections((prev) => trackCalendarSelections(text, next, prev));
    setText(next);
  };

  const toggleTemplate = (template: {
    id: string;
    suffix: string;
    durationMinutes: number;
    reminders: number[];
  }) => {
    const result = toggleCalendarTemplate(text, selections, template);
    setText(result.text);
    setSelections(result.selections);
    if (result.added && selections.length === 0) {
      // Az első kijelölt sablon időtartamot és jelzéseket is hoz.
      setDuration(template.durationMinutes);
      setFirst(template.reminders[0] ?? NO_REMINDER);
      setSecond(template.reminders[1] ?? NO_REMINDER);
    }
  };

  const fields = () => {
    if (!text.trim()) throw new Error("Adj meg egy eseményszöveget.");
    const reminders = [first, second]
      .filter((value) => value !== NO_REMINDER)
      .filter((value, index, all) => all.indexOf(value) === index)
      .sort((a, b) => b - a);
    return {
      title: text.trim(),
      eventId: eventId.current,
      localStart,
      leadId: lead,
      durationMinutes: String(duration),
      reminders: JSON.stringify(reminders),
      templateIds: JSON.stringify(selections.map((item) => item.id)),
    };
  };
  const rememberSaved = async () => {
    setSaved(true);
    await client.invalidateQueries({ queryKey: ["work"] });
  };
  const resolve = async (target: "google" | "apple") => {
    setSaving(true);
    try {
      const url = await customerCalendarLink(fields(), target);
      await rememberSaved();
      return url;
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    setSaving(true);
    try {
      await saveCustomerCalendar(fields());
      await rememberSaved();
      toast("Az esemény a CRM naptárába mentve.");
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Az esemény nem menthető.", "error");
    } finally {
      setSaving(false);
    }
  };

  const templates = settings.data?.templates ?? [];
  const reminderOptions = (
    <>
      <option value={NO_REMINDER}>Nincs</option>
      {REMINDERS.map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );

  return (
    <Modal
      open
      size="form"
      title={leadId ? "Új naptári esemény az ügyfélhez" : "Gyors naptárbejegyzés"}
      dirty={!saved && text.trim() !== initialText.trim()}
      onClose={onClose}
      footer={
        <>
          <ModalCancel>Bezárás</ModalCancel>
          <button
            type="button"
            className="btn btn-primary"
            onClick={save}
            disabled={saving || saved}
          >
            {saved ? "Mentve a CRM-be" : saving ? "Mentés…" : "Mentés a CRM naptárába"}
          </button>
          <AddToCalendar deviceCalendar disabled={saving} resolve={resolve} onOpened={onClose} />
        </>
      }
    >
      {saved ? (
        <p role="status">
          Az esemény a CRM naptárába mentve. A külső naptárban külön hagyd jóvá a hozzáadást.
        </p>
      ) : (
        <p className="field-hint">
          Az esemény a Google vagy az eszköz naptárának megnyitása előtt a CRM naptárába is bekerül.
        </p>
      )}
      <fieldset
        className="lead-form"
        disabled={saving || saved}
        style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
      >
        <label className="field">
          <span className="field-label">Esemény szövege</span>
          <textarea
            className="textarea"
            // biome-ignore lint/a11y/noAutofocus: a gyors bejegyzés ablak első mezője
            autoFocus
            value={text}
            onChange={(event) => changeText(event.target.value)}
            placeholder="Név, téma vagy esemény szövege"
          />
        </label>

        <div className="chip-row">
          {templates.map((template) => (
            <button
              key={template.id}
              type="button"
              className="btn btn-sm"
              aria-pressed={selections.some((item) => item.id === template.id)}
              onClick={() => toggleTemplate(template)}
            >
              {template.name}
            </button>
          ))}
        </div>
        <p className="field-hint">
          Több sablon is kijelölhető. Újabb kattintással kivehetők; a további sablonok csak a
          szöveget egészítik ki.
        </p>
        <div className="chip-row">
          <Link className="btn btn-sm" to="/naptar?tab=templates" onClick={onClose}>
            + Saját sablon
          </Link>
          <Link className="btn btn-sm" to="/naptar?tab=templates" onClick={onClose}>
            Sablonok szerkesztése
          </Link>
        </div>

        <CalendarStartPicker value={localStart} onChange={setLocalStart} />
        <div className="chip-row">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setLocalStart(shiftCalendarQuarter(localStart, -1))}
          >
            −15 perc
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setLocalStart(shiftCalendarQuarter(localStart, 1))}
          >
            +15 perc
          </button>
          {quick.map((item) => (
            <button
              key={item.label}
              type="button"
              className="btn btn-sm"
              disabled={item.disabled}
              onClick={() => setLocalStart(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <label className="field">
          <span className="field-label">Időtartam (perc)</span>
          <select
            className="select"
            value={duration}
            onChange={(event) => setDuration(Number(event.target.value))}
          >
            {[...new Set([...DURATIONS, duration])]
              .sort((a, b) => a - b)
              .map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
          </select>
        </label>

        <div className="form-grid">
          <label className="field">
            <span className="field-label">Első jelzés (perccel előtte)</span>
            <select
              className="select"
              value={first}
              onChange={(event) => setFirst(Number(event.target.value))}
            >
              {reminderOptions}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Második jelzés (perccel előtte)</span>
            <select
              className="select"
              value={second}
              onChange={(event) => setSecond(Number(event.target.value))}
            >
              {reminderOptions}
            </select>
          </label>
        </div>

        <label className="field">
          <span className="field-label">Ügyfél (nem kötelező)</span>
          <select className="select" value={lead} onChange={(event) => setLead(event.target.value)}>
            <option value="">Általános irodai esemény</option>
            {(data?.leads ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <span className="field-hint">
            Az ügyfél neve és telefonszáma az esemény leírásába kerül. Google Naptárban a jelzéseket
            a Google alapbeállítása adja.
          </span>
        </label>
      </fieldset>
    </Modal>
  );
}
