import { AlertTriangle, LogIn, LogOut, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { ApiError } from "../api/client";

export function LoadingPage({ label = "Betöltés…" }: { label?: string }) {
  return (
    <div className="page" role="status" aria-busy="true" aria-label={label}>
      <div className="skeleton" style={{ height: 34, width: 260 }} />
      <div className="stats">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="skeleton" style={{ height: 92 }} />
        ))}
      </div>
      <div className="skeleton" style={{ height: 320 }} />
    </div>
  );
}

export function ErrorPanel({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : "A kapcsolat a szerverrel nem sikerült.";
  return (
    <div className="page">
      <div className="card card-pad error-state">
        <span className="stat-icon red" aria-hidden="true">
          <AlertTriangle size={22} />
        </span>
        <div>
          <h1>Nem sikerült betölteni az adatokat</h1>
          <p className="muted">{message}</p>
        </div>
        {onRetry ? (
          <button type="button" className="btn" onClick={onRetry}>
            <RefreshCw size={16} /> Újrapróbálás
          </button>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Belépőképernyő a régi CRM arculatával: lejárt munkamenetnél (401) újra Google-belépés, aktív Access-
 * fiók, de CRM-hozzáférés nélkül (403) a kilépés / másik fiók választása.
 */
export function AuthGate({ error }: { error: unknown }) {
  const status = error instanceof ApiError ? error.status : 0;
  const noAccess = status === 403;
  return (
    <main className="login">
      <section className="login-brand">
        <div className="login-logo">
          <img src="/city-life-logo.png" alt="" width={72} height={72} />
          <span>CITY LIFE</span>
        </div>
        <div className="login-brand-content">
          <p className="login-eyebrow">City Life · Ügyfélfolyamat</p>
          <h1>
            Az ingatlanok mögött
            <br />
            MI vagyunk.
          </h1>
          <p className="login-intro">
            Ügyfelek, ingatlanok és a következő lépés.
            <br />A csapat közös munkája egy helyen.
          </p>
          <img
            className="login-team"
            src="/login-team.jpg"
            alt="A City Life Ingatlaniroda csapata"
            width={1200}
            height={593}
          />
        </div>
        <footer>CITY LIFE INGATLANIRODA</footer>
      </section>
      <section className="login-form">
        <div className="login-form-inner">
          <div className="login-line" />
          <p className="login-eyebrow">City Life Ügyfélfolyamat</p>
          {noAccess ? (
            <>
              <h2>Ehhez a fiókhoz nincs hozzáférés</h2>
              <p className="login-description">
                {error instanceof ApiError && error.message
                  ? error.message
                  : "Ehhez a CRM rendszerhez nincs aktív hozzáférésed."}
              </p>
              <a className="login-google" href="/cdn-cgi/access/logout">
                <LogOut size={20} /> Kilépés és belépés másik fiókkal
              </a>
            </>
          ) : (
            <>
              <h2>Üdvözlünk újra!</h2>
              <p className="login-description">
                Lépj be a Google-fiókoddal,
                <br />
                és folytasd ott, ahol abbahagytad.
              </p>
              <a className="login-google" href="/auth/enter">
                <LogIn size={20} /> Belépés Google-fiókkal
              </a>
            </>
          )}
          <p className="login-help">
            A CRM-ben engedélyezett Gmail- vagy city-life.hu-fiókodat használd.
          </p>
          <button type="button" className="btn btn-ghost" onClick={() => window.location.reload()}>
            <RefreshCw size={16} /> Újrapróbálás
          </button>
        </div>
      </section>
    </main>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon}
      <strong>{title}</strong>
      {children ? <span>{children}</span> : null}
    </div>
  );
}
