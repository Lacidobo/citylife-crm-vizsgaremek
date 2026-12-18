import { collapse as u } from './statement-pure.mjs';
function _(e) {
  try {
    let t = new URL(String(e ?? ``).trim());
    return t.protocol === `https:` || t.protocol === `http:`
      ? t.href.slice(0, 1600)
      : ``;
  } catch {
    return ``;
  }
}
function v(e) {
  let t = u(e, 40);
  return new Set([`city_life`, `private`, `competitor`]).has(t) ? t : ``;
}
function y(e) {
  let t = Number(e.sourceMatchId);
  return {
    name: u(e.name, 240),
    address: u(e.address, 360),
    identifier: u(e.identifier, 120),
    url: _(e.url),
    reference: u(e.reference, 160),
    sourceMatchId: Number.isInteger(t) && t > 0 ? t : null,
    sourceCategory: v(e.sourceCategory),
    previewObjectKey: u(e.previewObjectKey, 600),
    previewCapturedAt: u(e.previewCapturedAt, 40),
  };
}
function b(e) {
  if (typeof e == `string`) {
    let t = u(e, 240);
    return t ? y({ name: t }) : null;
  }
  if (!e || typeof e != `object`) return null;
  let t = y(e);
  return t.name ? t : null;
}
function x(e) {
  if (typeof e == `string`) return y({ name: e });
  if (!e || typeof e != `object`) return null;
  let t = e;
  return { ...y(t), url: u(t.url, 1600) };
}
function S(e) {
  let t = b(e);
  if (!t) return null;
  let n = e;
  return {
    ...t,
    previewObjectKey: ``,
    previewDataUrl:
      typeof n.previewDataUrl == `string` ? n.previewDataUrl.trim() : ``,
  };
}
function C(e) {
  let t = e.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/i);
  if (!t || t[2].length > 35e5) return null;
  try {
    let e = atob(t[2]);
    if (!e.length || e.length > 25e5) return null;
    let n = new Uint8Array(e.length);
    for (let t = 0; t < e.length; t += 1) n[t] = e.charCodeAt(t);
    let r = t[1].toLowerCase();
    return {
      bytes: n,
      contentType: `image/${r}`,
      extension: r === `jpeg` ? `jpg` : r,
    };
  } catch {
    return null;
  }
}
function w(e) {
  try {
    let t = JSON.parse(e);
    return Array.isArray(t) ? t.map(x).filter((e) => !!e) : [];
  } catch {
    return [];
  }
}
function T(e) {
  let t = Math.floor(Number(e));
  return Number.isInteger(t) ? Math.max(1, Math.min(4, t)) : 1;
}
function E(e, t = w(e.projectsJson)) {
  return {
    id: e.id,
    documentId: e.status === `draft` ? `` : e.documentId,
    leadId: e.leadId,
    standalone: e.standalone,
    status: e.status,
    draftStep: e.draftStep,
    customerName: e.customerName,
    customerAddress: e.customerAddress,
    customerPhone: e.customerPhone,
    customerEmail: e.customerEmail,
    salespersonName: e.salespersonName,
    projects: t,
    fileName: e.status === `draft` ? `` : e.fileName,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt || e.createdAt,
  };
}
export { _ as httpUrl, v as sourceCategory, y as projectBase, b as projectFromAny, x as projectDraft, S as projectFinal, C as parsePreview, w as parseProjects, T as clampStep, E as toDto };
