import { X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { DiscardConfirm } from "./Modal";

/**
 * A dokumentum-varázsló kerete (a régi megtekintési nyilatkozat / foglaló okirat ablak felépítése):
 * felirat és cím, számozott lépéssáv, görgethető tartalom és háromoszlopos lábléc.
 * Nem mentett módosításnál az ablak bezárása előtt rákérdez.
 */
export function WizardShell({
  title,
  badge,
  steps,
  step,
  dirty = false,
  closeLabel = "Vissza a CRM-be",
  onClose,
  banner,
  error,
  footer,
  children,
}: {
  title: string;
  /** Rövid jelvény a cím mellett (pl. PISZKOZAT). */
  badge?: string;
  /** A lépések nevei; a sáv számozva jeleníti meg. Üres: nincs sáv. */
  steps: string[];
  /** Az aktuális lépés (1-től); a korábbiak is kiemeltek. */
  step: number;
  dirty?: boolean;
  closeLabel?: string;
  onClose: () => void;
  banner?: ReactNode;
  error?: ReactNode;
  /** Három hely: Vissza (bal), Piszkozat (közép), Tovább (jobb). Üres: nincs lábléc. */
  footer?: { left?: ReactNode; center?: ReactNode; right?: ReactNode } | null;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const requestClose = useCallback(() => {
    if (dirty) setAsking(true);
    else onClose();
  }, [dirty, onClose]);

  return (
    <dialog
      ref={ref}
      className="wizard"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
    >
      <div className="wiz-panel">
        <header className="wiz-header">
          <div>
            <span className="wiz-eyebrow">City Life Ingatlaniroda</span>
            <h2>
              {title}
              {badge ? <em className="wiz-badge">{badge}</em> : null}
            </h2>
          </div>
          <button type="button" className="btn wiz-close" onClick={requestClose}>
            <span>{closeLabel}</span>
            <X size={20} />
          </button>
        </header>

        {steps.length ? (
          <ol className="wiz-progress" aria-label="Lépések">
            {steps.map((label, index) => (
              <li
                key={label}
                className={step >= index + 1 ? "active" : undefined}
                aria-current={step === index + 1 ? "step" : undefined}
              >
                {index + 1}. {label}
              </li>
            ))}
          </ol>
        ) : null}

        <div className="wiz-body">
          {error ? (
            <div className="wiz-error" role="alert">
              {error}
            </div>
          ) : null}
          {banner}
          {children}
        </div>

        {footer ? (
          <footer className="wiz-footer">
            <div>{footer.left}</div>
            <div>{footer.center}</div>
            <div>{footer.right}</div>
          </footer>
        ) : null}
      </div>
      {asking ? (
        <DiscardConfirm
          onStay={() => setAsking(false)}
          onDiscard={() => {
            setAsking(false);
            onClose();
          }}
        />
      ) : null}
    </dialog>
  );
}
