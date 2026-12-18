import { emptyServiceProvider, type ServiceProvider } from "@crm/domain";
import {
  Activity,
  AtSign,
  Check,
  ClipboardCopy,
  Download,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Search as SearchIcon,
  Settings2,
  ShieldCheck,
  ToggleRight,
  Trash2,
  UserPlus,
  Users,
  UserX,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import { useCrm } from "../api/crm";
import {
  downloadAdminEvents,
  useAdminAction,
  useAdminEvents,
  useAdminSettingSave,
  useAdminSettings,
  useAdminUsers,
} from "../api/modules";
import type { AdminEvent, AdminSetting, AdminUser, Role, SettingKey } from "../api/types";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { useToast } from "../components/Toast";
import { saveBlob } from "../lib/files";
import { dateTime, ROLE_LABEL } from "../lib/format";

type Tab = "users" | "features" | "system" | "aliases" | "log";

const TABS: [Tab, string, ReactNode][] = [
  ["users", "Munkatársak", <Users key="u" size={15} />],
  ["features", "Funkciók", <ToggleRight key="f" size={15} />],
  ["system", "Rendszer", <Settings2 key="s" size={15} />],
  ["aliases", "E-mail aliasok", <AtSign key="a" size={15} />],
  ["log", "Napló", <History key="l" size={15} />],
];

/** Adminisztráció: munkatársak, funkciókapcsolók, rendszerbeállítások, aliasok és az admin napló. */
export function Admin() {
  const { data } = useCrm();
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as Tab | null;
  const tab: Tab = TABS.some(([value]) => value === requested) ? (requested as Tab) : "users";

  if (!data) return null;
  if (data.viewer.role !== "admin") {
    return (
      <div className="card">
        <EmptyState icon={<ShieldCheck size={24} className="muted" />} title="Nincs jogosultságod">
          Az adminisztrációs felületet csak adminisztrátor használhatja.
        </EmptyState>
      </div>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Adminisztráció</h1>
          <p>
            Munkatársak, jogosultságok, funkciók és rendszerbeállítások. Minden módosítás naplózott.
          </p>
        </div>
      </div>

      <div className="card filter-card">
        <fieldset className="segmented segmented-wide admin-tabs">
          <legend className="sr-only">Adminisztrációs terület</legend>
          {TABS.map(([value, label, icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={tab === value}
              onClick={() => setParams(value === "users" ? {} : { tab: value })}
            >
              {icon} {label}
            </button>
          ))}
        </fieldset>
      </div>

      {tab === "users" ? <UsersTab currentUserId={data.viewer.id} /> : null}
      {tab === "features" ? <FeaturesTab /> : null}
      {tab === "system" ? <SystemTab /> : null}
      {tab === "aliases" ? <AliasesTab /> : null}
      {tab === "log" ? <LogTab /> : null}
    </>
  );
}

const failMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : "A művelet nem sikerült.";

// --- Munkatársak ---------------------------------------------------------------------------------

function UsersTab({ currentUserId }: { currentUserId: string }) {
  const users = useAdminUsers();
  const action = useAdminAction();
  const toast = useToast();
  const [editing, setEditing] = useState<AdminUser | "new" | null>(null);
  const [deactivating, setDeactivating] = useState<AdminUser | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("active");

  const list = users.data?.users ?? [];
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("hu");
    return list.filter((user) => {
      if (status === "active" && !user.active) return false;
      if (status === "inactive" && user.active) return false;
      return (
        !needle ||
        `${user.name} ${user.email} ${user.senderEmail} ${user.id}`
          .toLocaleLowerCase("hu")
          .includes(needle)
      );
    });
  }, [list, query, status]);

  if (users.isLoading) return <LoadingPage label="Munkatársak betöltése…" />;
  if (users.error) return <ErrorPanel error={users.error} onRetry={() => users.refetch()} />;

  const toggle = (user: AdminUser) =>
    action.mutate(
      { action: "toggle_user", userId: user.id },
      {
        onSuccess: () => {
          setDeactivating(null);
          toast(
            user.active
              ? `${user.name} hozzáférése inaktiválva.`
              : `${user.name} hozzáférése aktiválva.`,
          );
        },
        onError: (cause) => toast(failMessage(cause), "error"),
      },
    );

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(
        new URL(users.data?.invitationPath || "/", window.location.origin).toString(),
      );
      toast("A belépési link a vágólapra került.");
    } catch {
      toast("A másolás nem sikerült.", "error");
    }
  };

  const active = list.filter((user) => user.active).length;

  return (
    <section className="stack" aria-label="Munkatársak">
      <div className="card filter-card">
        <div className="search-field">
          <SearchIcon size={17} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Név, e-mail vagy azonosító…"
            aria-label="Keresés a munkatársak között"
          />
        </div>
        <div className="filters">
          <fieldset className="segmented">
            <legend className="sr-only">Állapot szerinti szűrés</legend>
            {(
              [
                ["active", `Aktív ${active}`],
                ["inactive", `Inaktív ${list.length - active}`],
                ["all", "Mind"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value)}
              >
                {label}
              </button>
            ))}
          </fieldset>
          <button type="button" className="btn" onClick={() => void copyInvite()}>
            <ClipboardCopy size={15} /> Belépési link
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
            <Plus size={15} /> Új munkatárs
          </button>
        </div>
      </div>

      {filtered.length ? (
        <div className="card table-wrap">
          <table className="table admin-table">
            <thead>
              <tr>
                <th scope="col">Munkatárs</th>
                <th scope="col">Szerepkör</th>
                <th scope="col">Jogok</th>
                <th scope="col">Hivatalos telefon</th>
                <th scope="col">Állapot</th>
                <th scope="col">Módosítva</th>
                <th scope="col" aria-label="Műveletek" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => (
                <tr key={user.id} data-inactive={!user.active || undefined}>
                  <td data-label="Munkatárs">
                    <div className="cell-person">
                      <Avatar name={user.name} src={user.avatarUrl} />
                      <div>
                        <b>
                          {user.name}
                          {user.id === currentUserId ? (
                            <span className="chip chip-gold">Te</span>
                          ) : null}
                        </b>
                        <small>{user.email || "Nincs e-mail-cím"}</small>
                        <small>Feladó: {user.senderEmail || "Nincs külön beállítva"}</small>
                      </div>
                    </div>
                  </td>
                  <td data-label="Szerepkör">
                    <span
                      className={user.role === "admin" ? "chip chip-gold" : "chip chip-neutral"}
                    >
                      {ROLE_LABEL[user.role]}
                    </span>
                  </td>
                  <td data-label="Jogok">
                    <span className="admin-rights">
                      {user.canViewAll ? <span className="chip chip-ok">Mindent lát</span> : null}
                      {user.canReassign ? <span className="chip chip-ok">Átadhat</span> : null}
                      {!user.canViewAll && !user.canReassign ? (
                        <span className="muted">Saját ügyfelek</span>
                      ) : null}
                    </span>
                  </td>
                  <td data-label="Hivatalos telefon">
                    {user.officialPhone ||
                      (user.active ? (
                        <span className="chip chip-warn" title="Az ajánlat-PDF-ek ezt használják">
                          Hiányzik
                        </span>
                      ) : (
                        <span className="muted">Nincs megadva</span>
                      ))}
                  </td>
                  <td data-label="Állapot">
                    <span className={user.active ? "chip chip-ok" : "chip chip-neutral"}>
                      {user.active ? "Aktív" : "Inaktív"}
                    </span>
                  </td>
                  <td data-label="Módosítva">{dateTime(user.updatedAt)}</td>
                  <td data-label="Műveletek">
                    <div className="row-wrap table-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setEditing(user)}>
                        <Pencil size={14} /> Szerkesztés
                      </button>
                      {user.active ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={action.isPending || user.id === currentUserId}
                          title={
                            user.id === currentUserId
                              ? "A saját fiókodat nem inaktiválhatod."
                              : undefined
                          }
                          onClick={() => setDeactivating(user)}
                        >
                          <UserX size={14} /> Inaktiválás
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={action.isPending}
                          onClick={() => toggle(user)}
                        >
                          <Check size={14} /> Aktiválás
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={<UserPlus size={22} className="muted" />} title="Nincs ilyen munkatárs">
            {list.length
              ? "Próbálj más keresőszót vagy állapotot."
              : "Vedd fel az első felhasználót a Google-fiókjának e-mail-címével."}
          </EmptyState>
        </div>
      )}

      {editing ? (
        <UserDialog
          user={editing === "new" ? null : editing}
          currentUserId={currentUserId}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            toast(message);
          }}
        />
      ) : null}

      <Modal
        open={!!deactivating}
        narrow
        title="Hozzáférés inaktiválása"
        onClose={() => setDeactivating(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeactivating(null)}>
              Mégsem
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={action.isPending}
              onClick={() => deactivating && toggle(deactivating)}
            >
              Inaktiválás
            </button>
          </>
        }
      >
        <p>
          <b>{deactivating?.name}</b> inaktiválása után nem tud belépni a CRM-be. Az ügyfelei és az
          előzmények megmaradnak; később újra aktiválható.
        </p>
      </Modal>
    </section>
  );
}

function UserDialog({
  user,
  currentUserId,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  currentUserId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const action = useAdminAction();
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "sales");
  const [active, setActive] = useState(user?.active ?? true);
  const [canViewAll, setCanViewAll] = useState(user?.canViewAll ?? false);
  const [canReassign, setCanReassign] = useState(user?.canReassign ?? false);
  const [officialPhone, setOfficialPhone] = useState(user?.officialPhone ?? "");
  const [senderEmail, setSenderEmail] = useState(user?.senderEmail ?? "");
  const [serviceProvider, setServiceProvider] = useState<ServiceProvider>(
    user?.serviceProvider ?? emptyServiceProvider(),
  );
  const [error, setError] = useState("");
  const self = user?.id === currentUserId;

  const submit = () => {
    setError("");
    if (!name.trim()) {
      setError("A teljes név megadása kötelező.");
      return;
    }
    const fields = {
      name: name.trim(),
      email: email.trim(),
      role,
      active,
      canViewAll,
      canReassign,
      officialPhone: officialPhone.trim(),
      senderEmail: senderEmail.trim(),
      ...(user ? { serviceProvider } : {}),
    };
    action.mutate(
      user
        ? { action: "update_user", userId: user.id, ...fields }
        : { action: "create_user", ...fields },
      {
        onSuccess: () => onSaved(user ? "A munkatárs adatai mentve." : "Az új munkatárs felvéve."),
        onError: (cause) => setError(failMessage(cause)),
      },
    );
  };

  return (
    <Modal
      open
      narrow
      title={user ? `Munkatárs szerkesztése · ${user.name}` : "Új munkatárs"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={action.isPending}
            onClick={submit}
          >
            {action.isPending ? "Mentés…" : user ? "Mentés" : "Felvétel"}
          </button>
        </>
      }
    >
      <div className="stack">
        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="form-grid">
          <label className="field full">
            <span className="field-label">Teljes név *</span>
            <input
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Kovács Anna"
            />
          </label>
          <label className="field full">
            <span className="field-label">Google-fiók e-mail-címe</span>
            <input
              className="input"
              type="email"
              value={email}
              disabled={self}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="anna@city-life.hu"
            />
            <span className="field-hint">
              A megadott e-mail-címnek pontosan egyeznie kell a kolléga engedélyezett
              Google-fiókjának e-mail-címével.
            </span>
          </label>
          <label className="field full">
            <span className="field-label">Céges feladói e-mail</span>
            <input
              className="input"
              type="email"
              maxLength={254}
              value={senderEmail}
              onChange={(event) => setSenderEmail(event.target.value)}
              placeholder="nev@city-life.hu"
            />
            <span className="field-hint">
              Az ajánlólevelek feladója, válaszcíme és a megtekintési nyilatkozat e-mail-címe. Csak
              @city-life.hu cím adható meg. Üresen a korábbi feladói beállítás vagy a céges belépési
              cím érvényes.
            </span>
          </label>
          <label className="field">
            <span className="field-label">Szerepkör</span>
            <select
              className="select"
              value={role}
              disabled={self}
              onChange={(event) => {
                const next = event.target.value as Role;
                setRole(next);
                if (next === "admin") {
                  setCanViewAll(true);
                  setCanReassign(true);
                }
              }}
            >
              <option value="sales">Értékesítő</option>
              <option value="admin">Adminisztrátor</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Hivatalos telefonszám</span>
            <input
              className="input"
              value={officialPhone}
              onChange={(event) => setOfficialPhone(event.target.value)}
              placeholder="+36 30 123 4567"
              inputMode="tel"
            />
            <span className="field-hint">
              Az ajánlati PDF-ek és megtekintési nyilatkozatok kapcsolattartói száma.
            </span>
          </label>
        </div>
        {user ? (
          <fieldset className="stack">
            <legend className="field-label">Megtekintési nyilatkozat – szolgáltatói adatok</legend>
            <label className="field">
              <span className="field-label">Szolgáltatói forma</span>
              <select
                className="select"
                value={serviceProvider.legalForm}
                onChange={(event) =>
                  setServiceProvider((current) => ({
                    ...current,
                    legalForm: event.target.value as ServiceProvider["legalForm"],
                  }))
                }
              >
                <option value="ev">Egyéni vállalkozó</option>
                {user.serviceProvider?.legalForm === "company" ? (
                  <option value="company">Kft.</option>
                ) : null}
              </select>
            </label>
            {(
              [
                ["legalName", "Vállalkozói / cégnév"],
                ["address", "Székhely"],
                ["taxNumber", "Adószám"],
                ["registrationNumber", "EV nyilvántartási szám"],
                ["statisticalNumber", "Statisztikai számjel"],
                ["registeredAt", "Nyilvántartásba vétel napja"],
                ["state", "Állapot"],
                ["addressEffectiveFrom", "Székhely hatályának kezdete"],
                ["privacyUrl", "Saját adatvédelmi oldal URL-je"],
              ] as const
            ).map(([key, label]) => (
              <label className="field" key={key}>
                <span className="field-label">{label}</span>
                <input
                  className="input"
                  type={
                    key === "privacyUrl"
                      ? "url"
                      : key === "registeredAt" || key === "addressEffectiveFrom"
                        ? "date"
                        : "text"
                  }
                  value={serviceProvider[key]}
                  onChange={(event) =>
                    setServiceProvider((current) => ({ ...current, [key]: event.target.value }))
                  }
                />
              </label>
            ))}
            <p className="field-hint">
              A dokumentum a fenti céges e-mailt és hivatalos telefonszámot használja. EV-nél a
              saját adatvédelmi oldal címe szükséges a véglegesítéshez.
            </p>
          </fieldset>
        ) : null}
        <fieldset className="field">
          <legend className="field-label">Jogosultságok</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={canViewAll}
              onChange={(event) => setCanViewAll(event.target.checked)}
            />
            Minden ügyfelet lát (nem csak a sajátjait)
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={canReassign}
              onChange={(event) => setCanReassign(event.target.checked)}
            />
            Ügyfelet átadhat más munkatársnak
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={active}
              disabled={self}
              onChange={(event) => setActive(event.target.checked)}
            />
            Aktív felhasználó (beléphet)
          </label>
        </fieldset>
        {self ? (
          <p className="field-hint">
            A saját e-mail-címed, szerepköröd és aktív státuszod itt nem módosítható.
          </p>
        ) : null}
        {user ? (
          <p className="field-hint">
            Utolsó módosítás: {dateTime(user.updatedAt)} · Azonosító: {user.id}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

// --- Beállítások közös elemei -----------------------------------------------------------------------

function settingOf(settings: AdminSetting[] | undefined, key: SettingKey) {
  return settings?.find((setting) => setting.key === key);
}

function parseObject(value: string | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function SourceNote({ setting }: { setting: AdminSetting | undefined }) {
  if (!setting) return null;
  return setting.source === "admin" ? (
    <span className="chip chip-gold" title={`Utoljára: ${dateTime(setting.updatedAt)}`}>
      Módosítva · {setting.updatedByName} · {dateTime(setting.updatedAt)}
    </span>
  ) : (
    <span className="chip chip-neutral">Alapérték</span>
  );
}

function SettingCard({
  title,
  description,
  icon,
  setting,
  dirty,
  saving,
  onSave,
  onReset,
  children,
}: {
  title: string;
  description: string;
  icon: ReactNode;
  setting: AdminSetting | undefined;
  dirty: boolean;
  saving: boolean;
  onSave: () => void;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <section className="card card-pad stack admin-setting">
      <div className="section-head">
        <div className="row">
          <span className="stat-icon gold" aria-hidden="true">
            {icon}
          </span>
          <div>
            <h2>{title}</h2>
            <p className="muted">{description}</p>
          </div>
        </div>
        <SourceNote setting={setting} />
      </div>
      {children}
      <div className="row-wrap admin-setting-actions">
        {setting?.source === "admin" ? (
          <button type="button" className="btn btn-ghost" disabled={saving} onClick={onReset}>
            <RotateCcw size={15} /> Alapérték visszaállítása
          </button>
        ) : null}
        <span className="grow" />
        {dirty ? <span className="chip chip-warn">Nem mentett változás</span> : null}
        <button
          type="button"
          className="btn btn-primary"
          disabled={!dirty || saving}
          onClick={onSave}
        >
          {saving ? "Mentés…" : "Mentés"}
        </button>
      </div>
    </section>
  );
}

/** Egy beállítás szerkesztése: helyi piszkozat a szerver értékéből, mentés / visszaállítás naplózva. */
function useSettingDraft<T>(key: SettingKey, parse: (value: string | undefined) => T) {
  const settings = useAdminSettings();
  const save = useAdminSettingSave();
  const toast = useToast();
  const setting = settingOf(settings.data?.settings, key);
  const [draft, setDraft] = useState<T>(() => parse(setting?.value));
  const [base, setBase] = useState(setting?.value);
  useEffect(() => {
    if (setting?.value !== base) {
      setBase(setting?.value);
      setDraft(parse(setting?.value));
    }
  }, [setting?.value, base, parse]);
  const run = (body: { value?: unknown; reset?: boolean }, message: string) =>
    save.mutate(
      { key, ...body },
      {
        onSuccess: () => toast(message),
        onError: (cause) => toast(failMessage(cause), "error"),
      },
    );
  return { settings, setting, draft, setDraft, save, run };
}

// --- Funkciók ------------------------------------------------------------------------------------

interface Flag {
  enabled: boolean;
  userIds: string[];
  notifications?: string;
  colleagueAccess?: boolean;
}

const FEATURE_META: Record<string, { title: string; description: string }> = {
  viewing_sms_reminders: {
    title: "Megtekintés-SMS emlékeztetők",
    description: "Megtekintés rögzítésekor előkészített SMS-ek és napi emlékeztetők.",
  },
  fresh_meat: {
    title: "Fresh Meat",
    description: "Még nem publikált ingatlanok rögzítése és a potenciális vevők ajánlása.",
  },
  business_advertiser_search: {
    title: "Üzleti hirdetők keresése",
    description: "Irodai hirdetések keresése az ingatlan.com-on (Firecrawl-kreditet használ).",
  },
};

const parseFlags = (value: string | undefined) =>
  parseObject(value) as Record<string, Partial<Flag> | undefined>;

function FeaturesTab() {
  const { settings, setting, draft, setDraft, save, run } = useSettingDraft(
    "CRM_FEATURE_FLAGS",
    parseFlags,
  );
  const users = useAdminUsers();
  if (settings.isLoading || users.isLoading) return <LoadingPage label="Beállítások betöltése…" />;
  if (settings.error)
    return <ErrorPanel error={settings.error} onRetry={() => settings.refetch()} />;

  const features = settings.data?.features ?? Object.keys(FEATURE_META);
  const active = (users.data?.users ?? []).filter((user) => user.active);
  const boss = settingOf(settings.data?.settings, "CRM_BOSS_ID")?.value ?? "";
  const dirty = JSON.stringify(parseFlags(setting?.value)) !== JSON.stringify(draft);
  const flag = (name: string): Flag => ({
    enabled: draft[name]?.enabled === true,
    userIds: draft[name]?.userIds ?? [],
    notifications: draft[name]?.notifications,
    colleagueAccess: draft[name]?.colleagueAccess,
  });
  const update = (name: string, patch: Partial<Flag>) =>
    setDraft((prev) => ({ ...prev, [name]: { ...flag(name), ...prev[name], ...patch } }));
  const toggleUser = (name: string, id: string) => {
    const ids = flag(name).userIds;
    update(name, { userIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] });
  };

  return (
    <SettingCard
      title="Funkciókapcsolók"
      description="Melyik munkatárs melyik kiegészítő modult használhatja. Mentés után azonnal érvényes."
      icon={<ToggleRight size={20} />}
      setting={setting}
      dirty={dirty}
      saving={save.isPending}
      onSave={() => run({ value: draft }, "A funkciókapcsolók mentve.")}
      onReset={() => run({ reset: true }, "A funkciókapcsolók visszaállítva az alapértékre.")}
    >
      <div className="feature-grid">
        {features.map((name) => {
          const current = flag(name);
          const meta = FEATURE_META[name] ?? { title: name, description: "" };
          return (
            <article key={name} className="feature-card" data-enabled={current.enabled}>
              <div className="row-wrap">
                <div className="grow">
                  <b>{meta.title}</b>
                  <p className="muted">{meta.description}</p>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-checked={current.enabled}
                    checked={current.enabled}
                    onChange={(event) => update(name, { enabled: event.target.checked })}
                    aria-label={`${meta.title} bekapcsolása`}
                  />
                  <span aria-hidden="true" />
                </label>
              </div>
              <fieldset className="field" disabled={!current.enabled}>
                <legend className="field-label">Hozzáférés</legend>
                <div className="user-picks">
                  {active.map((user) => (
                    <label key={user.id} className="check user-pick">
                      <input
                        type="checkbox"
                        checked={current.userIds.includes(user.id)}
                        onChange={() => toggleUser(name, user.id)}
                      />
                      {user.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              {name === "fresh_meat" ? (
                <div className="form-grid">
                  <label className="check full">
                    <input
                      type="checkbox"
                      checked={current.colleagueAccess === true}
                      disabled={!current.enabled}
                      onChange={(event) => update(name, { colleagueAccess: event.target.checked })}
                    />
                    Kollégák ügyfeleinek értesítése is mehet (csak „Az ügyfél felelősének” módban)
                  </label>
                  <label className="field full">
                    <span className="field-label">Értesítések</span>
                    <select
                      className="select"
                      value={current.notifications ?? "preview"}
                      disabled={!current.enabled}
                      onChange={(event) => update(name, { notifications: event.target.value })}
                    >
                      <option value="preview">Csak előnézet (nem küld)</option>
                      <option value="boss-only">Csak a vezetőnek</option>
                      <option value="lead-owner">Az ügyfél felelősének</option>
                    </select>
                  </label>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </SettingCard>
  );
}

// --- Rendszer -------------------------------------------------------------------------------------

interface AuditDraft {
  enabled: boolean;
  usage: boolean;
  logins: boolean;
  actions: boolean;
  idleSeconds: number;
}

const parseAudit = (value: string | undefined): AuditDraft => {
  const raw = parseObject(value);
  const idle = Number(raw.idleSeconds);
  return {
    enabled: raw.enabled === true,
    usage: raw.usage !== false,
    logins: raw.logins === true,
    actions: raw.actions === true,
    idleSeconds: Number.isInteger(idle) && idle >= 60 && idle <= 600 ? idle : 180,
  };
};
const parseFlag = (value: string | undefined) => value === "true";
const parseText = (value: string | undefined) => value ?? "";

function SystemTab() {
  const audit = useSettingDraft("CRM_AUDIT_CONFIG", parseAudit);
  const push = useSettingDraft("CRM_PUSH_ENABLED", parseFlag);
  const digest = useSettingDraft("CRM_MORNING_DIGEST", parseFlag);
  const boss = useSettingDraft("CRM_BOSS_ID", parseText);
  const users = useAdminUsers();
  if (audit.settings.isLoading) return <LoadingPage label="Beállítások betöltése…" />;
  if (audit.settings.error)
    return <ErrorPanel error={audit.settings.error} onRetry={() => audit.settings.refetch()} />;

  const auditDirty =
    JSON.stringify(parseAudit(audit.setting?.value)) !== JSON.stringify(audit.draft);
  const set = <K extends keyof AuditDraft>(key: K, value: AuditDraft[K]) =>
    audit.setDraft((prev) => ({ ...prev, [key]: value }));

  return (
    <div className="admin-system">
      <SettingCard
        title="Aktivitásmérés"
        description="Használati idő, belépési napló és tevékenységnapló az Audit oldalon."
        icon={<Activity size={20} />}
        setting={audit.setting}
        dirty={auditDirty}
        saving={audit.save.isPending}
        onSave={() => audit.run({ value: audit.draft }, "Az aktivitásmérés beállítása mentve.")}
        onReset={() => audit.run({ reset: true }, "Az aktivitásmérés visszaállítva.")}
      >
        <div className="stack">
          <label className="check">
            <input
              type="checkbox"
              checked={audit.draft.enabled}
              onChange={(event) => set("enabled", event.target.checked)}
            />
            Mérés bekapcsolva
          </label>
          <fieldset className="field" disabled={!audit.draft.enabled}>
            <legend className="field-label">Mért területek</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={audit.draft.usage}
                onChange={(event) => set("usage", event.target.checked)}
              />
              Használati idő
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={audit.draft.logins}
                onChange={(event) => set("logins", event.target.checked)}
              />
              Belépési napló
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={audit.draft.actions}
                onChange={(event) => set("actions", event.target.checked)}
              />
              Tevékenységnapló
            </label>
          </fieldset>
          <label className="field">
            <span className="field-label">Inaktivitás (másodperc, 60–600)</span>
            <input
              className="input"
              type="number"
              min={60}
              max={600}
              step={30}
              value={audit.draft.idleSeconds}
              disabled={!audit.draft.enabled}
              onChange={(event) => set("idleSeconds", Number(event.target.value))}
            />
          </label>
        </div>
      </SettingCard>

      <SettingCard
        title="Push-értesítések"
        description="Böngészős és telefonos push-értesítések küldése a feliratkozott eszközökre."
        icon={<ToggleRight size={20} />}
        setting={push.setting}
        dirty={parseFlag(push.setting?.value) !== push.draft}
        saving={push.save.isPending}
        onSave={() => push.run({ value: push.draft }, "A push-értesítések beállítása mentve.")}
        onReset={() => push.run({ reset: true }, "A push-beállítás visszaállítva.")}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={push.draft}
            onChange={(event) => push.setDraft(event.target.checked)}
          />
          Push-értesítések küldése
        </label>
      </SettingCard>

      <SettingCard
        title="Reggeli feladatlista"
        description="Reggel 8-kor feladatösszesítő; feladatos napokon heti 2–3 kisorsolt munkanapon 8:30–9:00 között külön Fortune Cookie biztatás."
        icon={<History size={20} />}
        setting={digest.setting}
        dirty={parseFlag(digest.setting?.value) !== digest.draft}
        saving={digest.save.isPending}
        onSave={() => digest.run({ value: digest.draft }, "A reggeli lista beállítása mentve.")}
        onReset={() => digest.run({ reset: true }, "A reggeli lista visszaállítva.")}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={digest.draft}
            onChange={(event) => digest.setDraft(event.target.checked)}
          />
          Reggeli lista küldése
        </label>
      </SettingCard>

      <SettingCard
        title="Vezető"
        description="Ő látja az aktivitási riportokat, és ő kapja a „csak a vezetőnek” értesítéseket."
        icon={<ShieldCheck size={20} />}
        setting={boss.setting}
        dirty={(boss.setting?.value ?? "") !== boss.draft}
        saving={boss.save.isPending}
        onSave={() => boss.run({ value: boss.draft }, "A vezető kijelölése mentve.")}
        onReset={() => boss.run({ reset: true }, "A vezető visszaállítva az alapértékre.")}
      >
        <label className="field">
          <span className="field-label">Vezető munkatárs</span>
          <select
            className="select"
            value={boss.draft}
            onChange={(event) => boss.setDraft(event.target.value)}
          >
            {(users.data?.users ?? [])
              .filter((user) => user.active || user.id === boss.draft)
              .map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                  {user.active ? "" : " (inaktív)"}
                </option>
              ))}
          </select>
        </label>
      </SettingCard>
    </div>
  );
}

// --- E-mail aliasok -----------------------------------------------------------------------------

interface AliasRow {
  /** Csak a lista kulcsa (a szerkesztés közben változó e-mail-cím nem lehet kulcs). */
  rowId: string;
  email: string;
  userId: string;
}

const parseAliases = (value: string | undefined): AliasRow[] =>
  Object.entries(parseObject(value)).map(([email, userId]) => ({
    rowId: `alias-${email}`,
    email,
    userId: String(userId),
  }));
const aliasValue = (rows: AliasRow[]) =>
  Object.fromEntries(
    rows.filter((row) => row.email.trim()).map((row) => [row.email.trim(), row.userId]),
  );

function AliasesTab() {
  const { settings, setting, draft, setDraft, save, run } = useSettingDraft(
    "CRM_EMAIL_ALIASES",
    parseAliases,
  );
  const users = useAdminUsers();
  if (settings.isLoading) return <LoadingPage label="Beállítások betöltése…" />;
  if (settings.error)
    return <ErrorPanel error={settings.error} onRetry={() => settings.refetch()} />;

  const active = (users.data?.users ?? []).filter((user) => user.active);
  const value = aliasValue(draft);
  const dirty = JSON.stringify(aliasValue(parseAliases(setting?.value))) !== JSON.stringify(value);
  const update = (index: number, patch: Partial<AliasRow>) =>
    setDraft((rows) => rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));

  return (
    <SettingCard
      title="E-mail aliasok"
      description="További Google-fiókok, amelyekkel egy munkatárs beléphet (például magán Gmail-cím)."
      icon={<AtSign size={20} />}
      setting={setting}
      dirty={dirty}
      saving={save.isPending}
      onSave={() => run({ value }, "Az e-mail aliasok mentve.")}
      onReset={() => run({ reset: true }, "Az e-mail aliasok visszaállítva.")}
    >
      {draft.length ? (
        <ul className="alias-list">
          {draft.map((row, index) => (
            <li key={row.rowId} className="alias-row">
              <input
                className="input"
                type="email"
                value={row.email}
                onChange={(event) => update(index, { email: event.target.value })}
                placeholder="nev@gmail.com"
                aria-label="E-mail-cím"
              />
              <span className="muted" aria-hidden="true">
                →
              </span>
              <select
                className="select"
                value={row.userId}
                onChange={(event) => update(index, { userId: event.target.value })}
                aria-label="Munkatárs"
              >
                {active.some((user) => user.id === row.userId) ? null : (
                  <option value={row.userId}>Ismeretlen vagy inaktív: {row.userId}</option>
                )}
                {active.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                aria-label={`${row.email || "Új sor"} törlése`}
                onClick={() => setDraft((rows) => rows.filter((_, at) => at !== index))}
              >
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nincs alias; mindenki a felhasználói e-mail-címével lép be.</p>
      )}
      <button
        type="button"
        className="btn btn-sm"
        disabled={!active.length}
        onClick={() =>
          setDraft((rows) => [
            ...rows,
            { rowId: `new-${crypto.randomUUID()}`, email: "", userId: active[0]?.id ?? "" },
          ])
        }
      >
        <Plus size={14} /> Alias hozzáadása
      </button>
    </SettingCard>
  );
}

// --- Napló ---------------------------------------------------------------------------------------

const ACTION_LABEL: Record<string, string> = {
  user_create: "Új munkatárs",
  user_update: "Munkatárs módosítva",
  user_activate: "Aktiválás",
  user_deactivate: "Inaktiválás",
  setting_update: "Beállítás módosítva",
  setting_reset: "Beállítás visszaállítva",
};

const FIELD_LABEL: Record<string, string> = {
  name: "Név",
  email: "E-mail",
  role: "Szerepkör",
  active: "Aktív",
  canViewAll: "Mindent lát",
  canReassign: "Átadhat",
  officialPhone: "Hivatalos telefon",
  senderEmail: "Céges feladói e-mail",
};

function fieldValue(value: unknown): string {
  if (value === true) return "igen";
  if (value === false) return "nem";
  if (value === null || value === undefined || value === "") return "–";
  if (value === "admin" || value === "sales") return ROLE_LABEL[value] ?? String(value);
  return String(value);
}

/** Mezőnkénti változások ({ mező: { before, after } }), ha a napló-bejegyzés ilyen. */
function fieldChanges(details: Record<string, unknown>) {
  const entries = Object.entries(details).filter(
    ([, value]) => value && typeof value === "object" && "before" in value && "after" in value,
  ) as [string, { before: unknown; after: unknown }][];
  return entries.length === Object.keys(details).length && entries.length ? entries : null;
}

/** JSON-beállítás laposítása útvonalakra (pl. `fresh_meat.userIds` → érték), az eltérések kereséséhez. */
function flatten(value: unknown, prefix = "", out: Record<string, string> = {}) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value))
      flatten(inner, prefix ? `${prefix}.${key}` : key, out);
  } else
    out[prefix || "érték"] = Array.isArray(value) ? value.join(", ") || "–" : fieldValue(value);
  return out;
}

function parseMaybe(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Beállítás-változás: a ténylegesen eltérő útvonalak régi és új értéke. */
function settingChanges(details: Record<string, unknown>) {
  if (!("before" in details) && !("after" in details)) return null;
  const before = flatten(parseMaybe(details.before));
  const after = flatten(parseMaybe(details.after));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((path) => before[path] !== after[path])
    .map((path) => [path, { before: before[path] ?? "–", after: after[path] ?? "–" }] as const);
}

function formatDetail(value: unknown): string {
  if (typeof value === "string") {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value || "–";
    }
  }
  return JSON.stringify(value, null, 2);
}

function LogTab() {
  const [type, setType] = useState("");
  const events = useAdminEvents(type);
  const toast = useToast();
  const [open, setOpen] = useState<number | null>(null);
  const items = events.data?.pages.flatMap((page) => page.events) ?? [];

  const exportCsv = async () => {
    try {
      const { blob, fileName } = await downloadAdminEvents(type);
      saveBlob(blob, fileName);
    } catch (cause) {
      toast(failMessage(cause), "error");
    }
  };

  return (
    <section className="stack" aria-label="Admin napló">
      <div className="card filter-card">
        <fieldset className="segmented">
          <legend className="sr-only">Napló szűrése</legend>
          {(
            [
              ["", "Mind"],
              ["user", "Munkatársak"],
              ["setting", "Beállítások"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value || "all"}
              type="button"
              aria-pressed={type === value}
              onClick={() => setType(value)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <div className="filters">
          <button type="button" className="btn" onClick={() => void exportCsv()}>
            <Download size={15} /> CSV export
          </button>
        </div>
      </div>

      {events.isLoading ? <LoadingPage label="Napló betöltése…" /> : null}
      {events.error ? (
        events.error instanceof ApiError && events.error.status === 403 ? (
          <p className="notice notice-warn">A napló csak adminisztrátornak érhető el.</p>
        ) : (
          <ErrorPanel error={events.error} onRetry={() => events.refetch()} />
        )
      ) : null}

      {items.length ? (
        <ol className="card admin-log">
          {items.map((event: AdminEvent) => (
            <li key={event.id}>
              <button
                type="button"
                className="admin-log-row"
                aria-expanded={open === event.id}
                onClick={() => setOpen(open === event.id ? null : event.id)}
              >
                <span
                  className={
                    event.targetType === "setting" ? "chip chip-gold" : "chip chip-neutral"
                  }
                >
                  {ACTION_LABEL[event.action] ?? event.action}
                </span>
                <span className="grow">
                  <b>{event.summary}</b>
                  <small className="cell-sub">
                    {event.actorName} · {dateTime(event.createdAt)}
                  </small>
                </span>
              </button>
              {open === event.id ? (
                <div className="admin-log-details">
                  {fieldChanges(event.details) ? (
                    <table className="table change-table">
                      <thead>
                        <tr>
                          <th scope="col">Mező</th>
                          <th scope="col">Előtte</th>
                          <th scope="col">Utána</th>
                        </tr>
                      </thead>
                      <tbody>
                        {fieldChanges(event.details)?.map(([field, change]) => (
                          <tr key={field}>
                            <td>{FIELD_LABEL[field] ?? field}</td>
                            <td>{fieldValue(change.before)}</td>
                            <td>
                              <b>{fieldValue(change.after)}</b>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : settingChanges(event.details) ? (
                    <>
                      <table className="table change-table">
                        <thead>
                          <tr>
                            <th scope="col">Beállítás</th>
                            <th scope="col">Előtte</th>
                            <th scope="col">Utána</th>
                          </tr>
                        </thead>
                        <tbody>
                          {settingChanges(event.details)?.map(([path, change]) => (
                            <tr key={path}>
                              <td>
                                <code>{path}</code>
                              </td>
                              <td>{change.before}</td>
                              <td>
                                <b>{change.after}</b>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <details className="raw-diff">
                        <summary>Teljes érték</summary>
                        <div className="diff-grid">
                          <div>
                            <span className="field-label">Előtte</span>
                            <pre>{formatDetail(event.details.before)}</pre>
                          </div>
                          <div>
                            <span className="field-label">Utána</span>
                            <pre>{formatDetail(event.details.after)}</pre>
                          </div>
                        </div>
                      </details>
                    </>
                  ) : (
                    <pre>{JSON.stringify(event.details, null, 2)}</pre>
                  )}
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      ) : !events.isLoading && !events.error ? (
        <div className="card">
          <EmptyState icon={<History size={22} className="muted" />} title="Még nincs bejegyzés">
            A munkatársak és a rendszerbeállítások módosításai itt jelennek meg.
          </EmptyState>
        </div>
      ) : null}

      {events.hasNextPage ? (
        <button
          type="button"
          className="btn"
          disabled={events.isFetchingNextPage}
          onClick={() => void events.fetchNextPage()}
        >
          {events.isFetchingNextPage ? "Betöltés…" : "Korábbi bejegyzések"}
        </button>
      ) : null}
    </section>
  );
}
