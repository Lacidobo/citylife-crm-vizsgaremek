import { useState } from "react";
import {
  initials,
  MATCH_STATUS_LABEL,
  MATCH_STATUS_TONE,
  STATUS_LABEL,
  STATUS_TONE,
} from "../lib/format";

const PALETTE = ["", "avatar-blue", "avatar-green", "avatar-gold", "avatar-clay"];

/** Profilkép, ha van (`src`); különben, vagy ha a kép nem tölthető be, monogram. A szín a névből jön. */
export function Avatar({
  name,
  src = "",
  size = "md",
  className = "",
}: {
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const [failed, setFailed] = useState("");
  const hash = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const sizeClass =
    size === "sm" ? " avatar-sm" : size === "lg" ? " avatar-lg" : size === "xl" ? " avatar-xl" : "";
  const showImage = !!src && failed !== src;
  return (
    <span
      className={`avatar${sizeClass} ${showImage ? "avatar-photo" : PALETTE[hash % PALETTE.length]} ${className}`}
      aria-hidden="true"
    >
      {showImage ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export function StatusChip({ status }: { status: string }) {
  return (
    <span className={STATUS_TONE[status] ?? "chip chip-neutral"}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function MatchStatusChip({ status }: { status: string }) {
  return (
    <span className={MATCH_STATUS_TONE[status] ?? "chip chip-neutral"}>
      {MATCH_STATUS_LABEL[status] ?? status}
    </span>
  );
}
