import { CalendarPlus } from "lucide-react";
import { useState } from "react";
import {
  CALENDAR_LABEL,
  type CalendarTarget,
  openInCalendar,
  type PreparedCalendar,
  preferredCalendar,
} from "../lib/calendar-target";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

/**
 * „Hozzáadás a naptárhoz” gombpár: az eszköz alapértelmezett naptára (elöl), mellette a másik.
 * A `resolve` adja a választott naptár hivatkozását (akár szerverkéréssel).
 */
export function AddToCalendar({
  resolve,
  disabled = false,
  small = false,
  primary = false,
  deviceCalendar = false,
  onOpened,
}: {
  resolve: (target: CalendarTarget) => string | Promise<string>;
  disabled?: boolean;
  small?: boolean;
  /** Az elsődleges gomb kiemelt (ablak fő művelete). */
  primary?: boolean;
  /** A helyi naptárnak adja át az eseményt, kényszerített fájlletöltés nélkül. */
  deviceCalendar?: boolean;
  onOpened?: () => void;
}) {
  const toast = useToast();
  const [preferred, setPreferred] = useState<CalendarTarget>(() =>
    deviceCalendar ? "apple" : preferredCalendar(),
  );
  const [pending, setPending] = useState(false);
  const [prepared, setPrepared] = useState<PreparedCalendar | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const other: CalendarTarget = preferred === "google" ? "apple" : "google";
  const size = small ? " btn-sm" : "";

  const open = async (target: CalendarTarget) => {
    setPending(true);
    setDownloaded(false);
    try {
      const next = await openInCalendar(target, () => resolve(target), {
        openOnDevice: deviceCalendar,
      });
      setPreferred(target);
      if (next) setPrepared(next);
      else {
        setDownloaded(target === "apple" && !deviceCalendar);
        onOpened?.();
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Az esemény nem nyitható meg.", "error");
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <span className="add-to-calendar">
        <button
          type="button"
          className={`btn${size}${primary ? " btn-primary" : ""}`}
          disabled={disabled || pending}
          onClick={() => open(preferred)}
        >
          <CalendarPlus size={small ? 14 : 16} />{" "}
          {pending
            ? "Megnyitás…"
            : deviceCalendar && preferred === "apple"
              ? "Naptár megnyitása"
              : `${CALENDAR_LABEL[preferred]}ba`}
        </button>
        <button
          type="button"
          className={`btn btn-ghost${size}`}
          disabled={disabled || pending}
          onClick={() => open(other)}
          title={`Megnyitás: ${deviceCalendar && other === "apple" ? "Eszköz naptára" : CALENDAR_LABEL[other]}`}
        >
          {deviceCalendar && other === "apple" ? "Eszköz naptára" : CALENDAR_LABEL[other]}
        </button>
      </span>
      {downloaded ? (
        <p className="field-hint" role="status">
          Az eseményfájl letöltése elindult. A letöltött .ics fájlt az Apple Naptárban nyithatod
          meg.
        </p>
      ) : null}
      {prepared ? (
        <Modal
          open
          narrow
          title={
            deviceCalendar && prepared.target === "apple"
              ? "Naptár megnyitása"
              : `${CALENDAR_LABEL[prepared.target]} megnyitása`
          }
          onClose={() => setPrepared(null)}
        >
          <div className="stack">
            <p>
              Az esemény adatai előkészítve. A megnyíló naptárban ellenőrizd és mentsd el az
              időpontot.
            </p>
            <a
              className="btn btn-primary"
              href={prepared.url}
              target={deviceCalendar && prepared.target === "apple" ? "_self" : "_blank"}
              rel="noopener noreferrer"
              onClick={() => {
                setPrepared(null);
                onOpened?.();
              }}
            >
              Naptár megnyitása
            </a>
            <p className="field-hint">A CRM ezen a lapon megmarad.</p>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
