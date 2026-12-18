import { DomainError } from "./errors";
import { fold } from "./text";
import { budapestInstant } from "./viewing-sms";

export interface Partner {
  id: number;
  name: string;
  company: string;
  phone: string;
  email: string;
  city: string;
  area: string;
  categories: string[];
  tags: string[];
  createdById: string;
  createdByName: string;
  shared: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface PartnerNote {
  id: number;
  partnerId: number;
  actorId: string;
  actorName: string;
  body: string;
  createdAt: string;
  editedAt: string;
  revision: number;
  origin: "manual";
}
export interface WorkItem {
  id: number;
  type: "task" | "event";
  partnerId: number | null;
  partnerName: string;
  customerEvent?: boolean;
  customerLeadId?: number | null;
  title: string;
  notes: string;
  dueDate: string;
  dueTime?: string;
  startAt: string;
  localStart: string;
  duration: number;
  location: string;
  eventType: string;
  status: string;
  revision: number;
}
export const PARTNER_EVENT_TYPES = {
  meeting: "Találkozó",
  phone: "Telefonos egyeztetés",
  deadline: "Határidő",
  other: "Egyéb",
} as const;
export function partnerText(value: unknown, max = 300): string {
  if (typeof value !== "string" || value.length > max)
    throw new DomainError(400, `A szöveg legfeljebb ${max} karakter lehet.`);
  return value.trim();
}
export function taskDeadline(
  input: Record<string, unknown>,
  current?: { dueDate: string; dueTime: string; dueAt: string },
) {
  const dueDate = partnerText(input.dueDate ?? "", 10);
  if (
    dueDate &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !Number.isFinite(Date.parse(dueDate)) ||
      new Date(dueDate).toISOString().slice(0, 10) !== dueDate)
  )
    throw new DomainError(400, "Hibás határidő.");
  const dueTime = partnerText(input.dueTime ?? (dueDate ? (current?.dueTime ?? "") : ""), 5);
  if (dueTime && (!dueDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dueTime)))
    throw new DomainError(400, "Az időponthoz érvényes napot és óra–percet adj meg.");
  const unchanged =
    current?.dueDate === dueDate &&
    current?.dueTime === dueTime &&
    current.dueAt &&
    !input.occurrence;
  const dueAt = dueTime
    ? unchanged
      ? current!.dueAt
      : budapestInstant(`${dueDate}T${dueTime}`, String(input.occurrence ?? ""))
    : "";
  return { dueDate, dueTime, dueAt };
}
export function partnerLabels(value: unknown): string[] {
  if (!Array.isArray(value) || JSON.stringify(value).length > 20_000)
    throw new DomainError(400, "Hibás kategória- vagy címkelista.");
  const labels = value.map((v) => partnerText(v, 80)).filter(Boolean);
  return labels.filter((v, i) => labels.findIndex((x) => fold(x) === fold(v)) === i);
}
export function partnerFields(body: Record<string, unknown>) {
  const name = partnerText(body.name, 160);
  if (!name) throw new DomainError(400, "A partner neve kötelező.");
  const company = partnerText(body.company ?? "", 200),
    phone = partnerText(body.phone ?? "", 40);
  const email = partnerText(body.email ?? "", 200).toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new DomainError(400, "Hibás e-mail-cím.");
  if (phone && !/^[+()\d\s./-]{5,40}$/.test(phone))
    throw new DomainError(400, "Hibás telefonszám.");
  const city = partnerText(body.city ?? "", 200),
    area = partnerText(body.area ?? "", 500);
  const categories = partnerLabels(body.categories ?? []),
    tags = partnerLabels(body.tags ?? []);
  return {
    name,
    company,
    phone,
    email,
    city,
    area,
    categories,
    tags,
    searchText: fold([name, company, phone, email, city, area, ...categories, ...tags].join(" ")),
  };
}
