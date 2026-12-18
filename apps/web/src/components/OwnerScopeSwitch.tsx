import type { TeamMember } from "../api/types";
import { type OwnerScope, useOwnerScope } from "../lib/owner-scope";

/**
 * Nézetváltó a mindent látó felhasználóknak: Saját nézet (alapértelmezés) / Teljes iroda / egy kolléga.
 * Aki csak a sajátját láthatja, annak nem jelenik meg.
 */
export function OwnerScopeSwitch({
  viewer,
  team,
  colleagues = true,
}: {
  viewer: { id: string; canViewAll: boolean };
  team: TeamMember[];
  /** A „Egy kolléga nézete” választó; az irányítópulton nincs rá szükség. */
  colleagues?: boolean;
}) {
  const { scope, setScope } = useOwnerScope(viewer.id);
  if (!viewer.canViewAll) return null;
  const colleague = scope !== "self" && scope !== "all" ? scope : "";
  const pick = (next: OwnerScope) => setScope(next);
  return (
    <div className="row-wrap owner-scope">
      <fieldset className="segmented">
        <legend className="sr-only">Nézet</legend>
        <button type="button" aria-pressed={scope === "self"} onClick={() => pick("self")}>
          Saját nézet
        </button>
        <button type="button" aria-pressed={scope === "all"} onClick={() => pick("all")}>
          Teljes iroda
        </button>
      </fieldset>
      {colleagues && (
        <select
          className={colleague ? "select select-sm select-active" : "select select-sm"}
          aria-label="Kolléga nézete"
          value={colleague}
          onChange={(event) => pick(event.target.value || "self")}
        >
          <option value="">Egy kolléga nézete…</option>
          {team
            .filter((member) => member.id !== viewer.id)
            .map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}
