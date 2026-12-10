import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/* ---------- Formatting ---------- */

const rupeeFormat = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** ₹ amount from paise, with Indian digit grouping (₹45,890). */
export function rupees(paise: unknown) {
  return rupeeFormat.format(Number(paise || 0) / 100);
}

/** Whole number with Indian digit grouping (68,250). */
export function count(value: unknown) {
  return Number(value || 0).toLocaleString("en-IN");
}

export function initials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "?";
  return (words[0][0] + (words[1]?.[0] || "")).toUpperCase();
}

/** "2026-12-08T10:00" in the admin's own time zone, for datetime-local inputs. */
export function toLocalInput(iso: unknown) {
  if (typeof iso !== "string" || !iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/** A datetime-local value (local time, no zone) as a full ISO timestamp. */
export function fromLocalInput(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function relativeTime(value: unknown) {
  if (typeof value !== "string" || !value) return "";
  const date = Date.parse(value);
  if (Number.isNaN(date)) return "";
  const seconds = Math.round((Date.now() - date) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** Colour family for a status word, used by <StatusPill>. */
export function statusTone(status: string) {
  const value = status.toLowerCase().replaceAll("_", " ");
  if (/^(approved|active|captured|completed|resolved|ended|verified|online|live|credited|paid)/.test(value))
    return "success";
  if (/^(pending|new|open|created|authorized|in review|under review|processing|connected|in progress|scheduled|overdue)/.test(value))
    return "warning";
  if (/^(rejected|failed|archived|deleted|expired|refunded|missed|declined|blocked|cancelled)/.test(value))
    return "danger";
  if (/^(inactive|paused|offline|closed)/.test(value)) return "muted";
  return "info";
}

/* ---------- Small components ---------- */

export function StatusPill({
  status,
  label,
  tone,
}: {
  status: string;
  label?: string;
  tone?: string;
}) {
  const text = label ?? status.replaceAll("_", " ");
  return (
    <span className={`pill pill--${tone ?? statusTone(status)}`}>
      {text ? text[0].toUpperCase() + text.slice(1) : "—"}
    </span>
  );
}

export function Avatar({
  name,
  src,
  size = 40,
}: {
  name: string;
  src?: unknown;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const url = typeof src === "string" && src && !failed ? src : "";
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {url ? (
        <img src={url} alt="" onError={() => setFailed(true)} />
      ) : (
        initials(name)
      )}
    </span>
  );
}

const iconPaths: Record<string, ReactNode> = {
  overview: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  performance: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  calls: (
    <path d="M7.2 3.8 10 7.4 8.3 9.6a15 15 0 0 0 6.1 6.1l2.2-1.7 3.6 2.8-.9 3.3a2 2 0 0 1-2.2 1.4A19 19 0 0 1 2.5 6.9a2 2 0 0 1 1.4-2.2l3.3-.9Z" />
  ),
  hosts: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
      <path d="m17.5 3.5.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8Z" />
    </>
  ),
  payouts: (
    <>
      <rect x="2.5" y="6" width="19" height="13" rx="2" />
      <path d="M2.5 10h19M7 15h3" />
    </>
  ),
  payments: (
    <>
      <path d="M6 4h12M6 8h12M9 4c4 0 5 4 0 4H6l8 12" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
      <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 20a6.5 6.5 0 0 0-3-5.5" />
    </>
  ),
  deletions: (
    <>
      <path d="M4 7h16M10 11v6M14 11v6" />
      <path d="M6 7l1 13h10l1-13M9 7V4h6v3" />
    </>
  ),
  reports: (
    <>
      <path d="M12 3 3 7v5c0 5 4 8 9 9 5-1 9-4 9-9V7Z" />
      <path d="M12 8v5M12 16.5h.01" />
    </>
  ),
  support: (
    <>
      <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2v-6.5A7.5 7.5 0 1 1 20 11.5Z" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5M12 16h.01" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
    </>
  ),
  access: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
    </>
  ),
  audit: (
    <>
      <path d="M8 3h8l4 4v14H4V3h4" />
      <path d="M8 11h8M8 15h8M8 7h4" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  refresh: <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />,
  download: <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  logout: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  check: <path d="m5 12 5 5 9-10" />,
  bell: (
    <>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </>
  ),
  alert: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5h.01" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  doc: (
    <>
      <path d="M7 3h7l5 5v13H7Z" />
      <path d="M14 3v5h5" />
    </>
  ),
  shield: <path d="M12 3 4 6.5v5.5c0 4.5 3.4 7.8 8 9 4.6-1.2 8-4.5 8-9V6.5Z" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  trend: <path d="m3 17 6-6 4 4 8-8M15 7h6v6" />,
  wallet: (
    <>
      <path d="M4 7h15a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12v3" />
      <path d="M16.5 13.5h.01" />
    </>
  ),
  sidebar: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
    </>
  ),
  live: (
    <>
      <circle cx="12" cy="12" r="2" />
      <path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" />
    </>
  ),
  table: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M3 15h18M10 4v16" />
    </>
  ),
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[name] ?? iconPaths.overview}
    </svg>
  );
}

/* ---------- Toasts ---------- */

type Toast = { id: number; tone: "success" | "error" | "info"; message: string };
type ToastApi = {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
};
const ToastContext = createContext<ToastApi | null>(null);

export function useToast() {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast must be used inside <UiProvider>.");
  return api;
}

/* ---------- Confirm dialog ---------- */

export type ConfirmOptions = {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "primary";
  /** Ask for a note. "required" blocks confirming until a note is written. */
  note?: "optional" | "required";
  noteLabel?: string;
  notePlaceholder?: string;
  /** The user must type this word (for example DELETE) to confirm. */
  typeToConfirm?: string;
};
export type ConfirmResult = { confirmed: boolean; note: string };
type ConfirmRequest = ConfirmOptions & { resolve: (result: ConfirmResult) => void };
const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<ConfirmResult>) | null>(null);

/** Promise-based in-app replacement for window.confirm / window.prompt. */
export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm must be used inside <UiProvider>.");
  return confirm;
}

function ConfirmDialog({
  request,
  onDone,
}: {
  request: ConfirmRequest;
  onDone: (result: ConfirmResult) => void;
}) {
  const [note, setNote] = useState("");
  const [typed, setTyped] = useState("");
  const firstField = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const confirmButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    (firstField.current ?? confirmButton.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDone({ confirmed: false, note: "" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);
  const ready =
    (request.note !== "required" || note.trim().length > 0) &&
    (!request.typeToConfirm ||
      typed.trim().toUpperCase() === request.typeToConfirm.toUpperCase());
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={() => onDone({ confirmed: false, note: "" })}>
      <section
        className={`modal confirm-modal confirm-modal--${request.tone ?? "primary"}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="confirm-modal__icon">
          <Icon name={request.tone === "danger" ? "alert" : "check"} size={22} />
        </div>
        <h2 id="confirm-title">{request.title}</h2>
        {request.message && <div className="confirm-modal__message">{request.message}</div>}
        {request.note && (
          <label className="field">
            <span>
              {request.noteLabel ?? "Note"}
              {request.note === "optional" && <small> · optional</small>}
            </span>
            <textarea
              ref={(element) => {
                firstField.current = element;
              }}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={request.notePlaceholder}
              rows={3}
              maxLength={2000}
            />
          </label>
        )}
        {request.typeToConfirm && (
          <label className="field">
            <span>
              Type <b>{request.typeToConfirm}</b> to confirm
            </span>
            <input
              ref={(element) => {
                if (!request.note) firstField.current = element;
              }}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
            />
          </label>
        )}
        <div className="modal__actions">
          <button className="btn btn--ghost" onClick={() => onDone({ confirmed: false, note: "" })}>
            {request.cancelLabel ?? "Cancel"}
          </button>
          <button
            ref={confirmButton}
            className={`btn ${request.tone === "danger" ? "btn--danger" : "btn--primary"}`}
            disabled={!ready}
            onClick={() => onDone({ confirmed: true, note: note.trim() })}
          >
            {request.confirmLabel ?? "Confirm"}
          </button>
        </div>
      </section>
    </div>
  );
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const nextId = useRef(1);
  const push = useCallback((tone: Toast["tone"], message: string) => {
    const id = nextId.current++;
    setToasts((current) => [...current.slice(-3), { id, tone, message }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      tone === "error" ? 8000 : 4500,
    );
  }, []);
  const [api] = useState<ToastApi>(() => ({
    success: (message) => push("success", message),
    error: (message) => push("error", message),
    info: (message) => push("info", message),
  }));
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<ConfirmResult>((resolve) => setRequest({ ...options, resolve })),
    [],
  );
  const finish = useCallback(
    (result: ConfirmResult) => {
      setRequest((current) => {
        current?.resolve(result);
        return null;
      });
    },
    [],
  );
  return (
    <ToastContext.Provider value={api}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        {request && <ConfirmDialog key={request.title} request={request} onDone={finish} />}
        <div className="toasts" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast toast--${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>
              <Icon name={toast.tone === "error" ? "alert" : "check"} />
              <span>{toast.message}</span>
              <button
                aria-label="Dismiss"
                onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}
