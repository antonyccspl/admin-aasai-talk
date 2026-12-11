import { useEffect, useMemo, useState } from "react";
import { formatDateTime } from "./lib/api";
import { Avatar, Icon, count, rupees } from "./ui";

type Row = Record<string, unknown>;
type StatusInfo = { label: string; note: string; tone: string };
type SortKey = "date" | "member" | "amount" | "coins" | "status";

// Payment states as admins think of them, in the order the filter lists them.
const STATUS_OPTIONS = [
  { key: "paid", label: "Paid · wallet credited" },
  { key: "credit-pending", label: "Paid · wallet credit pending" },
  { key: "created", label: "Not confirmed" },
  { key: "authorized", label: "Authorized · capture pending" },
  { key: "failed", label: "Payment failed" },
  { key: "expired", label: "Order expired" },
  { key: "refunded", label: "Refunded" },
] as const;

const RANGES = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom dates" },
] as const;

const PAGE_SIZES = [10, 25, 50, 100];

function statusKey(item: Row) {
  const status = String(item.status || "").toLowerCase();
  if (status === "captured") return item.credited_at ? "paid" : "credit-pending";
  return status;
}

/** yyyy-mm-dd in India time, for date filters. */
function indiaDay(value: unknown) {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}

function shiftDay(days: number) {
  return indiaDay(new Date(Date.now() - days * 86400000).toISOString());
}

function memberName(item: Row) {
  const profile = item.profile && typeof item.profile === "object" ? (item.profile as Row) : {};
  return String(profile.display_name || item.phone || "Unknown member");
}

function memberAvatar(item: Row) {
  const profile = item.profile && typeof item.profile === "object" ? (item.profile as Row) : {};
  return profile.avatar_url;
}

function packLabel(item: Row) {
  return `₹${Number(item.amount_paise || 0) / 100} · ${Number(item.coins || 0)} coins`;
}

export function PaymentsTable({
  items,
  statusOf,
  onOpen,
}: {
  items: Row[];
  statusOf: (item: Row) => StatusInfo;
  onOpen: (item: Row) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [pack, setPack] = useState("all");
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  useEffect(() => setPage(1), [search, status, pack, range, from, to, pageSize, sortKey, sortDir]);

  const packs = useMemo(() => {
    const seen = new Map<string, number>();
    for (const item of items) seen.set(packLabel(item), Number(item.amount_paise || 0));
    return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([label]) => label);
  }, [items]);

  const [rangeFrom, rangeTo] = useMemo(() => {
    const today = shiftDay(0);
    if (range === "today") return [today, today];
    if (range === "7d") return [shiftDay(6), today];
    if (range === "30d") return [shiftDay(29), today];
    if (range === "month") return [`${today.slice(0, 8)}01`, today];
    if (range === "custom") return [from, to];
    return ["", ""];
  }, [range, from, to]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const digits = query.replace(/\D/g, "");
    const rows = items.filter((item) => {
      if (status !== "all" && statusKey(item) !== status) return false;
      if (pack !== "all" && packLabel(item) !== pack) return false;
      const day = indiaDay(item.created_at);
      if (rangeFrom && day < rangeFrom) return false;
      if (rangeTo && day > rangeTo) return false;
      if (!query) return true;
      const text = [
        memberName(item),
        item.phone,
        item.provider_order_id,
        item.provider_payment_id,
        item.id,
        Number(item.amount_paise || 0) / 100,
        item.coins,
      ].join(" ").toLowerCase();
      return text.includes(query) || (digits.length >= 4 && String(item.phone || "").includes(digits));
    });
    const direction = sortDir === "asc" ? 1 : -1;
    const value = (item: Row): string | number => {
      if (sortKey === "member") return memberName(item).toLowerCase();
      if (sortKey === "amount") return Number(item.amount_paise || 0);
      if (sortKey === "coins") return Number(item.coins || 0);
      if (sortKey === "status") return statusOf(item).label;
      return String(item.created_at || "");
    };
    return rows.sort((a, b) => {
      const one = value(a);
      const two = value(b);
      const result = typeof one === "number" && typeof two === "number" ? one - two : String(one).localeCompare(String(two));
      return result * direction || String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
  }, [items, search, status, pack, rangeFrom, rangeTo, sortKey, sortDir, statusOf]);

  const totals = useMemo(() => {
    const paid = filtered.filter((item) => String(item.status) === "captured");
    return {
      paid: paid.length,
      paidPaise: paid.reduce((sum, item) => sum + Number(item.amount_paise || 0), 0),
      paidCoins: paid.reduce((sum, item) => sum + Number(item.coins || 0), 0),
      creditPending: filtered.filter((item) => statusKey(item) === "credit-pending").length,
      waiting: filtered.filter((item) => ["created", "authorized"].includes(statusKey(item))).length,
      failed: filtered.filter((item) => ["failed", "expired"].includes(statusKey(item))).length,
    };
  }, [filtered]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const filtersOn = search || status !== "all" || pack !== "all" || range !== "all";

  const sortBy = (key: SortKey) => {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDir(key === "member" || key === "status" ? "asc" : "desc");
    }
  };
  const header = (key: SortKey, label: string, align?: "right") => (
    <th
      className={align === "right" ? "num" : undefined}
      aria-sort={sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button type="button" onClick={() => sortBy(key)}>
        {label}
        <span className="data-table__sort" aria-hidden="true">
          {sortKey === key ? (sortDir === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );

  const clear = () => {
    setSearch("");
    setStatus("all");
    setPack("all");
    setRange("all");
    setFrom("");
    setTo("");
  };

  const exportCsv = () => {
    const headers = [
      "Date", "Member", "Phone", "Amount (₹)", "Coins", "Status",
      "Cashfree order", "Cashfree payment reference", "Captured at", "Wallet credited at",
    ];
    const lines = filtered.map((item) => [
      formatDateTime(String(item.created_at || "")),
      memberName(item),
      String(item.phone || ""),
      Number(item.amount_paise || 0) / 100,
      Number(item.coins || 0),
      statusOf(item).label,
      String(item.provider_order_id || ""),
      String(item.provider_payment_id || ""),
      item.captured_at ? formatDateTime(String(item.captured_at)) : "",
      item.credited_at ? formatDateTime(String(item.credited_at)) : "",
    ].map((cell) => JSON.stringify(cell)).join(","));
    const url = URL.createObjectURL(new Blob(["﻿" + [headers.join(","), ...lines].join("\n")], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aasai-talk-payments-${shiftDay(0)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Page buttons: first, last, and two either side of the current page.
  const pageNumbers: (number | "gap")[] = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - current) <= 1) pageNumbers.push(n);
    else if (pageNumbers[pageNumbers.length - 1] !== "gap") pageNumbers.push("gap");
  }

  return (
    <div className="payments-table">
      <div className="payments-summary" aria-label="Totals for the filtered payments">
        <div><span>Orders</span><strong>{count(filtered.length)}</strong><small>of {count(items.length)} loaded</small></div>
        <div><span>Paid</span><strong>{count(totals.paid)}</strong><small>{rupees(totals.paidPaise)} · {count(totals.paidCoins)} coins</small></div>
        <div className={totals.creditPending ? "is-warning" : undefined}><span>Credit pending</span><strong>{count(totals.creditPending)}</strong><small>Paid but coins not added</small></div>
        <div><span>Not confirmed</span><strong>{count(totals.waiting)}</strong><small>No payment received yet</small></div>
        <div><span>Failed or expired</span><strong>{count(totals.failed)}</strong><small>No coins added</small></div>
      </div>

      <div className="workspace-tools payments-filters">
        <label className="tool-search">
          <Icon name="search" size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, phone, order ID or payment reference"
            aria-label="Search payments"
          />
        </label>
        <select aria-label="Filter by payment status" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="all">All statuses</option>
          {STATUS_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>{option.label}</option>
          ))}
        </select>
        <select aria-label="Filter by coin pack" value={pack} onChange={(event) => setPack(event.target.value)}>
          <option value="all">All coin packs</option>
          {packs.map((label) => <option key={label} value={label}>{label}</option>)}
        </select>
        <select aria-label="Filter by date" value={range} onChange={(event) => setRange(event.target.value as typeof range)}>
          {RANGES.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
        </select>
        {range === "custom" && (
          <>
            <label className="date-filter">
              <span>From</span>
              <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} />
            </label>
            <label className="date-filter">
              <span>To</span>
              <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
            </label>
          </>
        )}
        {filtersOn && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={clear}>Clear filters</button>
        )}
        <button type="button" className="btn btn--ghost btn--sm" onClick={exportCsv} disabled={!filtered.length}>
          <Icon name="download" size={15} /> Export {count(filtered.length)} rows
        </button>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th className="num">#</th>
              {header("date", "Date & time")}
              {header("member", "Member")}
              {header("amount", "Amount", "right")}
              {header("coins", "Coins", "right")}
              {header("status", "Status")}
              <th>Cashfree order</th>
              <th>Payment reference</th>
              <th>Wallet credited</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item, index) => {
              const info = statusOf(item);
              const tone = info.tone === "failed" ? "danger" : info.tone;
              return (
                <tr
                  key={String(item.id)}
                  tabIndex={0}
                  onClick={() => onOpen(item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onOpen(item);
                    }
                  }}
                  aria-label={`Open payment from ${memberName(item)}`}
                >
                  <td className="num muted">{start + index + 1}</td>
                  <td className="nowrap">{formatDateTime(String(item.created_at || ""))}</td>
                  <td>
                    <span className="data-table__member">
                      <Avatar name={memberName(item)} src={memberAvatar(item)} size={30} />
                      <span>
                        <strong>{memberName(item)}</strong>
                        <small>{String(item.phone || "")}</small>
                      </span>
                    </span>
                  </td>
                  <td className="num nowrap">{rupees(item.amount_paise)}</td>
                  <td className="num">{count(item.coins)}</td>
                  <td><span className={`pill pill--${tone}`} title={info.note}>{info.label}</span></td>
                  <td className="mono" title={String(item.provider_order_id || "")}>{String(item.provider_order_id || "—")}</td>
                  <td className="mono" title={String(item.provider_payment_id || "")}>{String(item.provider_payment_id || "—")}</td>
                  <td className="nowrap">{item.credited_at ? formatDateTime(String(item.credited_at)) : <span className="muted">Not credited</span>}</td>
                </tr>
              );
            })}
            {!visible.length && (
              <tr>
                <td colSpan={9} className="data-table__empty">
                  {filtersOn ? "No payments match these filters." : "No payments yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="data-table-pager">
        <span className="muted">
          {filtered.length
            ? `Showing ${count(start + 1)}–${count(start + visible.length)} of ${count(filtered.length)} payments`
            : "Showing 0 payments"}
        </span>
        <label className="data-table-pager__size">
          Rows per page
          <select value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
            {PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <nav aria-label="Pages">
          <button type="button" onClick={() => setPage(1)} disabled={current === 1} aria-label="First page">«</button>
          <button type="button" onClick={() => setPage(current - 1)} disabled={current === 1} aria-label="Previous page">‹</button>
          {pageNumbers.map((n, i) =>
            n === "gap" ? (
              <span key={`gap-${i}`} className="muted">…</span>
            ) : (
              <button
                type="button"
                key={n}
                onClick={() => setPage(n)}
                aria-current={n === current ? "page" : undefined}
                className={n === current ? "is-current" : undefined}
              >
                {n}
              </button>
            ),
          )}
          <button type="button" onClick={() => setPage(current + 1)} disabled={current === pages} aria-label="Next page">›</button>
          <button type="button" onClick={() => setPage(pages)} disabled={current === pages} aria-label="Last page">»</button>
        </nav>
      </div>
    </div>
  );
}
