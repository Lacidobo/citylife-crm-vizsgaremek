import { displayMoney, sanitizeHuf, sanitizeMillions } from "../lib/money";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** `huf`: egész forint ezres tagolással; `million`: millió forint, tizedesvesszővel. */
  unit?: "huf" | "million";
  className?: string;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
};

/** Ár-mező: csak számot enged, a tárolt érték tiszta (Ft: számjegyek, millió: pont a tizedes). */
export function MoneyInput({ value, onChange, unit = "huf", className = "input", ...rest }: Props) {
  const clean = unit === "huf" ? sanitizeHuf : sanitizeMillions;
  return (
    <input
      {...rest}
      className={className}
      inputMode={unit === "huf" ? "numeric" : "decimal"}
      autoComplete="off"
      value={displayMoney(value, unit)}
      onChange={(event) => onChange(clean(event.target.value))}
    />
  );
}
