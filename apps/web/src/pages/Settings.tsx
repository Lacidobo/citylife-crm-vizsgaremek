import {
  BellRing,
  CalendarDays,
  Camera,
  ChevronRight,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useCrm, useNotificationAction, useNotifications, useProfileAction } from "../api/crm";
import type { Viewer } from "../api/types";
import { Avatar } from "../components/Avatar";
import { useToast } from "../components/Toast";
import { prepareAvatar } from "../lib/avatar-image";
import { ROLE_LABEL } from "../lib/format";
import {
  currentPushSubscription,
  pushSupported,
  subscribePush,
  unsubscribePush,
} from "../lib/push";
import { isStandaloneApp, needsHomeScreenForPush } from "../lib/pwa";

export function Settings() {
  const { data } = useCrm();
  if (!data) return null;
  const { viewer } = data;
  const admin = viewer.role === "admin";

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Iroda</p>
          <h1>Beállítások</h1>
          <p>Profilkép, saját adatok, értesítések és push-eszközök.</p>
        </div>
        <span className="chip chip-gold">
          <ShieldCheck size={14} /> {ROLE_LABEL[viewer.role]}
        </span>
      </div>

      <div className="settings-grid">
        <ProfileSettings viewer={viewer} />

        <NotificationsSettings canManage={admin} />
      </div>

      {admin ? (
        <Link to="/admin" className="card card-pad admin-link">
          <span className="stat-icon gold" aria-hidden="true">
            <ShieldCheck size={20} />
          </span>
          <span className="grow">
            <b>Adminisztráció</b>
            <small className="muted">
              Munkatársak és jogosultságok, funkciókapcsolók, rendszerbeállítások és admin napló.
            </small>
          </span>
          <ChevronRight size={18} className="muted" />
        </Link>
      ) : null}
    </>
  );
}

function ProfileSettings({ viewer }: { viewer: Viewer }) {
  const profile = useProfileAction();
  const toast = useToast();
  const fileInput = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState(viewer.officialPhone);
  const [phoneError, setPhoneError] = useState("");
  const [uploading, setUploading] = useState(false);
  const phoneChanged = phone.trim() !== viewer.officialPhone;

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const image = await prepareAvatar(file);
      await profile.mutateAsync({ kind: "avatar", image });
      toast("A profilkép frissült.");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "A kép feltöltése nem sikerült.", "error");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const removeImage = () =>
    profile.mutate(
      { kind: "avatar", image: null },
      {
        onSuccess: () => toast("A profilkép törölve, a monogram látszik helyette."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A törlés nem sikerült.", "error"),
      },
    );

  const savePhone = () => {
    setPhoneError("");
    profile.mutate(
      { kind: "phone", officialPhone: phone.trim() },
      {
        onSuccess: () => toast("A hivatalos telefonszám mentve."),
        onError: (cause) =>
          setPhoneError(cause instanceof Error ? cause.message : "A mentés nem sikerült."),
      },
    );
  };

  return (
    <section className="card card-pad stack" aria-labelledby="profil">
      <h2 id="profil" className="sr-only">
        Profil
      </h2>
      <div className="profile-head">
        <Avatar name={viewer.name} src={viewer.avatarUrl} size="xl" />
        <div className="grow">
          <b className="profile-name">{viewer.name}</b>
          <small>{viewer.email || "Nincs e-mail-cím"}</small>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-sm"
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
            >
              <Camera size={14} />{" "}
              {uploading ? "Feltöltés…" : viewer.avatarUrl ? "Kép cseréje" : "Profilkép feltöltése"}
            </button>
            {viewer.avatarUrl ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={profile.isPending}
                onClick={removeImage}
              >
                <Trash2 size={14} /> Eltávolítás
              </button>
            ) : null}
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic"
              hidden
              onChange={(event) => pickImage(event.target.files?.[0])}
            />
          </div>
          <span className="field-hint">
            A kollégák a csapatlistákon és az ügyfeleidnél látják. Négyzetesre vágjuk középről.
          </span>
        </div>
      </div>

      <label className="field">
        <span className="field-label">Hivatalos telefonszám</span>
        <div className="row-wrap">
          <input
            className="input grow"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+36 30 123 4567"
            inputMode="tel"
            aria-invalid={phoneError ? true : undefined}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!phoneChanged || profile.isPending}
            onClick={savePhone}
          >
            Mentés
          </button>
        </div>
        <span className={phoneError ? "field-error" : "field-hint"}>
          {phoneError || "Ez kerül az ajánlati PDF-ekbe kapcsolattartói számként."}
        </span>
      </label>

      <div className="detail-facts">
        <div>
          <span>Szerepkör</span>
          <b>{ROLE_LABEL[viewer.role]}</b>
        </div>
        <div>
          <span>Ügyfélláthatóság</span>
          <b>{viewer.canViewAll ? "Minden ügyfél" : "Saját ügyfelek"}</b>
        </div>
        <div>
          <span>Átadás</span>
          <b>{viewer.canReassign ? "Engedélyezett" : "Nem engedélyezett"}</b>
        </div>
        <div>
          <span>Belépés</span>
          <b>Google-fiók</b>
        </div>
      </div>
      <Link to="/naptar" className="setting-link">
        <CalendarDays size={16} />
        <span className="grow">Saját naptársablonok (megtekintés, visszahívás)</span>
        <ChevronRight size={16} className="muted" />
      </Link>
      <p className="field-hint">
        A nevet, a szerepkört és a jogosultságokat az adminisztrátor módosíthatja.
      </p>
    </section>
  );
}

function NotificationsSettings({ canManage }: { canManage: boolean }) {
  const { data } = useNotifications();
  const action = useNotificationAction();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState<{
    morningDigest: boolean;
    eventNotifications: boolean;
  } | null>(null);

  // A push eszközönkénti: a böngésző saját feliratkozása számít, nem az, hogy a fióknak van-e valahol.
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [deviceCheck, setDeviceCheck] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a deviceCheck számláló újraolvastatja a böngésző feliratkozását
  useEffect(() => {
    let cancelled = false;
    currentPushSubscription()
      .then((current) => !cancelled && setEndpoint(current?.endpoint ?? ""))
      .catch(() => !cancelled && setEndpoint(""));
    return () => {
      cancelled = true;
    };
  }, [deviceCheck]);
  const deviceOn = !!(data?.pushEnabled && endpoint && data.pushEndpoints?.includes(endpoint));

  const morningDigest = prefs?.morningDigest ?? data?.morningDigest ?? true;
  const eventNotifications = prefs?.eventNotifications ?? data?.eventNotifications ?? true;

  if (!data) return <section className="card card-pad stack">Értesítések betöltése…</section>;

  const togglePush = async () => {
    setBusy(true);
    try {
      if (deviceOn) {
        // Előbb a szerver, csak utána a böngésző: hiba esetén a két oldal nem csúszik szét.
        const current = await currentPushSubscription();
        if (!current) {
          toast("Ezen az eszközön nincs push-feliratkozás.", "error");
          return;
        }
        await action.mutateAsync({ action: "unsubscribe", endpoint: current.endpoint });
        await unsubscribePush();
        toast("A push-értesítések kikapcsolva ezen az eszközön.");
      } else {
        if (!data.pushConfigured) {
          toast("A szerveren a push szolgáltatás még nincs beállítva.", "error");
          return;
        }
        const subscription = await subscribePush(data.publicKey);
        await action.mutateAsync({ action: "subscribe", subscription });
        toast("A push-értesítések bekapcsolva ezen az eszközön.");
      }
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "A push beállítása nem sikerült.", "error");
    } finally {
      setBusy(false);
      setDeviceCheck((value) => value + 1);
    }
  };

  const savePrefs = (next: { morningDigest: boolean; eventNotifications: boolean }) => {
    setPrefs(next);
    action.mutate(
      { action: "preferences", ...next },
      {
        onSuccess: () => toast("Az értesítési beállítások mentve."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A mentés nem sikerült.", "error"),
      },
    );
  };

  const testPush = () => {
    action.mutate(
      { action: "test_push" },
      {
        onSuccess: (result) =>
          result.sent === false
            ? toast(
                "A próba nem ment ki: nincs bekapcsolt push-eszköz, vagy a szolgáltató elutasította.",
                "error",
              )
            : toast("A próbaértesítést elküldtük."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A próbaértesítés nem sikerült.", "error"),
      },
    );
  };

  return (
    <section className="card card-pad stack" aria-labelledby="ertesitesek">
      <div className="section-head">
        <h2 id="ertesitesek">
          <BellRing size={18} /> Értesítések
        </h2>
        <span className={deviceOn ? "chip chip-ok" : "chip chip-neutral"}>
          {deviceOn ? "Bekapcsolva" : "Kikapcsolva"}
        </span>
      </div>

      <div className="setting-row">
        <div>
          <b>Push-értesítések ezen az eszközön</b>
          <p className="muted">
            Új ügyfél, megtekintés és esedékes utánkövetés esetén értesítés a telefonon vagy a
            böngészőben.{" "}
            {pushSupported() || needsHomeScreenForPush()
              ? ""
              : "Ez a böngésző nem támogatja a push-t."}
          </p>
          {needsHomeScreenForPush() ? (
            <p className="notice notice-warn">
              iPhone-on előbb tedd ki a CRM-et a Főképernyőre (Megosztás → Főképernyőhöz adás), majd
              onnan nyisd meg, és itt engedélyezd az értesítéseket.
            </p>
          ) : null}
          {isStandaloneApp() ? (
            <p className="field-hint">
              Az alkalmazás újratelepítése vagy ikoncseréje után ezen a készüléken újra össze kell
              kapcsolni a push értesítéseket.
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className={deviceOn ? "btn" : "btn btn-primary"}
          disabled={busy || !data.pushConfigured}
          onClick={togglePush}
          title={
            !data.pushConfigured
              ? "A szerveren a push szolgáltatás még nincs beállítva."
              : undefined
          }
        >
          <Smartphone size={15} /> {busy ? "Beállítás…" : deviceOn ? "Kikapcsolás" : "Bekapcsolás"}
        </button>
      </div>

      {data.pushConfigured ? (
        <div className="row-wrap">
          <button type="button" className="btn btn-sm" onClick={testPush}>
            <Send size={14} /> Próbaértesítés
          </button>
          <span className="field-hint">
            A próba a bejelentkezett felhasználónak megy; az engedélyt a böngésző kéri.
          </span>
        </div>
      ) : (
        <p className="notice notice-warn">
          <span>
            A push-értesítések most nincsenek bekapcsolva.{" "}
            {canManage ? (
              <>
                Bekapcsolás: <Link to="/admin?tab=system">Adminisztráció → Rendszer</Link> (a
                szerveren a VAPID-kulcsoknak is beállítva kell lenniük).
              </>
            ) : (
              "Kérd az adminisztrátort, hogy kapcsolja be."
            )}
          </span>
        </p>
      )}

      <div className="divider" />

      <fieldset className="stack" disabled={!canManage}>
        <legend className="field-label">Értesítési tartalom</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={morningDigest}
            onChange={(event) =>
              savePrefs({ morningDigest: event.target.checked, eventNotifications })
            }
          />
          Reggeli összefoglaló a napi feladatokról
        </label>
        {!data.digestEnabled ? (
          <p className="field-hint">
            A reggeli összefoglaló most az egész irodában ki van kapcsolva, így senkinek nem megy
            ki.{" "}
            {canManage ? (
              <Link to="/admin?tab=system">Bekapcsolás: Adminisztráció → Rendszer</Link>
            ) : null}
          </p>
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={eventNotifications}
            onChange={(event) =>
              savePrefs({ morningDigest, eventNotifications: event.target.checked })
            }
          />
          Eseményértesítések (új ügyfél, megtekintés, utánkövetés)
        </label>
        {!canManage ? (
          <p className="field-hint">
            Ezek céges értesítések: a tartalmukat az adminisztrátor állítja be. A saját eszközödön a
            push fent bármikor kikapcsolható.
          </p>
        ) : null}
      </fieldset>
    </section>
  );
}
