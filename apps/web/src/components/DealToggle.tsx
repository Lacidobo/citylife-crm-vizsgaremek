// Feliratozott kétállású kapcsoló az ügylethez és az ügyfél megszólításához.

export function DealToggle<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="deal-toggle" disabled={disabled}>
      <legend className="field-label">{label}</legend>
      <div className="chip-row">
        {options.map(([key, text]) => (
          <button
            key={key}
            type="button"
            className="btn btn-sm"
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export const BUYER_DEAL_OPTIONS = [
  ["buy", "Venni szeretne"],
  ["rent", "Bérelni szeretne"],
] as const;

export const SELLER_DEAL_OPTIONS = [
  ["sale", "Eladni szeretné"],
  ["rent", "Bérbe adni szeretné"],
] as const;
