import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon, count } from "./ui";

export type Row = Record<string, unknown>;

export type Column = {
  key: string;
  label: string;
  render: (item: Row) => ReactNode;
  /** Makes the column sortable. */
  sortValue?: (item: Row) => string | number;
  /** Included in the CSV export when given. */
  exportValue?: (item: Row) => string | number;
  align?: "right";
  /** Hidden on narrower screens that still show a table (phones show every field). */
  hideBelow?: "md" | "lg";
  /** Shown as the card heading on phones. One column per table. */
  primary?: boolean;
  nowrap?: boolean;
  /** Not shown in the table; only exported. */
  exportOnly?: boolean;
  /** Direction of the first click on this column's heading. */
  sortFirst?: "asc" | "desc";
};

export type Filter = {
  key: string;
  /** Text of the "everything" option, e.g. "All statuses". */
  label: string;
  options: { value: string; label: string }[];
  match: (item: Row, value: string) => boolean;
};

export type SummaryCard = {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: "warning" | "danger" | "success";
};

const RANGES = [
  { key: "all", label: "Any date" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom dates" },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

const PAGE_SIZES = [10, 25, 50, 100];

/** yyyy-mm-dd in India time. */
export function indiaDay(value: unknown) {
  if (typeof value !== "string" || !value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
}
function dayFromToday(days: number) {
  return indiaDay(new Date(Date.now() - days * 86400000).toISOString());
}

/** Distinct values of a field as filter options, labelled for people. */
export function optionsFrom(rows: Row[], value: (item: Row) => string, label: (value: string) => string) {
  return [...new Set(rows.map(value).filter(Boolean))]
    .sort()
    .map((entry) => ({ value: entry, label: label(entry) }));
}

export function DataTable({
  rows,
  rowKey,
  columns: allColumns,
  filters = [],
  dateFilter,
  searchText,
  searchPlaceholder,
  initialSearch = "",
  summary,
  defaultSort,
  onOpen,
  actions,
  selection,
  noun,
  exportName,
  rowClassName,
  footer,
}: {
  rows: Row[];
  rowKey: (item: Row) => string;
  columns: Column[];
  filters?: Filter[];
  dateFilter?: { label: string; value: (item: Row) => unknown };
  searchText: (item: Row) => string;
  searchPlaceholder: string;
  initialSearch?: string;
  summary?: (filtered: Row[]) => SummaryCard[];
  defaultSort: { key: string; dir: "asc" | "desc" };
  onOpen?: (item: Row) => void;
  actions?: (item: Row) => ReactNode;
  selection?: { selected: Set<string>; onChange: (next: Set<string>) => void };
  noun: [string, string];
  exportName: string;
  rowClassName?: (item: Row) => string | undefined;
  /** Shown under the page buttons, e.g. a button that loads older records. */
  footer?: ReactNode;
}) {
  const columns = allColumns.filter((column) => !column.exportOnly);
  const [search, setSearch] = useState(initialSearch);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [range, setRange] = useState<RangeKey>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortKey, setSortKey] = useState(defaultSort.key);
  const [sortDir, setSortDir] = useState(defaultSort.dir);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);

  // The top search bar can open this page with a search already typed.
  useEffect(() => setSearch(initialSearch), [initialSearch]);
  useEffect(() => setPage(1), [search, chosen, range, from, to, pageSize, sortKey, sortDir]);

  const [rangeFrom, rangeTo] = useMemo(() => {
    const today = dayFromToday(0);
    if (range === "today") return [today, today];
    if (range === "7d") return [dayFromToday(6), today];
    if (range === "30d") return [dayFromToday(29), today];
    if (range === "month") return [`${today.slice(0, 8)}01`, today];
    if (range === "custom") return [from, to];
    return ["", ""];
  }, [range, from, to]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const digits = query.replace(/\D/g, "");
    const result = rows.filter((item) => {
      for (const filter of filters) {
        const value = chosen[filter.key];
        if (value && value !== "all" && !filter.match(item, value)) return false;
      }
      if (dateFilter && (rangeFrom || rangeTo)) {
        const day = indiaDay(dateFilter.value(item));
        if (!day || (rangeFrom && day < rangeFrom) || (rangeTo && day > rangeTo)) return false;
      }
      if (!query) return true;
      const text = searchText(item).toLowerCase();
      return text.includes(query) || (digits.length >= 4 && text.replace(/\D/g, "").includes(digits));
    });
    const column = columns.find((entry) => entry.key === sortKey);
    if (!column?.sortValue) return result;
    const direction = sortDir === "asc" ? 1 : -1;
    const value = column.sortValue;
    return result.sort((a, b) => {
      const one = value(a);
      const two = value(b);
      // Empty values always go last.
      if (one === "" && two !== "") return 1;
      if (two === "" && one !== "") return -1;
      const order = typeof one === "number" && typeof two === "number" ? one - two : String(one).localeCompare(String(two));
      return order * direction;
    });
  }, [rows, filters, chosen, dateFilter, rangeFrom, rangeTo, search, searchText, columns, sortKey, sortDir]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const start = (current - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);
  const filtersOn = Boolean(search) || range !== "all" || Object.values(chosen).some((value) => value && value !== "all");
  const cards = summary?.(filtered) ?? [];

  const sortBy = (key: string) => {
    if (sortKey === key) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else {
      setSortKey(key);
      setSortDir(columns.find((column) => column.key === key)?.sortFirst ?? "asc");
    }
  };
  const clear = () => {
    setSearch("");
    setChosen({});
    setRange("all");
    setFrom("");
    setTo("");
  };
  const exportCsv = () => {
    const exported = allColumns.filter((column) => column.exportValue);
    const lines = filtered.map((item) =>
      exported.map((column) => JSON.stringify(column.exportValue!(item) ?? "")).join(","),
    );
    const csv = "﻿" + [exported.map((column) => JSON.stringify(column.label)).join(","), ...lines].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aasai-talk-${exportName}-${dayFromToday(0)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pageKeys = visible.map(rowKey);
  const allOnPage = Boolean(selection) && pageKeys.length > 0 && pageKeys.every((key) => selection!.selected.has(key));
  const togglePage = () => {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const key of pageKeys) {
      if (allOnPage) next.delete(key);
      else next.add(key);
    }
    selection.onChange(next);
  };
  const toggleRow = (key: string, on: boolean) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (on) next.add(key);
    else next.delete(key);
    selection.onChange(next);
  };

  const pageNumbers: (number | "gap")[] = [];
  for (let n = 1; n <= pages; n++) {
    if (n === 1 || n === pages || Math.abs(n - current) <= 1) pageNumbers.push(n);
    else if (pageNumbers[pageNumbers.length - 1] !== "gap") pageNumbers.push("gap");
  }
  const columnCount = columns.length + (selection ? 1 : 0) + (actions ? 1 : 0) + 1;
  const hideClass = (column: Column) => (column.hideBelow ? `hide-below-${column.hideBelow}` : "");

  return (
    <div className="data-table-view">
      {cards.length > 0 && (
        <div className="data-summary" aria-label={`Totals for the ${noun[1]} shown`}>
          {cards.map((card) => (
            <div key={card.label} className={card.tone ? `is-${card.tone}` : undefined}>
              <span>{card.label}</span>
              <strong>{card.value}</strong>
              {card.note && <small>{card.note}</small>}
            </div>
          ))}
        </div>
      )}

      <div className="data-filters">
        <label className="tool-search data-filters__search">
          <Icon name="search" size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
        </label>
        {filters.map((filter) => (
          <select
            key={filter.key}
            aria-label={filter.label}
            value={chosen[filter.key] || "all"}
            onChange={(event) => setChosen({ ...chosen, [filter.key]: event.target.value })}
          >
            <option value="all">{filter.label}</option>
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        ))}
        {dateFilter && (
          <select aria-label={dateFilter.label} value={range} onChange={(event) => setRange(event.target.value as RangeKey)}>
            {RANGES.map((option) => (
              <option key={option.key} value={option.key}>
                {option.key === "all" ? dateFilter.label : option.label}
              </option>
            ))}
          </select>
        )}
        {dateFilter && range === "custom" && (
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
        <div className="data-filters__actions">
          {filtersOn && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={clear}>Clear filters</button>
          )}
          <button type="button" className="btn btn--ghost btn--sm" onClick={exportCsv} disabled={!filtered.length}>
            <Icon name="download" size={15} /> Export {count(filtered.length)}
          </button>
        </div>
      </div>

      <div className="data-table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              {selection && (
                <th className="data-table__select">
                  <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select every row on this page" />
                </th>
              )}
              <th className="num hide-below-lg">#</th>
              {columns.map((column) => (
                <th
                  key={column.key}
                  className={[column.align === "right" ? "num" : "", hideClass(column)].join(" ").trim() || undefined}
                  aria-sort={column.sortValue && sortKey === column.key ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
                >
                  {column.sortValue ? (
                    <button type="button" onClick={() => sortBy(column.key)}>
                      {column.label}
                      <span className="data-table__sort" aria-hidden="true">
                        {sortKey === column.key ? (sortDir === "asc" ? "▲" : "▼") : "↕"}
                      </span>
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
              {actions && <th className="data-table__actions-head">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map((item, index) => {
              const key = rowKey(item);
              return (
                <tr
                  key={key}
                  className={rowClassName?.(item)}
                  tabIndex={onOpen ? 0 : undefined}
                  onClick={onOpen ? () => onOpen(item) : undefined}
                  onKeyDown={(event) => {
                    if (onOpen && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                      event.preventDefault();
                      onOpen(item);
                    }
                  }}
                >
                  {selection && (
                    <td className="data-table__select" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selection.selected.has(key)}
                        onChange={(event) => toggleRow(key, event.target.checked)}
                        aria-label="Select this row"
                      />
                    </td>
                  )}
                  <td className="num muted hide-below-lg">{start + index + 1}</td>
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      data-label={column.label}
                      className={[
                        column.align === "right" ? "num" : "",
                        column.nowrap ? "nowrap" : "",
                        column.primary ? "data-table__primary" : "",
                        hideClass(column),
                      ].join(" ").trim() || undefined}
                    >
                      {column.render(item)}
                    </td>
                  ))}
                  {actions && (
                    <td className="data-table__actions" onClick={(event) => event.stopPropagation()}>
                      {actions(item)}
                    </td>
                  )}
                </tr>
              );
            })}
            {!visible.length && (
              <tr className="data-table__empty-row">
                <td colSpan={columnCount} className="data-table__empty">
                  {filtersOn ? `No ${noun[1]} match these filters.` : `No ${noun[1]} yet.`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="data-table-pager">
        <span className="muted">
          {filtered.length
            ? `Showing ${count(start + 1)}–${count(start + visible.length)} of ${count(filtered.length)} ${filtered.length === 1 ? noun[0] : noun[1]}`
            : `Showing 0 ${noun[1]}`}
          {filtered.length !== rows.length ? ` (filtered from ${count(rows.length)})` : ""}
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
      {footer && <div className="data-table-footer">{footer}</div>}
    </div>
  );
}
