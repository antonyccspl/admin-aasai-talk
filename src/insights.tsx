import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { adminRequest, clockDuration, formatDateTime } from "./lib/api";
import { Avatar, Icon, StatusPill, count, relativeTime, rupees } from "./ui";
import { DataTable, indiaDay, optionsFrom, type Column, type Filter } from "./data-table";

type Row = Record<string, unknown>;

/* ---------- Daily trends ---------- */

type TrendDay = {
  date: string;
  revenue_paise: number;
  payments: number;
  calls: number;
  connected_calls: number;
  talk_seconds: number;
  new_users: number;
  host_earnings_paise: number;
};
type TrendMetric = {
  key: keyof Omit<TrendDay, "date">;
  label: string;
  format: (value: number) => string;
  axis: (value: number) => string;
};
const compact = (value: number) =>
  value >= 10000
    ? new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(value)
    : value.toLocaleString("en-IN");
const wholeTalkTime = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${count(hours)}h ${minutes % 60}m` : `${minutes} min`;
};
const trendMetrics: TrendMetric[] = [
  { key: "revenue_paise", label: "Revenue", format: (v) => rupees(v), axis: (v) => `₹${compact(v / 100)}` },
  { key: "calls", label: "Calls", format: (v) => count(v), axis: compact },
  { key: "talk_seconds", label: "Talk time", format: (v) => wholeTalkTime(v), axis: (v) => `${compact(Math.round(v / 60))}m` },
  { key: "new_users", label: "New sign-ups", format: (v) => count(v), axis: compact },
  { key: "host_earnings_paise", label: "Host earnings", format: (v) => rupees(v), axis: (v) => `₹${compact(v / 100)}` },
  { key: "payments", label: "Payments", format: (v) => count(v), axis: compact },
];

function niceMax(value: number) {
  if (value <= 0) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * power * 4 >= value) || 10;
  return step * power * 4;
}
const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const longDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

function TrendChart({ days, metric }: { days: TrendDay[]; metric: TrendMetric }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const height = 240;
  const pad = { top: 22, right: 8, bottom: 28, left: 52 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const values = days.map((day) => Number(day[metric.key]) || 0);
  const max = niceMax(Math.max(...values, 0));
  const slot = plotW / Math.max(1, days.length);
  const barW = Math.min(24, Math.max(2, slot - 2));
  const peak = values.indexOf(Math.max(...values));
  const labelEvery = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(plotW / 70))));
  const y = (value: number) => pad.top + plotH - (value / max) * plotH;
  const ticks = [0, 1, 2, 3, 4].map((i) => (max / 4) * i);
  const hovered = hover === null ? null : days[hover];
  return (
    <div className="trend-chart" ref={box} onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-label={`${metric.label} per day`}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="trend-chart__grid" x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} />
            <text className="trend-chart__tick" x={pad.left - 8} y={y(tick) + 4} textAnchor="end">
              {metric.axis(tick)}
            </text>
          </g>
        ))}
        {days.map((day, index) => {
          const value = values[index];
          const x = pad.left + slot * index + (slot - barW) / 2;
          const top = y(value);
          const h = pad.top + plotH - top;
          const r = Math.min(4, barW / 2, h);
          return (
            <g key={day.date}>
              {value > 0 && (
                <path
                  className={`trend-chart__bar ${hover === index ? "is-hover" : ""}`}
                  d={`M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`}
                />
              )}
              {index % labelEvery === 0 && (
                <text className="trend-chart__tick" x={x + barW / 2} y={height - 8} textAnchor="middle">
                  {shortDate(day.date)}
                </text>
              )}
              {index === peak && value > 0 && (
                <text className="trend-chart__peak" x={x + barW / 2} y={top - 7} textAnchor={index > days.length - 3 ? "end" : index < 2 ? "start" : "middle"}>
                  {metric.format(value)}
                </text>
              )}
              <rect
                className="trend-chart__hit"
                x={pad.left + slot * index}
                y={pad.top}
                width={slot}
                height={plotH}
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                tabIndex={0}
                aria-label={`${longDate(day.date)}: ${metric.format(value)}`}
              />
            </g>
          );
        })}
        <line className="trend-chart__axis" x1={pad.left} x2={width - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} />
      </svg>
      {hovered && hover !== null && (
        <div
          className="trend-chart__tooltip"
          style={{
            left: Math.min(width - 190, Math.max(0, pad.left + slot * hover + slot / 2 - 95)),
            top: Math.max(0, y(values[hover]) - 74),
          }}
        >
          <small>{longDate(hovered.date)}</small>
          <strong>{metric.format(values[hover])}</strong>
          <span>
            {count(hovered.calls)} calls · {rupees(hovered.revenue_paise)} · {count(hovered.new_users)} sign-ups
          </span>
        </div>
      )}
    </div>
  );
}

export function TrendsPanel({ session }: { session: Session }) {
  const [days, setDays] = useState(30);
  const [metricKey, setMetricKey] = useState<TrendMetric["key"]>("revenue_paise");
  const [data, setData] = useState<TrendDay[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [table, setTable] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    adminRequest(session, "dashboard_trends", { days })
      .then((reply) => {
        if (!active) return;
        setData((reply.days || []) as TrendDay[]);
        setError("");
      })
      .catch((cause: Error) => active && setError(cause.message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [session, days]);
  const metric = trendMetrics.find((item) => item.key === metricKey) || trendMetrics[0];
  const totals = useMemo(
    () => Object.fromEntries(trendMetrics.map((item) => [item.key, data.reduce((sum, day) => sum + (Number(day[item.key]) || 0), 0)])),
    [data],
  );
  return (
    <section className="panel trends-panel">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Daily trends · India time</p>
          <h2>How the app is doing, day by day</h2>
        </div>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Trend range">
            {[7, 14, 30, 90].map((value) => (
              <button key={value} className={days === value ? "active" : ""} onClick={() => setDays(value)}>
                {value} days
              </button>
            ))}
          </div>
          <button className={`btn btn--ghost btn--sm ${table ? "is-active" : ""}`} onClick={() => setTable((open) => !open)}>
            <Icon name={table ? "trend" : "table"} size={15} /> {table ? "Chart" : "Table"}
          </button>
        </div>
      </div>
      {error && (
        <p className="inline-alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      <div className="trend-tabs" role="tablist" aria-label="Choose a measure">
        {trendMetrics.map((item) => (
          <button
            key={item.key}
            role="tab"
            aria-selected={item.key === metric.key}
            className={item.key === metric.key ? "active" : ""}
            onClick={() => setMetricKey(item.key)}
          >
            <span>{item.label}</span>
            <strong>{loading ? "…" : item.format(totals[item.key] || 0)}</strong>
          </button>
        ))}
      </div>
      {table ? (
        <div className="trend-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                {trendMetrics.map((item) => (
                  <th key={item.key}>{item.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((day) => (
                <tr key={day.date}>
                  <td>{longDate(day.date)}</td>
                  {trendMetrics.map((item) => (
                    <td key={item.key}>{item.format(Number(day[item.key]) || 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loading && !data.length ? (
        <div className="trend-chart trend-chart--loading" />
      ) : (
        <TrendChart days={data} metric={metric} />
      )}
    </section>
  );
}

/* ---------- Calls happening now ---------- */

function elapsed(from: unknown, now: number) {
  const start = Date.parse(String(from || ""));
  return Number.isFinite(start) ? clockDuration((now - start) / 1000) : "—";
}

export function LiveCallsPanel({ session }: { session: Session }) {
  const [data, setData] = useState<{ items: Row[]; counts: Record<string, number>; checked_at?: string } | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(() => {
    adminRequest(session, "live_calls")
      .then((reply) => {
        setData(reply as typeof data);
        setError("");
      })
      .catch((cause: Error) => setError(cause.message));
  }, [session]);
  useEffect(() => {
    load();
    const poll = window.setInterval(load, 15000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [load]);
  const counts = data?.counts || {};
  const items = data?.items || [];
  return (
    <section className="panel live-calls">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">
            <span className="live-dot" /> Live · refreshes every 15 seconds
          </p>
          <h2>Calls happening now</h2>
        </div>
        <div className="live-calls__counts">
          <span><b>{count(counts.connected || 0)}</b> connected</span>
          <span><b>{count(counts.ringing || 0)}</b> ringing</span>
          <span><b>{count(counts.audio || 0)}</b> audio</span>
          <span><b>{count(counts.video || 0)}</b> video</span>
          <button className="icon-button" aria-label="Refresh live calls" onClick={load}>
            <Icon name="refresh" size={16} />
          </button>
        </div>
      </div>
      {error && (
        <p className="inline-alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      {!data && !error ? (
        <p className="admin-empty">Checking live calls…</p>
      ) : !items.length ? (
        <div className="admin-empty">
          <Icon name="calls" size={26} />
          <strong>No calls right now</strong>
          <span>Connected and ringing calls appear here as soon as they start.</span>
        </div>
      ) : (
        <div className="live-call-list">
          {items.map((call) => {
            const connected = call.status === "connected";
            return (
              <div key={String(call.id)} className={`live-call ${connected ? "is-connected" : "is-ringing"}`}>
                <div className="live-call__people">
                  <Avatar name={String(call.caller_name || call.caller_phone)} src={String(call.caller_avatar || "")} size={34} />
                  <div>
                    <strong>{String(call.caller_name || call.caller_phone)}</strong>
                    <small>{String(call.caller_phone)}</small>
                  </div>
                  <Icon name="chevron" size={16} />
                  <Avatar name={String(call.host_name || call.host_phone)} src={String(call.host_avatar || "")} size={34} />
                  <div>
                    <strong>{String(call.host_name || call.host_phone)}</strong>
                    <small>Host · {String(call.host_phone)}</small>
                  </div>
                </div>
                <div className="live-call__meta">
                  <span className="pill pill--soft">{call.call_type === "video" ? "Video" : "Audio"}</span>
                  <StatusPill status={connected ? "active" : "pending"} label={connected ? "Connected" : "Ringing"} />
                  <time className="live-call__timer" title={formatDateTime(String(call.connected_at || call.created_at))}>
                    {elapsed(connected ? call.connected_at || call.started_at || call.created_at : call.created_at, now)}
                  </time>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ---------- One member's full activity ---------- */

const timelineIcons: Record<string, string> = {
  call: "calls",
  payment: "payments",
  withdrawal: "payouts",
  report: "reports",
  support: "support",
  admin: "shield",
  host: "hosts",
  joined: "users",
};
const timelineFilters = [
  ["all", "Everything"],
  ["call", "Calls"],
  ["payment", "Payments"],
  ["withdrawal", "Withdrawals"],
  ["report", "Reports"],
  ["support", "Support"],
  ["admin", "Admin actions"],
] as const;

export function MemberActivity({ session, phone }: { session: Session; phone: string }) {
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string>("all");
  useEffect(() => {
    let active = true;
    setData(null);
    adminRequest(session, "member_activity", { phone })
      .then((reply) => active && setData(reply))
      .catch((cause: Error) => active && setError(cause.message));
    return () => {
      active = false;
    };
  }, [session, phone]);
  if (error)
    return (
      <section className="member-activity">
        <p className="inline-alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      </section>
    );
  if (!data)
    return (
      <section className="member-activity">
        <p className="admin-empty">Loading activity…</p>
      </section>
    );
  const totals = (data.totals || {}) as Record<string, number | null>;
  const wallet = data.wallet as Record<string, unknown> | null;
  const deletion = data.deletion as Record<string, unknown> | null;
  const timeline = ((data.timeline || []) as Row[]).filter((item) => filter === "all" || item.kind === filter);
  const isHost = Boolean(data.host_status);
  const stats: [string, string][] = [
    ["Wallet coins", wallet ? count(wallet.coins) : "—"],
    [isHost ? "Calls received" : "Calls made", count(isHost ? totals.calls_received : totals.calls_made)],
    ["Connected calls", count(totals.calls_connected)],
    ["Talk time", wholeTalkTime(Number(totals.talk_seconds) || 0)],
  ];
  if (totals.spent_paise !== null && totals.spent_paise !== undefined && (!isHost || Number(totals.spent_paise) > 0))
    stats.push(["Spent on coins", `${rupees(totals.spent_paise)} · ${count(totals.payments_captured)} payments`]);
  if (isHost && totals.earned_paise !== null && totals.earned_paise !== undefined) {
    stats.push(["Host earnings", rupees(totals.earned_paise)]);
    stats.push(["Withdrawn", rupees(totals.withdrawn_paise)]);
    if (wallet?.earnings_paise !== null && wallet?.earnings_paise !== undefined) stats.push(["Earnings balance", rupees(wallet.earnings_paise)]);
  }
  stats.push(["Reports against", count(totals.reports_against)]);
  stats.push(["Support tickets", count(totals.tickets)]);
  return (
    <section className="member-activity">
      <h3 className="detail-group">Activity</h3>
      {deletion && ["pending", "processing"].includes(String(deletion.status)) && (
        <p className="inline-alert inline-alert--warning">
          <Icon name="clock" size={16} /> Account deletion requested · scheduled for {formatDateTime(String(deletion.scheduled_for || ""))}
        </p>
      )}
      <div className="activity-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className="activity-filters" role="group" aria-label="Filter activity">
        {timelineFilters.map(([key, label]) => (
          <button key={key} className={filter === key ? "active" : ""} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>
      {!timeline.length ? (
        <p className="admin-empty">Nothing recorded here yet.</p>
      ) : (
        <ol className="timeline">
          {timeline.map((item, index) => (
            <li key={`${String(item.kind)}-${String(item.at)}-${index}`} className={`timeline__item timeline__item--${String(item.kind)}`}>
              <span className="timeline__icon">
                <Icon name={timelineIcons[String(item.kind)] || "clock"} size={15} />
              </span>
              <div className="timeline__body">
                <p>
                  <strong>{String(item.title)}</strong>
                  {typeof item.status === "string" && <StatusPill status={item.status} />}
                </p>
                <small>
                  <time title={formatDateTime(String(item.at || ""))}>{relativeTime(item.at)}</time>
                  {typeof item.amount_paise === "number" && <> · {rupees(item.amount_paise)}</>}
                  {typeof item.seconds === "number" && item.seconds > 0 && <> · {clockDuration(item.seconds)}</>}
                </small>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ---------- Audit log ---------- */

const humanize = (value: unknown) => {
  const text = String(value || "").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};
function show(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function AuditChanges({ before, after }: { before: unknown; after: unknown }) {
  const a = before && typeof before === "object" ? (before as Row) : {};
  const b = after && typeof after === "object" ? (after as Row) : {};
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  if (!keys.length) return <p className="audit-entry__none">No field changes were recorded for this action.</p>;
  return (
    <table className="audit-diff">
      <thead>
        <tr>
          <th>Field</th>
          <th>Before</th>
          <th>After</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((key) => {
          const changed = show(a[key]) !== show(b[key]);
          return (
            <tr key={key} className={changed ? "is-changed" : ""}>
              <td>{humanize(key)}</td>
              <td>{show(a[key])}</td>
              <td>{show(b[key])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function changedFields(row: Row) {
  const a = row.before_state && typeof row.before_state === "object" ? (row.before_state as Row) : {};
  const b = row.after_state && typeof row.after_state === "object" ? (row.after_state as Row) : {};
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => show(a[key]) !== show(b[key]));
}
function adminOf(row: Row) {
  return String(row.admin_email || row.admin_user_id || "Unknown admin");
}
const isDanger = (action: unknown) => /delete|archiv|reject|remove|revoke|refund|move/.test(String(action || ""));

export function AuditLogPage({ session }: { session: Session }) {
  const [items, setItems] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const load = useCallback(() => {
    setLoading(true);
    adminRequest(session, "list_audit_logs", {})
      .then((reply) => {
        setItems((reply.items as Row[]) || []);
        setError("");
        setUpdated(new Date());
      })
      .catch((cause: Error) => setError(cause.message))
      .finally(() => setLoading(false));
  }, [session]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const columns: Column[] = [
    {
      key: "action", label: "Action", primary: true,
      render: (row) => (
        <span className="audit-cell">
          <span className={`audit-cell__icon ${isDanger(row.action) ? "is-danger" : ""}`}>
            <Icon name="shield" size={14} />
          </span>
          <strong>{humanize(row.action)}</strong>
        </span>
      ),
      sortValue: (row) => humanize(row.action),
      exportValue: (row) => humanize(row.action),
    },
    {
      key: "record", label: "Record",
      render: (row) => (
        <span className="audit-record">
          {humanize(row.entity_type)}
          <code>{String(row.entity_id || "—")}</code>
        </span>
      ),
      sortValue: (row) => humanize(row.entity_type),
      exportValue: (row) => `${humanize(row.entity_type)} ${String(row.entity_id || "")}`.trim(),
    },
    {
      key: "admin", label: "Admin", hideBelow: "md",
      render: (row) => adminOf(row),
      sortValue: (row) => adminOf(row).toLowerCase(),
      exportValue: adminOf,
    },
    {
      key: "changes", label: "Changes", hideBelow: "lg",
      render: (row) => {
        const fields = changedFields(row);
        return fields.length ? (
          <span className="audit-fields" title={fields.map(humanize).join(", ")}>
            {fields.slice(0, 2).map(humanize).join(", ")}
            {fields.length > 2 && <b> +{fields.length - 2}</b>}
          </span>
        ) : (
          <span className="text-muted">—</span>
        );
      },
      sortValue: (row) => changedFields(row).length,
    },
    { key: "before", label: "Before", exportOnly: true, render: () => null, exportValue: (row) => show(row.before_state) },
    { key: "after", label: "After", exportOnly: true, render: () => null, exportValue: (row) => show(row.after_state) },
    {
      key: "time", label: "Time", nowrap: true, sortFirst: "desc",
      render: (row) => (
        <span className="audit-time">
          {formatDateTime(String(row.created_at))}
          <small>{relativeTime(row.created_at)}</small>
        </span>
      ),
      sortValue: (row) => String(row.created_at || ""),
      exportValue: (row) => formatDateTime(String(row.created_at)),
    },
  ];
  const filters: Filter[] = [
    { key: "action", label: "All actions", options: optionsFrom(items, (row) => String(row.action || ""), humanize), match: (row, value) => row.action === value },
    { key: "entity", label: "All record types", options: optionsFrom(items, (row) => String(row.entity_type || ""), humanize), match: (row, value) => row.entity_type === value },
    { key: "admin", label: "All admins", options: optionsFrom(items, adminOf, (value) => value), match: (row, value) => adminOf(row) === value },
  ];
  return (
    <>
    <section className="panel live-workspace audit-log">
      <div className="workspace-heading">
        <p className="workspace-heading__text">
          Every change made in this portal, newest first. Open an entry to see exactly what changed. The latest 1,000 entries are loaded.
        </p>
        <div className="workspace-heading-actions">
          <small aria-live="polite" className="updated-at">
            {loading ? "Loading…" : updated ? `Updated ${updated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : ""}
          </small>
          <button className="btn btn--ghost btn--sm" onClick={load} disabled={loading} aria-label="Refresh">
            <Icon name="refresh" size={15} />
            <span className="hide-sm">Refresh</span>
          </button>
        </div>
      </div>
      {error && (
        <p className="inline-alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      {loading && !items.length ? (
        <p className="admin-empty">Loading audit log…</p>
      ) : (
        <DataTable
          rows={items}
          rowKey={(row) => String(row.id)}
          columns={columns}
          filters={filters}
          dateFilter={{ label: "Any date", value: (row) => row.created_at }}
          searchText={(row) => [row.action, humanize(row.action), row.entity_type, row.entity_id, adminOf(row), JSON.stringify(row.before_state), JSON.stringify(row.after_state)].join(" ")}
          searchPlaceholder="Search action, record, admin or value"
          defaultSort={{ key: "time", dir: "desc" }}
          onOpen={setOpen}
          noun={["entry", "entries"]}
          exportName="audit-log"
          rowClassName={(row) => (isDanger(row.action) ? "is-attention" : undefined)}
          summary={(rows) => {
            const today = indiaDay(new Date().toISOString());
            const todayCount = rows.filter((row) => indiaDay(row.created_at) === today).length;
            return [
              { label: "Entries", value: count(rows.length), note: `of ${count(items.length)} loaded` },
              { label: "Today", value: count(todayCount) },
              { label: "Admins", value: count(new Set(rows.map(adminOf)).size), note: "who made changes" },
              { label: "Sensitive actions", value: count(rows.filter((row) => isDanger(row.action)).length), note: "Deletes, rejections, refunds, phone moves", tone: "warning" },
            ];
          }}
        />
      )}
    </section>
      {open && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => setOpen(null)}>
          <section className="record-drawer" role="dialog" aria-modal="true" aria-label="Audit entry" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <p className="eyebrow">AUDIT ENTRY</p>
                <h2>{humanize(open.action)}</h2>
                <small className="text-muted">{formatDateTime(String(open.created_at))} · {adminOf(open)}</small>
              </div>
              <button className="drawer-close" onClick={() => setOpen(null)} aria-label="Close">×</button>
            </header>
            <div className="detail-card">
              <dl className="audit-meta">
                <div><dt>Record type</dt><dd>{humanize(open.entity_type)}</dd></div>
                <div><dt>Record</dt><dd><code>{String(open.entity_id || "—")}</code></dd></div>
                <div><dt>Admin</dt><dd>{adminOf(open)}</dd></div>
              </dl>
              <AuditChanges before={open.before_state} after={open.after_state} />
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/* ---------- App health (last 24 hours) ---------- */

const healthKinds: Record<string, { label: string; tone: string }> = {
  crash: { label: "App crash", tone: "danger" },
  screen_error: { label: "Screen error", tone: "warning" },
  push_failure: { label: "Call alert failed", tone: "info" },
};

type AppHealthData = {
  events: Record<string, number>;
  calls: Record<string, number>;
  items: Row[];
  checked_at?: string;
};

type AppRelease = {
  latest_build: number;
  latest_label: string;
  minimum_build: number;
  download_url: string;
  release_notes: string;
  updated_at?: string;
};

/**
 * The newest Android build and the oldest build still allowed. Phones on an
 * older build see "Update available"; below the minimum they must update.
 */
export function AppUpdatesPanel({ session, canEdit }: { session: Session; canEdit: boolean }) {
  const [release, setRelease] = useState<AppRelease | null>(null);
  const [draft, setDraft] = useState<AppRelease | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState("");
  const load = useCallback(() => {
    adminRequest(session, "get_app_release")
      .then((reply) => {
        setRelease((reply.release as AppRelease | null) ?? null);
        setError("");
      })
      .catch((cause: Error) => setError(cause.message));
  }, [session]);
  useEffect(() => {
    load();
  }, [load]);
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError("");
    try {
      await adminRequest(session, "update_app_release", { ...draft });
      setDraft(null);
      setSaved("Saved. Phones pick this up the next time the app opens.");
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  };
  const field = (key: keyof AppRelease, value: string | number) =>
    setDraft((current) => (current ? { ...current, [key]: value } : current));
  return (
    <section className="panel live-calls">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Android app</p>
          <h2>App updates</h2>
        </div>
        {canEdit && release && !draft && (
          <button className="btn" onClick={() => { setSaved(""); setDraft({ ...release }); }}>Edit</button>
        )}
      </div>
      {error && <p className="inline-alert">{error}</p>}
      {saved && !draft && <p className="inline-alert inline-alert--success">{saved}</p>}
      {!release && !error && <p className="admin-empty">Loading…</p>}
      {release && !draft && (
        <div className="activity-stats">
          <div><span>Latest build</span><strong>{release.latest_label || "—"} · code {release.latest_build}</strong></div>
          <div><span>Minimum build</span><strong>{release.minimum_build > 0 ? `code ${release.minimum_build} (older must update)` : "None — nobody is forced"}</strong></div>
          <div style={{ gridColumn: "1 / -1" }}><span>What's new (shown to members)</span><strong>{release.release_notes || "—"}</strong></div>
        </div>
      )}
      {draft && (
        <div className="activity-stats">
          <label className="auth-field"><span>Latest build code (EAS versionCode)</span>
            <input type="number" min={1} value={draft.latest_build} onChange={(event) => field("latest_build", Number(event.target.value))} />
          </label>
          <label className="auth-field"><span>Version name</span>
            <input value={draft.latest_label} maxLength={60} onChange={(event) => field("latest_label", event.target.value)} placeholder="1.0.0 (build 23)" />
          </label>
          <label className="auth-field"><span>Minimum build code (0 = nobody forced)</span>
            <input type="number" min={0} value={draft.minimum_build} onChange={(event) => field("minimum_build", Number(event.target.value))} />
          </label>
          <label className="auth-field"><span>Download link</span>
            <input value={draft.download_url} onChange={(event) => field("download_url", event.target.value)} />
          </label>
          <label className="auth-field" style={{ gridColumn: "1 / -1" }}><span>What's new (shown to members)</span>
            <textarea rows={2} maxLength={1000} value={draft.release_notes} onChange={(event) => field("release_notes", event.target.value)} />
          </label>
          {draft.minimum_build > 0 && (
            <p className="inline-alert inline-alert--warning" style={{ gridColumn: "1 / -1" }}>
              Phones older than build code {draft.minimum_build} will be blocked until they install the update. Only raise this after the new build is published and tested.
            </p>
          )}
          <div className="record-actions" style={{ gridColumn: "1 / -1" }}>
            <button onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
            <button className="host-action host-action--primary" onClick={() => void save()} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function AppHealthPanel({ session }: { session: Session }) {
  const [data, setData] = useState<AppHealthData | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const load = useCallback(() => {
    adminRequest(session, "app_health")
      .then((reply) => {
        setData(reply as AppHealthData);
        setError("");
      })
      .catch((cause: Error) => setError(cause.message));
  }, [session]);
  useEffect(() => {
    load();
    const poll = window.setInterval(load, 60000);
    return () => window.clearInterval(poll);
  }, [load]);
  const events = data?.events || {};
  const calls = data?.calls || {};
  const items = (data?.items || []).filter((item) => filter === "all" || item.kind === filter);
  return (
    <section className="panel live-calls">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Last 24 hours · refreshes every minute</p>
          <h2>App health</h2>
        </div>
        <div className="live-calls__counts">
          <span><b>{count(events.crash || 0)}</b> crashes</span>
          <span><b>{count(events.screen_error || 0)}</b> screen errors</span>
          <span><b>{count(events.push_failure || 0)}</b> failed call alerts</span>
          <span><b>{count(calls.total || 0)}</b> calls</span>
          <span><b>{count(calls.answered || 0)}</b> answered</span>
          <span><b>{count((calls.missed || 0) + (calls.rejected || 0))}</b> missed or declined</span>
          <button className="icon-button" aria-label="Refresh app health" onClick={load}>
            <Icon name="refresh" size={16} />
          </button>
        </div>
      </div>
      <div className="live-calls__counts" style={{ marginBottom: 12 }}>
        {[["all", "Everything"], ["crash", "Crashes"], ["screen_error", "Screen errors"], ["push_failure", "Call alerts"]].map(([key, label]) => (
          <button key={key} className={`btn${filter === key ? " is-active" : ""}`} onClick={() => setFilter(key)}>
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p className="inline-alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      {!data && !error ? (
        <p className="admin-empty">Checking app health…</p>
      ) : !items.length ? (
        <div className="admin-empty">
          <Icon name="shield" size={26} />
          <strong>No problems reported</strong>
          <span>Crashes, screen errors and failed call alerts from the app appear here.</span>
        </div>
      ) : (
        <div className="live-call-list">
          {items.map((item) => {
            const kind = healthKinds[String(item.kind)] || { label: String(item.kind), tone: "muted" };
            const who = String(item.name || item.phone || "Signed-out visitor");
            const build = [item.platform, item.app_version, item.build ? `build ${item.build}` : ""].filter(Boolean).join(" · ");
            return (
              <div key={String(item.id)} className="live-call">
                <div className="live-call__people" style={{ flex: "1 1 320px" }}>
                  <Avatar name={who} size={34} />
                  <div>
                    <strong>{who}</strong>
                    <small>{[item.phone, build].filter(Boolean).join(" · ")}</small>
                    <small style={{ color: "var(--text)", wordBreak: "break-word" }}>{String(item.summary || "")}</small>
                  </div>
                </div>
                <div className="live-call__meta">
                  <StatusPill status={String(item.kind)} label={kind.label} tone={kind.tone} />
                  <time title={formatDateTime(String(item.created_at))}>{relativeTime(String(item.created_at))}</time>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
