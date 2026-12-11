import { formatDateTime } from "./lib/api";
import { Avatar, count, rupees } from "./ui";
import { DataTable, type Column, type Row } from "./data-table";

type StatusInfo = { label: string; note: string; tone: string };

// Payment states as admins think of them, in the order the filter lists them.
const STATUS_OPTIONS = [
  { value: "paid", label: "Paid · wallet credited" },
  { value: "credit-pending", label: "Paid · wallet credit pending" },
  { value: "created", label: "Not confirmed" },
  { value: "authorized", label: "Authorized · capture pending" },
  { value: "failed", label: "Payment failed" },
  { value: "expired", label: "Order expired" },
  { value: "refunded", label: "Refunded" },
];

function statusKey(item: Row) {
  const status = String(item.status || "").toLowerCase();
  if (status === "captured") return item.credited_at ? "paid" : "credit-pending";
  return status;
}
function profileOf(item: Row) {
  return item.profile && typeof item.profile === "object" ? (item.profile as Row) : {};
}
function memberName(item: Row) {
  return String(profileOf(item).display_name || item.phone || "Unknown member");
}
function packLabel(item: Row) {
  return `₹${Number(item.amount_paise || 0) / 100} · ${Number(item.coins || 0)} coins`;
}
const dateText = (value: unknown) => (value ? formatDateTime(String(value)) : "");

export function PaymentsTable({
  items,
  statusOf,
  onOpen,
  initialSearch,
}: {
  items: Row[];
  statusOf: (item: Row) => StatusInfo;
  onOpen: (item: Row) => void;
  initialSearch?: string;
}) {
  const packs = [...new Map(items.map((item) => [packLabel(item), Number(item.amount_paise || 0)])).entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([label]) => ({ value: label, label }));

  const columns: Column[] = [
    {
      key: "date", label: "Date & time", nowrap: true, sortFirst: "desc",
      render: (item) => dateText(item.created_at),
      sortValue: (item) => String(item.created_at || ""),
      exportValue: (item) => dateText(item.created_at),
    },
    {
      key: "member", label: "Member", primary: true,
      render: (item) => (
        <span className="data-table__person">
          <Avatar name={memberName(item)} src={profileOf(item).avatar_url} size={30} />
          <span>
            <strong>{memberName(item)}</strong>
            <small>{String(item.phone || "")}</small>
          </span>
        </span>
      ),
      sortValue: (item) => memberName(item).toLowerCase(),
      exportValue: memberName,
    },
    { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: (item) => String(item.phone || "") },
    {
      key: "amount", label: "Amount", align: "right", nowrap: true, sortFirst: "desc",
      render: (item) => rupees(item.amount_paise),
      sortValue: (item) => Number(item.amount_paise || 0),
      exportValue: (item) => Number(item.amount_paise || 0) / 100,
    },
    {
      key: "coins", label: "Coins", align: "right", sortFirst: "desc",
      render: (item) => count(item.coins),
      sortValue: (item) => Number(item.coins || 0),
      exportValue: (item) => Number(item.coins || 0),
    },
    {
      key: "status", label: "Status",
      render: (item) => {
        const info = statusOf(item);
        return <span className={`pill pill--${info.tone === "failed" ? "danger" : info.tone}`} title={info.note}>{info.label}</span>;
      },
      sortValue: (item) => statusOf(item).label,
      exportValue: (item) => statusOf(item).label,
    },
    {
      key: "order", label: "Cashfree order", hideBelow: "lg",
      render: (item) => <span className="mono" title={String(item.provider_order_id || "")}>{String(item.provider_order_id || "—")}</span>,
      exportValue: (item) => String(item.provider_order_id || ""),
    },
    {
      key: "reference", label: "Payment reference", hideBelow: "lg",
      render: (item) => <span className="mono" title={String(item.provider_payment_id || "")}>{String(item.provider_payment_id || "—")}</span>,
      exportValue: (item) => String(item.provider_payment_id || ""),
    },
    {
      key: "credited", label: "Wallet credited", nowrap: true, hideBelow: "md", sortFirst: "desc",
      render: (item) => (item.credited_at ? dateText(item.credited_at) : <span className="muted">Not credited</span>),
      sortValue: (item) => String(item.credited_at || ""),
      exportValue: (item) => dateText(item.credited_at),
    },
  ];

  return (
    <DataTable
      rows={items}
      rowKey={(item) => String(item.id)}
      columns={columns}
      filters={[
        { key: "status", label: "All statuses", options: STATUS_OPTIONS, match: (item, value) => statusKey(item) === value },
        { key: "pack", label: "All coin packs", options: packs, match: (item, value) => packLabel(item) === value },
      ]}
      dateFilter={{ label: "Any date", value: (item) => item.created_at }}
      searchText={(item) =>
        [memberName(item), item.phone, item.provider_order_id, item.provider_payment_id, item.id, Number(item.amount_paise || 0) / 100, item.coins].join(" ")
      }
      searchPlaceholder="Search name, phone, order ID or payment reference"
      initialSearch={initialSearch}
      defaultSort={{ key: "date", dir: "desc" }}
      onOpen={onOpen}
      noun={["payment", "payments"]}
      exportName="payments"
      summary={(rows) => {
        const paid = rows.filter((item) => String(item.status) === "captured");
        const creditPending = rows.filter((item) => statusKey(item) === "credit-pending").length;
        return [
          { label: "Orders", value: count(rows.length), note: `of ${count(items.length)} loaded` },
          {
            label: "Paid", value: count(paid.length), tone: "success",
            note: `${rupees(paid.reduce((sum, item) => sum + Number(item.amount_paise || 0), 0))} · ${count(paid.reduce((sum, item) => sum + Number(item.coins || 0), 0))} coins`,
          },
          { label: "Credit pending", value: count(creditPending), note: "Paid but coins not added", tone: creditPending ? "warning" : undefined },
          { label: "Not confirmed", value: count(rows.filter((item) => ["created", "authorized"].includes(statusKey(item))).length), note: "No payment received yet" },
          { label: "Failed or expired", value: count(rows.filter((item) => ["failed", "expired"].includes(statusKey(item))).length), note: "No coins added" },
        ];
      }}
    />
  );
}
