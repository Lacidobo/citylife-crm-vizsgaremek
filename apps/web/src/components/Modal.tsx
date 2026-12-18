import { X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  narrow?: boolean;
  wide?: boolean;
  /** Űrlap-ablak: a régi rendszer 760 pixeles űrlapszélessége. */
  size?: "form";
  /** Nem mentett módosítás van: bezárás előtt rákérdez (a régi UnsavedChangesDialog). */
  dirty?: boolean;
  className?: string;
  heading?: ReactNode;
}

/** A modális ablak védett bezárása: a „Mégse” gombok is ezen át zárnak. */
const ModalCloseContext = createContext<(() => void) | null>(null);

/** Az ablakot a nem mentett módosítások ellenőrzésével záró függvény; Modal-on kívül nincs hatása. */
export const useModalClose = () => useContext(ModalCloseContext);

/** „Mégse” gomb, amely a nem mentett módosításokra rákérdez, mielőtt bezárja az ablakot. */
export function ModalCancel({ children = "Mégse" }: { children?: ReactNode }) {
  const close = useModalClose();
  return (
    <button type="button" className="btn" onClick={() => close?.()}>
      {children}
    </button>
  );
}

/** Kisablak a „Nem mentett módosításaid vannak” kérdéssel; a szülő ablak fölött jelenik meg. */
export function DiscardConfirm({
  onStay,
  onDiscard,
}: {
  onStay: () => void;
  onDiscard: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog dialog-narrow"
      aria-label="Nem mentett módosítások"
      onCancel={(event) => {
        event.preventDefault();
        onStay();
      }}
    >
      <div className="dialog-head">
        <h2>Nem mentett módosításaid vannak. Biztosan bezárod?</h2>
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn" onClick={onStay}>
          Maradok
        </button>
        <button type="button" className="btn btn-dark" onClick={onDiscard}>
          Bezárás mentés nélkül
        </button>
      </div>
    </dialog>
  );
}

/** Natív <dialog>: fókuszcsapda, Esc és háttérkattintás a böngészőtől. */
export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  narrow,
  wide,
  size,
  dirty = false,
  className = "",
  heading,
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const requestClose = useCallback(() => {
    if (dirty) setAsking(true);
    else onClose();
  }, [dirty, onClose]);

  return (
    <dialog
      ref={ref}
      className={`${className} ${
        wide
          ? "dialog dialog-wide"
          : size === "form"
            ? "dialog dialog-form"
            : narrow
              ? "dialog dialog-narrow"
              : "dialog"
      }`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) requestClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") requestClose();
      }}
    >
      {open ? (
        <ModalCloseContext.Provider value={requestClose}>
          <div className="dialog-head">
            {heading ?? <h2>{title}</h2>}
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              onClick={requestClose}
              aria-label="Bezárás"
            >
              <X size={18} />
            </button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer ? <div className="dialog-foot">{footer}</div> : null}
          {asking ? (
            <DiscardConfirm
              onStay={() => setAsking(false)}
              onDiscard={() => {
                setAsking(false);
                onClose();
              }}
            />
          ) : null}
        </ModalCloseContext.Provider>
      ) : null}
    </dialog>
  );
}
