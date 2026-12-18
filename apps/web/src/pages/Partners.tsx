import type { Partner } from "@crm/domain";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useCrm } from "../api/crm";
import { type PartnerDetail, usePartner, usePartnerAction, usePartners } from "../api/partners";
import { HistoryEntry } from "../components/HistoryNote";
import { Modal } from "../components/Modal";
import { ErrorPanel, LoadingPage } from "../components/PageState";
import { PartnerWork } from "../components/WorkItems";

function PartnerForm({
  partner,
  categories,
  onClose,
}: {
  partner?: Partner;
  categories: string[];
  onClose: () => void;
}) {
  const action = usePartnerAction();
  const navigate = useNavigate();
  const [values, setValues] = useState({
    name: partner?.name ?? "",
    company: partner?.company ?? "",
    phone: partner?.phone ?? "",
    email: partner?.email ?? "",
    city: partner?.city ?? "",
    area: partner?.area ?? "",
    tags: partner?.tags.join(", ") ?? "",
  });
  const [openedRevision] = useState(partner?.revision);
  const [selected, setSelected] = useState(partner?.categories ?? []);
  return (
    <Modal open title={partner ? "Partner szerkesztése" : "Új partner"} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate(
            {
              action: partner ? "update" : "create",
              id: partner?.id,
              revision: openedRevision,
              ...values,
              categories: selected,
              tags: values.tags
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean),
            },
            {
              onSuccess: (r) => {
                onClose();
                navigate(`/partnerek/${r.id}`);
              },
            },
          );
        }}
      >
        <div className="form-grid">
          {(
            [
              ["name", "Partner neve"],
              ["company", "Cégnév"],
              ["phone", "Telefonszám"],
              ["email", "E-mail"],
              ["city", "Település"],
              ["area", "Működési terület"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                className="input"
                required={key === "name"}
                type={key === "email" ? "email" : key === "phone" ? "tel" : "text"}
                maxLength={key === "name" ? 160 : key === "phone" ? 40 : key === "area" ? 500 : 200}
                value={values[key]}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <fieldset className="partner-categories">
          <legend>Szakmai kategóriák</legend>
          {categories.map((name) => (
            <label className="check" key={name}>
              <input
                type="checkbox"
                checked={selected.includes(name)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked ? [...selected, name] : selected.filter((v) => v !== name),
                  )
                }
              />
              {name}
            </label>
          ))}
        </fieldset>
        <label>
          Címkék, vesszővel elválasztva
          <input
            className="input"
            value={values.tags}
            onChange={(e) => setValues({ ...values, tags: e.target.value })}
          />
        </label>
        {action.isError ? <p role="alert">{action.error.message}</p> : null}
        <div className="row-wrap">
          <button className="btn btn-primary" type="submit" disabled={action.isPending}>
            Mentés
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Mégse
          </button>
        </div>
      </form>
    </Modal>
  );
}
export function PartnersPage() {
  const [params, setParams] = useSearchParams(),
    [creating, setCreating] = useState(false),
    [newCategory, setNewCategory] = useState("");
  const q = params.get("q") ?? "",
    scope = params.get("scope") ?? "all",
    before = Number(params.get("before") ?? 0);
  const result = usePartners(q, scope, before),
    action = usePartnerAction();
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Munkaterület</p>
          <h1>Partnerek</h1>
          <p>Saját szakmai hálózat és kollégákkal megosztott elérhetőségek.</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setCreating(true)}>
          Új partner
        </button>
      </div>
      <div className="filters">
        <label className="grow">
          <span className="sr-only">Partnerek keresése</span>
          <input
            className="input"
            aria-label="Partnerek keresése"
            placeholder="Név, szakma, település, címke…"
            value={q}
            maxLength={300}
            onChange={(e) => setParams({ q: e.target.value, scope })}
          />
        </label>
        <select
          className="select"
          aria-label="Partnerek szűrése"
          value={scope}
          onChange={(e) => setParams({ q, scope: e.target.value })}
        >
          <option value="all">Összes elérhető</option>
          <option value="mine">Saját partnereim</option>
          <option value="shared">Megosztott partnerek</option>
        </select>
      </div>
      {result.error ? (
        <ErrorPanel error={result.error} onRetry={() => result.refetch()} />
      ) : result.isLoading ? (
        <LoadingPage />
      ) : (
        <section className="card">
          <ul className="list">
            {(result.data?.partners ?? []).map((p) => (
              <li className="list-row" key={p.id}>
                <Link className="list-main" to={`/partnerek/${p.id}`}>
                  <span className="grow">
                    <b>{p.name}</b>
                    <small className="cell-sub">
                      {[p.company, p.city, p.area].filter(Boolean).join(" · ")}
                    </small>
                    <span className="row-wrap">
                      {[...new Set([...p.categories, ...p.tags])].map((t) => (
                        <span className="chip chip-neutral" key={t}>
                          {t}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className="chip chip-neutral">{p.shared ? "Megosztott" : "Privát"}</span>
                </Link>
              </li>
            ))}
          </ul>
          {!result.data?.partners.length ? <p className="card-pad muted">Nincs találat.</p> : null}
        </section>
      )}
      <div className="row-wrap">
        {before ? (
          <button className="btn" type="button" onClick={() => setParams({ q, scope })}>
            Legfrissebbek
          </button>
        ) : null}
        {result.data?.hasMore ? (
          <button
            className="btn"
            type="button"
            onClick={() => setParams({ q, scope, before: String(result.data!.nextCursor) })}
          >
            További partnerek
          </button>
        ) : null}
      </div>
      <details className="card card-pad">
        <summary>Szakmai kategória hozzáadása</summary>
        <form
          className="row-wrap"
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate(
              { action: "category", name: newCategory },
              { onSuccess: () => setNewCategory("") },
            );
          }}
        >
          <label>
            Új kategória
            <input
              className="input"
              maxLength={80}
              required
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            />
          </label>
          <button className="btn" type="submit" disabled={action.isPending}>
            Hozzáadás
          </button>
        </form>
        {action.isError ? <p role="alert">{action.error.message}</p> : null}
      </details>
      {creating ? (
        <PartnerForm
          categories={result.data?.categories ?? []}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </>
  );
}
function PersonalNotes({ id, text, revision }: { id: number; text: string; revision: number }) {
  const [value, setValue] = useState(text),
    action = usePartnerAction();
  const [openedRevision, setOpenedRevision] = useState(revision);
  return (
    <section className="card card-pad stack">
      <h2>Személyes megjegyzések</h2>
      <p className="muted">Kizárólag te láthatod.</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          action.mutate(
            { action: "personal", id, notes: value, revision: openedRevision },
            { onSuccess: () => setOpenedRevision(openedRevision + 1) },
          );
        }}
      >
        <label className="sr-only" htmlFor="personal-notes">
          Személyes megjegyzés
        </label>
        <textarea
          id="personal-notes"
          disabled={action.isPending}
          className="textarea"
          maxLength={20000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <div>
          <button className="btn btn-primary" disabled={action.isPending} type="submit">
            Megjegyzés mentése
          </button>
        </div>
        {action.isError ? <p role="alert">{action.error.message}</p> : null}
        {action.isSuccess ? <p role="status">Elmentve.</p> : null}
      </form>
    </section>
  );
}
export function PartnerDetailPage() {
  const { id } = useParams(),
    result = usePartner(Number(id)),
    crm = useCrm();
  if (result.error) return <ErrorPanel error={result.error} onRetry={() => result.refetch()} />;
  if (!result.data || !crm.data) return <LoadingPage />;
  return (
    <PartnerDetailContent
      key={`${crm.data.viewer.id}:${id}`}
      detail={result.data}
      user={crm.data.viewer.id}
    />
  );
}
function PartnerDetailContent({ detail, user }: { detail: PartnerDetail; user: string }) {
  const action = usePartnerAction();
  const [editing, setEditing] = useState(false),
    [text, setText] = useState("");
  const { partner: p, personal, notes, categories } = detail,
    own = p.createdById === user;
  return (
    <>
      <Link className="btn btn-ghost" to="/partnerek">
        ← Partnerek
      </Link>
      <div className="page-head">
        <div>
          <p className="eyebrow">Partnerkarton</p>
          <h1>{p.name}</h1>
          <p>{p.company}</p>
        </div>
        {own ? (
          <button className="btn" type="button" onClick={() => setEditing(true)}>
            Alapadatok szerkesztése
          </button>
        ) : null}
      </div>
      <section className="card card-pad stack">
        <div className="row-wrap">
          {p.phone ? (
            <a className="btn" href={`tel:${p.phone}`}>
              {p.phone}
            </a>
          ) : null}
          {p.email ? (
            <a className="btn" href={`mailto:${p.email}`}>
              {p.email}
            </a>
          ) : null}
        </div>
        <p>{[p.city, p.area].filter(Boolean).join(" · ")}</p>
        <div className="row-wrap">
          {[...new Set([...p.categories, ...p.tags])].map((t) => (
            <span className="chip chip-neutral" key={t}>
              {t}
            </span>
          ))}
        </div>
        <p className="muted">
          Rögzítő: {p.createdByName} · {p.shared ? "Megosztott partner" : "Privát partner"}
        </p>
        {own ? (
          <label className="check">
            <input
              type="checkbox"
              checked={p.shared}
              disabled={action.isPending}
              onChange={(e) =>
                action.mutate({
                  action: "share",
                  id: p.id,
                  shared: e.target.checked,
                  revision: p.revision,
                })
              }
            />
            Megosztás a kollégákkal
          </label>
        ) : (
          <p className="field-hint">Az alapadatokat a rögzítő szerkesztheti.</p>
        )}
        {action.isError ? <p role="alert">{action.error.message}</p> : null}
      </section>
      <PersonalNotes
        key={`${user}:${p.id}`}
        id={p.id}
        text={personal.notes}
        revision={personal.revision}
      />
      <PartnerWork key={`${user}:${p.id}`} partnerId={p.id} />
      <section className="card card-pad stack">
        <h2>Partnertörténet</h2>
        <p className="muted">A saját bejegyzéseid; a kollégák nem látják.</p>
        <form
          className="note-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim())
              action.mutate(
                { action: "add_note", id: p.id, body: text },
                { onSuccess: () => setText("") },
              );
          }}
        >
          <label className="sr-only" htmlFor="partner-note">
            Új partnertörténeti bejegyzés
          </label>
          <textarea
            id="partner-note"
            className="textarea"
            required
            maxLength={20000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={action.isPending}>
            Bejegyzés mentése
          </button>
        </form>
        <ul className="timeline timeline-scroll">
          {notes.map((n) => (
            <HistoryEntry
              showEditLabel
              key={`${user}:${n.id}`}
              note={n}
              viewerId={user}
              save={(body, original, editedAt) =>
                action.mutateAsync({
                  action: "edit_note",
                  id: p.id,
                  noteId: n.id,
                  body,
                  revision: n.revision,
                  expectedBody: original,
                  expectedEditedAt: editedAt,
                })
              }
            />
          ))}
        </ul>
        {!notes.length ? <p className="muted">Még nincs saját bejegyzés.</p> : null}
      </section>
      {editing && own ? (
        <PartnerForm partner={p} categories={categories} onClose={() => setEditing(false)} />
      ) : null}
    </>
  );
}
