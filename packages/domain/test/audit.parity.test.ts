import { describe, expect, it } from "vitest";
import * as audit from "../src/audit";
import { sameOutcome } from "./helpers";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyActivityCsv from "./legacy/audit-activity-csv.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacy from "./legacy/audit-domain.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyEvents from "./legacy/audit-events.mjs";
// @ts-expect-error – régi, típus nélküli modul másolata
import * as legacyLogins from "./legacy/audit-logins.mjs";

const U = "11111111-2222-3333-4444-555555555555";
const V = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("audit: konfiguráció és jogosultság", () => {
  const envs = [
    {},
    { CRM_AUDIT_CONFIG: "nem json" },
    { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: true }) },
    {
      CRM_AUDIT_CONFIG: JSON.stringify({
        enabled: true,
        usage: false,
        logins: true,
        actions: true,
        idleSeconds: 120,
      }),
    },
    { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: true, idleSeconds: 30 }) },
    { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: true, idleSeconds: 601 }) },
    { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: true, idleSeconds: "180" }) },
    { CRM_AUDIT_CONFIG: JSON.stringify({ enabled: false, logins: true }) },
  ];
  it.each(envs.map((e, i) => [i, e]))("auditConfig / requireEnabled #%s", (_i, env) => {
    sameOutcome(legacy.auditConfig, audit.auditConfig, env);
    sameOutcome(legacy.requireEnabled, audit.requireEnabled, env);
  });
  it("requireBoss", () => {
    for (const actor of [{ id: "szilagyi-laszlo" }, { id: "x" }, null, undefined, {}])
      sameOutcome(legacy.requireBoss, audit.requireBoss, actor);
  });
});

describe("audit: dátumok és időszakok", () => {
  it("dayKey: budapesti nap, nyári/téli határ, éjfél", () => {
    for (const ms of [
      0,
      Date.parse("2026-03-29T00:30:00Z"),
      Date.parse("2026-03-29T01:30:00Z"),
      Date.parse("2026-10-24T22:30:00Z"),
      Date.parse("2026-10-24T23:30:00Z"),
      Date.parse("2026-12-31T23:30:00Z"),
    ])
      sameOutcome(legacy.dayKey, audit.dayKey, ms);
  });
  it("dateKey / dateRange / periodKey", () => {
    for (const v of [
      "2026-02-28",
      "2026-02-30",
      "2026-13-01",
      "2026-1-1",
      "",
      null,
      5,
      "2024-02-29",
      "2026-11-02T00:00",
    ])
      sameOutcome(legacy.dateKey, audit.dateKey, v);
    for (const [a, b] of [
      ["2026-11-01", "2026-11-01"],
      ["2026-11-01", "2026-11-05"],
      ["2026-11-05", "2026-11-01"],
      ["2026-01-01", "2026-04-03"],
      ["2026-01-01", "2026-04-04"],
      ["x", "2026-01-01"],
    ])
      sameOutcome(legacy.dateRange, audit.dateRange, a, b);
    for (const day of ["2026-11-02", "2026-11-08", "2026-11-09", "2026-01-01", "2024-02-29"])
      for (const mode of ["day", "week", "month", "x"])
        sameOutcome(legacy.periodKey, audit.periodKey, day, mode);
  });
  it("popcount", () => {
    for (const n of [0, 1, 0b1011, 2 ** 30 - 1, 2 ** 31, -1, 0xffffffff])
      sameOutcome(legacy.popcount, audit.popcount, n);
  });
});

describe("audit: eszköz, süti, hasznos terhelések", () => {
  it("deviceType / sessionCookie", () => {
    for (const ua of [
      "iPhone; CPU",
      "iPad",
      "Android 14",
      "Macintosh; Intel",
      "Windows NT",
      "Linux",
      "",
      null,
      undefined,
    ])
      sameOutcome(legacy.deviceType, audit.deviceType, ua);
    for (const args of [[U], [U, false], ["", true, true], [U, false, true]] as const)
      sameOutcome(legacy.sessionCookie, audit.sessionCookie, ...args);
  });
  it("cookieId: pontosan egy érvényes süti", () => {
    const req = (cookie?: string) =>
      new Request("http://x/", { headers: cookie ? { Cookie: cookie } : {} });
    for (const c of [
      undefined,
      `crm_usage_session=${U}`,
      `a=b; crm_usage_session=${U}`,
      `crm_usage_session=${U}; crm_usage_session=${V}`,
      "crm_usage_session=rossz",
      "crm_usage_session=",
      `x_crm_usage_session=${U}`,
    ])
      sameOutcome(legacy.cookieId, audit.cookieId, req(c));
  });
  it("helloPayload / heartbeatPayload", () => {
    for (const p of [{ deviceId: U, tabId: V }, { deviceId: U }, null, { deviceId: "x", tabId: V }])
      sameOutcome(legacy.helloPayload, audit.helloPayload, p);
    const hb = (over: Record<string, unknown> = {}) => ({
      tabId: U,
      sequence: 5,
      visible: true,
      focused: true,
      interacted: true,
      interactionAgeMs: 1000,
      segments: [{ startAgeMs: 10_000, endAgeMs: 5000 }],
      ...over,
    });
    const cases = [
      hb(),
      hb({ sequence: 0 }),
      hb({ sequence: 2 ** 31 }),
      hb({ sequence: 1.5 }),
      hb({ visible: "igen" }),
      hb({ focused: undefined }),
      hb({ interacted: 1 }),
      hb({ segments: "x" }),
      hb({ segments: Array(9).fill({ startAgeMs: 2, endAgeMs: 1 }) }),
      hb({ segments: [{ startAgeMs: 30_001, endAgeMs: 1 }] }),
      hb({ segments: [{ startAgeMs: 5, endAgeMs: 5 }] }),
      hb({ segments: [{ startAgeMs: 5, endAgeMs: -1 }] }),
      hb({ segments: [null] }),
      hb({ segments: [] }),
      hb({ interactionAgeMs: 600_001 }),
      hb({ interactionAgeMs: -1 }),
      hb({ interacted: false, interactionAgeMs: 999999 }),
      null,
      hb({ tabId: "x" }),
    ];
    for (const c of cases) sameOutcome(legacy.heartbeatPayload, audit.heartbeatPayload, c);
  });
});

describe("audit: szívverés-ellenőrzés és maszkok", () => {
  const NOW = 1_800_000_000_000;
  const cfg = { idleMs: 180_000 };
  it("checkedWindow: friss, lejárt, nem látható, interakció nélkül, tétlenségi határ", () => {
    const tabs = [
      { last_heartbeat_ms: NOW - 15_000, last_interaction_ms: NOW - 20_000, sequence: 4 },
      { last_heartbeat_ms: NOW - 60_000, last_interaction_ms: NOW - 61_000, sequence: 4 },
      { last_heartbeat_ms: NOW - 15_000, last_interaction_ms: null, sequence: 0 },
      { last_heartbeat_ms: NOW - 15_000, last_interaction_ms: NOW - 400_000, sequence: 2 },
      { last_heartbeat_ms: NOW, last_interaction_ms: NOW, sequence: 1 },
      { last_heartbeat_ms: NOW + 5000, last_interaction_ms: NOW, sequence: 1 },
    ];
    const payloads = [
      {
        interacted: true,
        interactionAgeMs: 2000,
        visible: true,
        focused: true,
        segments: [{ startAgeMs: 15_000, endAgeMs: 0 }],
      },
      {
        interacted: false,
        visible: true,
        focused: true,
        segments: [
          { startAgeMs: 12_000, endAgeMs: 3000 },
          { startAgeMs: 2500, endAgeMs: 100 },
        ],
      },
      {
        interacted: true,
        interactionAgeMs: 500_000,
        visible: true,
        focused: true,
        segments: [{ startAgeMs: 15_000, endAgeMs: 0 }],
      },
      {
        interacted: true,
        interactionAgeMs: 100,
        visible: false,
        focused: true,
        segments: [{ startAgeMs: 15_000, endAgeMs: 0 }],
      },
      {
        interacted: true,
        interactionAgeMs: 100,
        visible: true,
        focused: false,
        segments: [{ startAgeMs: 15_000, endAgeMs: 0 }],
      },
      { interacted: false, visible: true, focused: true, segments: [] },
    ];
    let nonEmpty = 0;
    for (const tab of tabs) {
      for (const p of payloads) {
        const r = sameOutcome(legacy.checkedWindow, audit.checkedWindow, tab, p, NOW, cfg) as {
          ok: { segments: unknown[] };
        };
        if (r.ok.segments.length) nonEmpty++;
      }
    }
    expect(nonEmpty).toBeGreaterThan(3); // nem csupa üres eredmény
  });
  it("masksFor: vödör-határok, átfedés, nap-határ, üres", () => {
    const base = Date.parse("2026-11-02T10:00:00Z");
    const cases = [
      [[], []],
      [[{ start: base, end: base + 1000 }], []],
      [[{ start: base + 29_000, end: base + 31_000 }], [{ start: base, end: base + 60_000 }]],
      [
        [
          { start: base, end: base + 30_000 },
          { start: base + 10_000, end: base + 20_000 },
        ],
        [],
      ],
      [
        [{ start: Date.parse("2026-11-02T22:59:50Z"), end: Date.parse("2026-11-02T23:00:10Z") }],
        [],
      ],
      [[], [{ start: base + 500, end: base + 1500 }]],
    ];
    for (const [active, open] of cases)
      sameOutcome(legacy.masksFor, audit.masksFor, "u1", active, open);
    const rows = audit.masksFor("u1", [{ start: base, end: base + 30_000 }], []);
    expect(rows).toHaveLength(1);
    expect(audit.popcount(rows[0]?.active as number)).toBe(30);
  });
});

describe("audit: CSV és lapozók", () => {
  it("csvCell: idézés és képlet-injektálás", () => {
    for (const v of [
      "szöveg",
      "=SUM(A1)",
      "+36",
      "-1",
      "@x",
      "  =x",
      'idéző "jel"',
      null,
      undefined,
      5,
      "a;b",
      "Árvíztűrő",
    ])
      sameOutcome(legacy.csvCell, audit.csvCell, v);
    for (const s of [0, 59, 60, 3599, 3600, 86_399, 90_000])
      sameOutcome(legacy.hhmm, audit.hhmm, s);
  });
  it("activityCsv / loginCsv / eventCsv", () => {
    const ts = Date.parse("2026-11-02T09:30:00Z");
    const activity = {
      rows: [
        {
          name: "Kiss =Á",
          period: "2026-11-02",
          firstActivity: ts,
          lastActivity: ts + 3_600_000,
          activeSeconds: 3725,
          openSeconds: 7200,
          sessions: 2,
          devices: 1,
        },
        {
          name: "Üres",
          period: "2026-11-03",
          firstActivity: null,
          lastActivity: null,
          activeSeconds: 0,
          openSeconds: 0,
          sessions: 0,
          devices: 0,
        },
      ],
    };
    sameOutcome(legacyActivityCsv.activityCsv, audit.activityCsv, activity);
    const logins = {
      rows: [
        {
          user_id: "u1",
          user_name: "Kiss",
          login_email: "a@b.hu",
          started_at_ms: ts,
          session_id: U,
          device_type: "iPhone",
          last_activity_ms: ts + 1000,
          explicit_logout_ms: null,
        },
        {
          user_id: "u2",
          user_name: "Nagy",
          login_email: null,
          started_at_ms: ts,
          session_id: V,
          device_type: "Mac",
          last_activity_ms: null,
          explicit_logout_ms: ts,
        },
      ],
    };
    sameOutcome(legacyLogins.loginCsv, audit.loginCsv, logins);
    const events = {
      rows: [
        {
          happened_at_ms: ts,
          actor_id: "u1",
          actor_name: "Kiss",
          label: "Ügyfél létrehozása",
          action_type: "customer_create",
          record_type: "lead",
          record_id: "7",
        },
        {
          happened_at_ms: ts,
          actor_id: "u2",
          actor_name: "Nagy",
          label: "",
          action_type: "case_close",
          record_type: "lead",
          record_id: "8",
        },
      ],
    };
    sameOutcome(legacyEvents.eventCsv, audit.eventCsv, events);
    expect(audit.EVENT_LABELS).toEqual(legacyEvents.eventLabels);
    expect(audit.activityCsv(activity).startsWith("﻿")).toBe(true);
  });
  it("loginCursor", () => {
    for (const v of [
      undefined,
      "",
      `1700000000000:${U}`,
      `1700000000000:${U}:x`,
      "abc:def",
      `-1:${U}`,
      `1.5:${U}`,
      "5:nem-uuid",
    ])
      sameOutcome(legacyLogins.loginCursor, audit.loginCursor, v);
  });
});
