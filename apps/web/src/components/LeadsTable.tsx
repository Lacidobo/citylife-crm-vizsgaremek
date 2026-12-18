import { CalendarClock, ChevronRight, Phone, Search as SearchIcon } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import type { Lead } from "../api/types";
import {
  isOverdue,
  relativeTime,
  searchSummary,
  shortDate,
  telHref,
  todayKey,
} from "../lib/format";
import { Avatar, StatusChip } from "./Avatar";
import { EmptyState } from "./PageState";

interface LeadsTableProps {
  leads: Lead[];
  showOwner?: boolean;
  compact?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
}

export function LeadsTable({
  leads,
  showOwner = true,
  compact = false,
  emptyTitle = "Nincs a szűrésnek megfelelő ügyfél",
  emptyHint = "Módosítsd a keresést vagy a szűrőket.",
}: LeadsTableProps) {
  const navigate = useNavigate();
  const today = todayKey();

  if (!leads.length) {
    return (
      <EmptyState icon={<SearchIcon size={22} className="muted" />} title={emptyTitle}>
        {emptyHint}
      </EmptyState>
    );
  }

  const open = (lead: Lead) => navigate(`/ugyfelek/${lead.id}`);

  return (
    <>
      <div className={`table-wrap desktop-only${compact ? " compact" : ""}`}>
        <table className="table lead-table">
          <thead>
            <tr>
              <th scope="col">Ügyfél</th>
              {compact ? null : <th scope="col">Keresés</th>}
              <th scope="col">Állapot</th>
              {showOwner ? <th scope="col">Felelős</th> : null}
              <th scope="col">Következő lépés</th>
              {compact ? null : <th scope="col">Frissítve</th>}
              <th scope="col" aria-label="Megnyitás" />
            </tr>
          </thead>
          <tbody>
            {leads.map((lead) => {
              const overdue = isOverdue(lead, today);
              return (
                <tr key={lead.id} onClick={() => open(lead)}>
                  <td>
                    <div className="cell-person">
                      <Avatar name={lead.name} />
                      <div>
                        <Link
                          className="row-link"
                          to={`/ugyfelek/${lead.id}`}
                          onClick={(event) => event.stopPropagation()}
                        >
                          {lead.name}
                        </Link>
                        {lead.customerRole && lead.customerRole !== "buyer" ? (
                          <span className="chip chip-gold chip-xs">
                            {lead.customerRole === "both" ? "Eladó + vevő" : "Eladó"}
                          </span>
                        ) : null}
                        <small>{lead.phone || lead.email || "Nincs elérhetőség"}</small>
                      </div>
                    </div>
                  </td>
                  {compact ? null : (
                    <td>
                      <span className="cell-sub truncate">{searchSummary(lead)}</span>
                    </td>
                  )}
                  <td>
                    <StatusChip status={lead.status} />
                  </td>
                  {showOwner ? (
                    <td>
                      <span className="cell-owner">
                        <Avatar name={lead.ownerName} />
                        {lead.ownerName}
                      </span>
                    </td>
                  ) : null}
                  <td>
                    {lead.nextFollowUpAt ? (
                      <span className={overdue ? "followup overdue" : "followup"}>
                        <CalendarClock size={14} />
                        <b>
                          {overdue ? "Lejárt: " : ""}
                          {shortDate(lead.nextFollowUpAt)}
                        </b>
                        {lead.nextFollowUpNote ? (
                          <small className="cell-sub truncate">{lead.nextFollowUpNote}</small>
                        ) : null}
                      </span>
                    ) : (
                      <span className="cell-sub">–</span>
                    )}
                  </td>
                  {compact ? null : (
                    <td>
                      <span className="cell-sub" title={lead.updatedAt}>
                        {relativeTime(lead.updatedAt)}
                      </span>
                    </td>
                  )}
                  <td className="row-chevron" aria-hidden="true">
                    <ChevronRight size={16} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="lead-cards">
        {leads.map((lead) => (
          <article key={lead.id} className="lead-card">
            <Link className="lead-card-main" to={`/ugyfelek/${lead.id}`}>
              <div className="row">
                <Avatar name={lead.name} />
                <div className="grow">
                  <b>{lead.name}</b>
                  {lead.customerRole && lead.customerRole !== "buyer" ? (
                    <span className="chip chip-gold chip-xs">
                      {lead.customerRole === "both" ? "Eladó + vevő" : "Eladó"}
                    </span>
                  ) : null}
                  <small className="cell-sub">
                    {lead.phone || lead.email || "Nincs elérhetőség"}
                  </small>
                </div>
                <StatusChip status={lead.status} />
              </div>
              <span className="cell-sub">{searchSummary(lead)}</span>
            </Link>
            <div className="row-wrap">
              {showOwner ? <span className="chip chip-neutral">{lead.ownerName}</span> : null}
              {lead.nextFollowUpAt ? (
                <span className={isOverdue(lead, today) ? "followup overdue" : "followup"}>
                  <CalendarClock size={14} /> {shortDate(lead.nextFollowUpAt)}
                </span>
              ) : null}
              {lead.phone ? (
                <a className="btn btn-sm btn-ghost" href={telHref(lead.phone)}>
                  <Phone size={14} /> Hívás
                </a>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
