import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type Tone = "ok" | "error";
interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
}

const ToastContext = createContext<(message: string, tone?: Tone) => void>(() => {});

/** Egyszerű visszajelzés a műveletekhez; a hibaüzenet a szerverről jön. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const viewport = useRef<HTMLDivElement>(null);
  const supportsPopover =
    typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";
  useEffect(() => {
    const element = viewport.current;
    if (!supportsPopover || !element) return;
    // Új üzenetkor a natív dialog fölé emeljük a böngésző legfelső rétegében.
    element.hidePopover();
    if (items.length) element.showPopover();
  }, [items, supportsPopover]);

  const push = useCallback((message: string, tone: Tone = "ok") => {
    nextId.current += 1;
    const id = nextId.current;
    setItems((current) => [...current, { id, message, tone }]);
    window.setTimeout(() => setItems((current) => current.filter((item) => item.id !== id)), 5000);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        ref={viewport}
        className="toasts"
        popover={supportsPopover ? "manual" : undefined}
        aria-live="polite"
        aria-atomic="false"
      >
        {items.map((item) => (
          <div key={item.id} className={item.tone === "error" ? "toast toast-error" : "toast"}>
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
