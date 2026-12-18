import { Compass } from "lucide-react";
import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <div className="card card-pad placeholder">
      <span className="stat-icon gold" aria-hidden="true">
        <Compass size={24} />
      </span>
      <div>
        <p className="eyebrow">404</p>
        <h1>Ez az oldal nem található</h1>
        <p className="muted">Lehet, hogy elírás történt, vagy az oldal még nem készült el.</p>
      </div>
      <Link className="btn btn-primary" to="/">
        Vissza az irányítópultra
      </Link>
    </div>
  );
}
