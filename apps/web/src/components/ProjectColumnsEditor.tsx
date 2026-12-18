import { DEFAULT_PROJECT_COLUMNS, type ProjectColumn, projectColumns } from "@crm/domain";

export function ProjectColumnsEditor({
  value,
  onChange,
}: {
  value: ProjectColumn[] | null;
  onChange: (columns: ProjectColumn[]) => void;
}) {
  const columns = projectColumns(value);
  return (
    <fieldset className="field full project-columns-editor">
      <legend className="field-label">Projekt oszlopai</legend>
      <p className="field-hint">
        Nevezd át az oszlopokat, és kapcsold ki, amelyekre nincs szükséged. Később a projekt
        beállításaiban is módosíthatod.
      </p>
      {columns.map((column) => {
        const required = column.key === "code" || column.key === "status";
        const original = DEFAULT_PROJECT_COLUMNS.find((item) => item.key === column.key)!;
        return (
          <div className="project-column-setting" key={column.key}>
            <label className="project-column-toggle">
              <input
                type="checkbox"
                checked={column.visible}
                disabled={required}
                aria-label={`${original.label} megjelenítése`}
                onChange={(event) =>
                  onChange(
                    columns.map((item) =>
                      item.key === column.key ? { ...item, visible: event.target.checked } : item,
                    ),
                  )
                }
              />
              <span>
                {original.label}
                {required ? " *" : ""}
              </span>
            </label>
            <input
              className="input"
              aria-label={`${original.label} oszlop neve`}
              value={column.label}
              required
              maxLength={60}
              onChange={(event) =>
                onChange(
                  columns.map((item) =>
                    item.key === column.key ? { ...item, label: event.target.value } : item,
                  ),
                )
              }
            />
          </div>
        );
      })}
      <span className="field-hint">
        * Az azonosító és az állapot mindig látható. Az elrejtett mezők adatai megmaradnak. Az ár és
        a területmezők továbbra is számokat tárolnak.
      </span>
    </fieldset>
  );
}
