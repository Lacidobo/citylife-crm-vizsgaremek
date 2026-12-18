import { type ProjectColumn, validateProjectColumns } from "@crm/domain";
import { Building, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCreateProject, useProjects } from "../api/modules";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { ProjectColumnsEditor } from "../components/ProjectColumnsEditor";
import { useToast } from "../components/Toast";

/** Lakásprojektek áttekintése; admin új projektet hozhat létre. */
export function Projects() {
  const { data, isLoading, error, refetch } = useProjects();
  const [creating, setCreating] = useState(false);

  if (isLoading) return <LoadingPage label="Projektek betöltése…" />;
  if (error || !data) return <ErrorPanel error={error} onRetry={() => refetch()} />;
  const admin = data.viewer.role === "admin";

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Projektek</p>
          <h1>Projektek</h1>
          <p>Projektek szabad, foglalt és eladott tételei.</p>
        </div>
        {admin ? (
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={16} /> Új projekt
            </button>
          </div>
        ) : null}
      </div>

      {data.projects.length ? (
        <div className="project-grid">
          {data.projects.map((project) => (
            <Link
              key={project.id}
              to={`/projektek/${project.id}`}
              className="card project-card"
              data-archived={project.active ? undefined : "true"}
            >
              <div className="project-card-head">
                <span className="project-card-icon">
                  <Building size={18} />
                </span>
                <div className="grow">
                  <h2>{project.name}</h2>
                  {project.description ? <p className="muted">{project.description}</p> : null}
                </div>
                <ChevronRight size={18} className="muted" />
              </div>
              <div className="project-card-stats">
                {project.active ? null : <span className="chip chip-neutral">Archivált</span>}
                <span className="chip chip-ok">{project.counts.available} szabad</span>
                <span className="chip chip-danger">{project.counts.reserved} foglalt</span>
                <span className="chip chip-dark">{project.counts.sold} eladva</span>
                <span className="muted project-card-total">{project.counts.total} tétel</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={<Building size={24} className="muted" />} title="Még nincs projekt">
            {admin ? "Hozz létre egy projektet az „Új projekt” gombbal." : "Hamarosan."}
          </EmptyState>
        </div>
      )}

      {creating ? <CreateProject onClose={() => setCreating(false)} /> : null}
    </>
  );
}

function CreateProject({ onClose }: { onClose: () => void }) {
  const create = useCreateProject();
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [columns, setColumns] = useState<ProjectColumn[] | null>(null);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      if (columns) validateProjectColumns(columns);
    } catch (error) {
      toast((error as Error).message, "error");
      return;
    }
    create.mutate(
      { name, description, columns },
      {
        onSuccess: (data) => {
          toast("A projekt létrejött. Most vedd fel a tételeket.");
          navigate(`/projektek/${data.project.id}`);
        },
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A mentés nem sikerült.", "error"),
      },
    );
  }

  return (
    <Modal
      open
      size="form"
      dirty={!!(name || description || columns) && !create.isPending}
      title="Új projekt"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégse
          </button>
          <button
            type="submit"
            form="project-form"
            className="btn btn-primary"
            disabled={!name.trim() || create.isPending}
          >
            {create.isPending ? "Mentés…" : "Létrehozás"}
          </button>
        </>
      }
    >
      <form id="project-form" className="form-grid" onSubmit={submit}>
        <label className="field full">
          <span className="field-label">Projekt neve *</span>
          <input
            className="input"
            required
            // biome-ignore lint/a11y/noAutofocus: az ablak egyetlen kötelező mezője
            autoFocus
            maxLength={80}
            placeholder="Pl. Nagyerdő Lakópark"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="field full">
          <span className="field-label">Leírás / árazási megjegyzés</span>
          <textarea
            className="textarea"
            rows={2}
            maxLength={300}
            placeholder="Pl. Egységár: 1 050 000 Ft/m² · Átadás: 2027 Q4"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <span className="field-hint">
            A lakáslista fölött és a PDF-export fejlécében jelenik meg.
          </span>
        </label>
        <ProjectColumnsEditor value={columns} onChange={setColumns} />
      </form>
    </Modal>
  );
}
