import { useState } from "react";
import { Link } from "react-router-dom";
import { useCrm } from "../api/crm";
import { usePersonalWork } from "../api/partners";
import { ErrorPanel } from "../components/PageState";
import { WorkEditor, WorkList } from "../components/WorkItems";
import { todayKey } from "../lib/format";

export function PersonalTaskInbox({ compact = false }: { compact?: boolean }) {
  const result = usePersonalWork();
  if (result.error) return <ErrorPanel error={result.error} onRetry={() => result.refetch()} />;
  const tasks = (result.data?.tasks ?? []).filter(
    (t) => t.status === "open" && (!compact || (t.dueDate && t.dueDate <= todayKey())),
  );
  return (
    <div className="stack">
      {compact ? (
        <Link className="btn btn-sm" to="/feladatok">
          Saját feladatok megnyitása
        </Link>
      ) : null}
      <WorkList key={result.data?.userId} items={compact ? tasks.slice(0, 6) : tasks} />
    </div>
  );
}
export function TasksPage() {
  const crm = useCrm(),
    work = usePersonalWork();
  const [create, setCreate] = useState(false),
    [all, setAll] = useState(false);
  const tasks = (work.data?.tasks ?? []).filter((t) => all || t.status === "open");
  const leads = (crm.data?.leads ?? []).filter(
    (l) => l.ownerId === crm.data?.viewer.id && l.status !== "closed" && l.nextFollowUpAt,
  );
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Saját feladatok</h1>
          <p>Ügyfél-utánkövetések és személyes feladatok egy helyen.</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setCreate(true)}>
          Új feladat
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
        Elintézettek is
      </label>
      {work.error ? (
        <ErrorPanel error={work.error} onRetry={() => work.refetch()} />
      ) : (
        <section className="card">
          <WorkList key={crm.data?.viewer.id} items={tasks} />
          {!tasks.length ? <p className="card-pad muted">Nincs saját feladat.</p> : null}
        </section>
      )}
      <section className="card card-pad stack">
        <h2>Ügyfél-utánkövetések</h2>
        <ul className="list">
          {leads.map((l) => (
            <li className="list-row" key={l.id}>
              <Link to={`/ugyfelek/${l.id}`}>
                {l.name} · {l.nextFollowUpAt} · {l.nextFollowUpNote}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {create ? <WorkEditor type="task" onClose={() => setCreate(false)} /> : null}
    </>
  );
}
