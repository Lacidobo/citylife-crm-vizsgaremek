import type { Role } from "@crm/shared";

/** Titkok (wrangler secret / .dev.vars); a `wrangler types` ezeket nem ismeri. */
export interface Secrets {
  FIRECRAWL_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  /** Régi feladói térkép (JSON); az admin által mentett senderEmail elsőbbséget élvez. */
  CRM_MAIL_SENDER_MAP?: string;
  VAPID_SERVER_PUBLIC_KEY?: string;
  VAPID_SERVER_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

/** A wrangler vars literál-típusait (pl. "{}") általános szövegre cseréljük, mert teszt/éles értékük eltér. */
type VarKeys =
  | "ACCESS_TEAM_DOMAIN"
  | "ACCESS_AUDIENCE"
  | "CRM_AUDIT_CONFIG"
  | "CRM_FEATURE_FLAGS"
  | "CRM_PUSH_ENABLED"
  | "CRM_EMAIL_ALIASES"
  | "CRM_AUTH_MODE"
  | "CRM_MORNING_DIGEST"
  | "CRM_BOSS_ID";

export type Bindings = Omit<Env, VarKeys> & Record<VarKeys, string> & Secrets;

/** A bejelentkezett, aktív CRM-felhasználó. */
export interface Viewer {
  isBoss?: boolean;
  id: string;
  name: string;
  email: string;
  role: Role;
  canViewAll: boolean;
  canReassign: boolean;
  officialPhone: string;
  senderEmail?: string;
  /** Saját feltöltött profilkép címe; üres, ha nincs (monogram). */
  avatarUrl: string;
}

export type AppEnv = {
  Bindings: Bindings;
  /** `baseEnv`: a környezet az admin beállítások felülírása előtt (az alapértékekhez). */
  Variables: { requestId: string; viewer: Viewer; baseEnv: Bindings };
};

export const NO_ACCESS_MESSAGE =
  "Ehhez a CRM rendszerhez nincs aktív hozzáférésed. Kérlek, fordulj a City Life Ingatlaniroda rendszergazdájához.";
