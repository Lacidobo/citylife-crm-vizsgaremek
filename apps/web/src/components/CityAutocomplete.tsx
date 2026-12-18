import { type KeyboardEvent, useId, useMemo, useState } from "react";
import { suggestedCustomerCities } from "../lib/cities";

/** Településmező javaslatlistával (a régi customer-city-autocomplete): fel/le nyíl, Enter, Esc. */
export function CityAutocomplete({
  id,
  value,
  onChange,
  placeholder,
  className = "input",
}: {
  /** A címke `htmlFor` értéke. */
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const suggestions = useMemo(() => suggestedCustomerCities(value), [value]);
  const showSuggestions = open && suggestions.length > 0;

  const select = (city: string) => {
    onChange(city);
    setOpen(false);
    setActiveIndex(-1);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!suggestions.length) return;
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => {
        if (event.key === "ArrowDown") return current >= suggestions.length - 1 ? 0 : current + 1;
        return current <= 0 ? suggestions.length - 1 : current - 1;
      });
      return;
    }
    const active = suggestions[activeIndex];
    if (event.key === "Enter" && showSuggestions && active) {
      event.preventDefault();
      select(active);
    }
  };

  return (
    <div className="city-autocomplete">
      <input
        id={id}
        className={className}
        value={value}
        placeholder={placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showSuggestions}
        aria-controls={showSuggestions ? listId : undefined}
        aria-activedescendant={
          showSuggestions && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
        }
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showSuggestions ? (
        <div
          id={listId}
          className="city-suggestions"
          role="listbox"
          aria-label="Településjavaslatok"
        >
          {suggestions.map((city, index) => (
            <button
              id={`${listId}-${index}`}
              key={city}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              className={index === activeIndex ? "city-option active" : "city-option"}
              onPointerDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => select(city)}
            >
              {city}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
