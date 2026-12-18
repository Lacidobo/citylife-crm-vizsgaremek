import { ArrowRight, ShieldCheck, UserCog } from "lucide-react";
import { Link } from "react-router-dom";
import { useCrm } from "../api/crm";
import { Avatar } from "../components/Avatar";
import { ROLE_LABEL } from "../lib/format";
import { ownerSummaries } from "../lib/leads";

export function Team() {
  const { data } = useCrm();
  if (!data) return null;
  const admin = data.viewer.role === "admin";
  const owners = ownerSummaries(data.leads, data.team);
  // Aki nem lát mindent, a kollégák ügyfeleit nem kapja meg: az ő soraikban nincs érdemi szám és megnyitás.
  const seesOwner = (id: string) => data.viewer.canViewAll || id === data.viewer.id;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Munkatársak</h1>
          <p>
            {data.viewer.canViewAll
              ? "Aktív felhasználók és a hozzájuk tartozó ügyfelek."
              : "Aktív felhasználók. Csak a saját ügyfeleidet látod."}
          </p>
        </div>
        {admin ? (
          <Link className="btn" to="/admin">
            <UserCog size={16} /> Munkatársak kezelése
          </Link>
        ) : (
          <span className="chip chip-gold">
            <ShieldCheck size={14} /> Access-fiókkal védve
          </span>
        )}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="table team-table">
            <thead>
              <tr>
                <th scope="col">Munkatárs</th>
                <th scope="col">Szerepkör</th>
                <th scope="col">Aktív ügyfél</th>
                <th scope="col">Esedékes</th>
                <th scope="col">Megtekintés</th>
                <th scope="col">Lezárt</th>
                <th scope="col" aria-label="Megnyitás" />
              </tr>
            </thead>
            <tbody>
              {owners.map((owner) => (
                <tr key={owner.id}>
                  <td data-label="Munkatárs">
                    <div className="cell-person">
                      <Avatar name={owner.name} src={owner.avatarUrl} />
                      <div>
                        <b>{owner.name}</b>
                        <small>{owner.id}</small>
                      </div>
                    </div>
                  </td>
                  <td data-label="Szerepkör">
                    <span
                      className={owner.role === "admin" ? "chip chip-gold" : "chip chip-neutral"}
                    >
                      {ROLE_LABEL[owner.role] ?? owner.role}
                    </span>
                  </td>
                  <td data-label="Aktív ügyfél">{seesOwner(owner.id) ? owner.active : "–"}</td>
                  <td data-label="Esedékes">
                    {!seesOwner(owner.id) ? (
                      "–"
                    ) : owner.due ? (
                      <span className="chip chip-warn">{owner.due}</span>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td data-label="Megtekintés">{seesOwner(owner.id) ? owner.viewing : "–"}</td>
                  <td data-label="Lezárt">{seesOwner(owner.id) ? owner.closed : "–"}</td>
                  <td data-label="Megnyitás">
                    {seesOwner(owner.id) ? (
                      <Link
                        className="btn btn-sm btn-ghost"
                        to={`/ugyfelek?owner=${encodeURIComponent(owner.id)}`}
                      >
                        Ügyfelek <ArrowRight size={14} />
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
