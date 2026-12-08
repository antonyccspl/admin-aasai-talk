import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "./lib/supabase";
import "./App.css";
import "./auth.css";
import "./admin-access.css";
import "./admin-create.css";
import "./admin-page-access.css";
import "./auth-enhancements.css";
import "./admin-security.css";
import "./admin-access-stack.css";
import "./responsive.css";
import "./live-workspace.css";
import "./sidebar-fix.css";
import "./compact-overview.css";
import "./portal-loader.css";
import "./dashboard-enhancements.css";
import "./performance-reports.css";
import "./admin-access-rework.css";
import "./admin-identity.css";
import "./admin-access-fix.css";
import "./global-search.css";
import "./performance-alignment.css";
import "./report-center.css";
import "./offers.css";
import "./compact-portal.css";
import "./host-onboarding.css";
import "./live-presence.css";
import "./host-actions.css";

type Section =
  | "Overview"
  | "Performance"
  | "Call history"
  | "Hosts"
  | "Payouts"
  | "Payments"
  | "Users"
  | "Account deletions"
  | "Reports"
  | "Support"
  | "Coin packs"
  | "Admin access"
  | "Audit log";
type AdminInfo = {
  id: string;
  email: string;
  role: "super_admin" | "finance_admin" | "moderator" | "support";
  pages: Section[];
};
type AdminAccount = {
  id: string;
  email: string;
  created_at: string;
  email_confirmed_at: string | null;
  role: "super_admin" | "finance_admin" | "moderator" | "support" | null;
  active: boolean;
  page_access: Section[];
};
type PayoutAction = {
  item: Record<string, unknown>;
  mode: "review" | "complete" | "reject" | "failed";
};
const STANDARD_COINS_PER_RUPEE = 1.5;

const navigation: { name: Section; icon: string; count?: string }[] = [
  { name: "Overview", icon: "▦" },
  { name: "Performance", icon: "▥" },
  { name: "Call history", icon: "◴" },
  { name: "Hosts", icon: "♙" },
  { name: "Payouts", icon: "₹" },
  { name: "Payments", icon: "◫" },
  { name: "Users", icon: "◎" },
  { name: "Account deletions", icon: "⌫" },
  { name: "Reports", icon: "◈" },
  { name: "Support", icon: "?" },
  { name: "Coin packs", icon: "◌" },
  { name: "Admin access", icon: "◉" },
  { name: "Audit log", icon: "◷" },
];
const rolePages: Record<AdminInfo["role"], Section[]> = {
  super_admin: [
    "Overview",
    "Performance",
    "Call history",
    "Hosts",
    "Payouts",
    "Payments",
    "Users",
    "Account deletions",
    "Reports",
    "Support",
    "Coin packs",
    "Admin access",
    "Audit log",
  ],
  finance_admin: ["Overview", "Call history", "Payouts", "Payments", "Coin packs"],
  moderator: ["Overview", "Hosts", "Users", "Reports", "Support"],
  support: ["Overview", "Users", "Account deletions", "Support"],
};

function sectionFromUrl(): Section {
  const page = new URLSearchParams(window.location.search).get("page");
  return navigation.some((item) => item.name === page)
    ? (page as Section)
    : "Overview";
}

function persistSection(section: Section) {
  const url = new URL(window.location.href);
  if (section === "Overview") url.searchParams.delete("page");
  else url.searchParams.set("page", section);
  window.history.replaceState(
    { page: section },
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}
function formatTalkDuration(seconds: unknown) {
  const safeSeconds = Math.max(0, Number(seconds) || 0);
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = (safeSeconds % 3600) / 60;
  const minuteText = minutes.toLocaleString("en-IN", {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
  return hours ? `${hours}h ${minuteText}m` : `${minuteText} min`;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [access, setAccess] = useState<"loading" | "allowed" | "denied">(
    "loading",
  );
  const [adminInfo, setAdminInfo] = useState<AdminInfo | null>(null);
  const [section, setSection] = useState<Section>(sectionFromUrl);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<Record<string, unknown>[]>(
    [],
  );
  const [signingOut, setSigningOut] = useState(false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const sectionTitle = useMemo(
    () => (section === "Overview" ? "Operations overview" : section),
    [section],
  );
  useEffect(() => {
    if (!supabaseConfigured) return setAccess("denied");
    void supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => setSession(nextSession),
    );
    return () => listener.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) {
      setAccess("denied");
      return;
    }
    // A token refresh is normal when the tab regains focus. Keep a portal that
    // is already authorised on screen while its role is revalidated.
    if (!adminInfo) setAccess("loading");
    void fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-portal`,
      {
        method: "POST",
        headers: {
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.access_token}`,
        },
      },
    )
      .then(async (response) => {
        if (response.ok) return response.json();
        throw { status: response.status };
      })
      .then((data) => {
        setAdminInfo(data.admin);
        setAccess("allowed");
      })
      .catch((cause: unknown) => {
        const status =
          cause &&
          typeof cause === "object" &&
          "status" in cause &&
          typeof cause.status === "number"
            ? cause.status
            : 0;
        // A real authentication/authorisation rejection must still close the
        // portal. Temporary network errors must not blank an active session.
        if (status === 401 || status === 403 || !adminInfo) {
          setAdminInfo(null);
          setAccess("denied");
        } else setAccess("allowed");
      });
  }, [session]);
  useEffect(() => {
    const restoreSection = () => setSection(sectionFromUrl());
    window.addEventListener("popstate", restoreSection);
    return () => window.removeEventListener("popstate", restoreSection);
  }, []);
  useEffect(() => {
    persistSection(section);
  }, [section]);
  useEffect(() => {
    if (access === "allowed" && adminInfo && !adminInfo.pages.includes(section))
      setSection("Overview");
  }, [access, adminInfo, section]);
  useEffect(() => {
    if (!session || search.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    const timeout = window.setTimeout(() => {
      void adminRequest(session, "admin_search", { query: search })
        .then((data) => setSearchResults(data.items || []))
        .catch(() => setSearchResults([]));
    }, 220);
    return () => window.clearTimeout(timeout);
  }, [session, search]);
  if (!supabaseConfigured)
    return (
      <AccessCard
        title="Admin portal needs configuration"
        message="Copy .env.example to .env and add the same Supabase URL and publishable key used by Aasai Talk. Never add the service-role key."
      />
    );
  if (!session) return <Login />;
  if (access === "loading")
    return (
      <AccessCard
        title="Checking secure access"
        message="Verifying your administrator role on the server…"
      />
    );
  if (access === "denied")
    return (
      <AccessCard
        title="Admin access not granted"
        message="This account has not been approved by a Super Admin yet."
      />
    );
  const logout = async () => {
    setSigningOut(true);
    await supabase.auth.signOut();
    setAdminInfo(null);
    setSession(null);
    setAccess("denied");
    setSigningOut(false);
  };
  return (
    <main className={`admin-shell ${navigationOpen ? "navigation-open" : ""}`}>
      <button
        className="mobile-nav-backdrop"
        aria-label="Close navigation"
        onClick={() => setNavigationOpen(false)}
      />
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">A</span>
          <span>Aasai Talk</span>
        </div>
        <div className="portal-label">ADMIN PORTAL</div>
        <nav aria-label="Admin sections">
          {navigation
            .filter((item) => adminInfo?.pages.includes(item.name))
            .map((item) => (
              <button
                key={item.name}
                className={`nav-item ${section === item.name ? "selected" : ""}`}
                onClick={() => {
                  setSection(item.name);
                  setNavigationOpen(false);
                }}
              >
                <span className="nav-icon">{item.icon}</span>
                <span>{item.name}</span>
                {item.count && <span className="nav-count">{item.count}</span>}
              </button>
            ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-footer">
            <span className="status-dot" />
            Secure server actions only
          </div>
          <button
            className="logout-button"
            onClick={() => void logout()}
            disabled={signingOut}
          >
            {signingOut ? "Logging out…" : "↪  Log out"}
          </button>
        </div>
      </aside>
      <section className="content">
        <header className="topbar">
          <div className="page-title">
            <button
              className="mobile-menu-button"
              aria-label="Open navigation"
              aria-expanded={navigationOpen}
              onClick={() => setNavigationOpen(true)}
            >
              ☰
            </button>
            <div>
              <p className="eyebrow">AASAI TALK · ADMIN</p>
              <h1>{sectionTitle}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <div className="global-search">
              <label className="search">
                <span>⌕</span>
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search users, Hosts, payouts…"
                  aria-label="Search portal records"
                />
              </label>
              {searchResults.length > 0 && (
                <div className="search-results" role="listbox">
                  {searchResults.map((result, index) => (
                    <button
                      key={`${String(result.kind)}-${String(result.query)}-${index}`}
                      onClick={() => {
                        setSection(result.section as Section);
                        setSearch(String(result.query || ""));
                        setSearchResults([]);
                      }}
                    >
                      <span>{String(result.kind)}</span>
                      <strong>{String(result.title)}</strong>
                      <small>{String(result.subtitle)}</small>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div
              className="admin-identity"
              title={
                adminInfo?.role === "super_admin"
                  ? "Signed in as Super Admin"
                  : "Signed in as Staff Admin"
              }
            >
              <span className="admin-avatar">
                {adminInfo?.role === "super_admin" ? "SA" : "AD"}
              </span>
              <span className="admin-role-label">
                {adminInfo?.role === "super_admin"
                  ? "Super Admin"
                  : "Staff Admin"}
              </span>
            </div>
          </div>
        </header>
        {section === "Overview" ? (
          <Overview key={section} session={session} onNavigate={setSection} />
        ) : section === "Performance" ? (
          <PerformanceReports key={section} session={session} />
        ) : section === "Admin access" && adminInfo?.role === "super_admin" ? (
          <AdminAccess key={section} session={session} />
        ) : section === "Coin packs" ? (
          <SpecialOffers key={section} session={session} />
        ) : [
            "Hosts",
            "Call history",
            "Payouts",
            "Payments",
            "Users",
            "Account deletions",
            "Reports",
            "Support",
            "Audit log",
          ].includes(section) ? (
          <LiveWorkspace
            key={section}
            section={section as LiveSection}
            session={session}
            query={search}
            canCreateHost={adminInfo?.role === "super_admin"}
          />
        ) : (
          <QueuePage section={section} query={search} />
        )}
      </section>
    </main>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [action, setAction] = useState<"sign-in" | null>(null);
  const busy = action !== null;
  const signIn = async () => {
    setAction("sign-in");
    setMessage("");
    const result = await supabase.auth.signInWithPassword({ email, password });
    setAction(null);
    setMessage(result.error ? result.error.message : "Signed in successfully.");
  };
  const passwordIsValid = password.length >= 8;
  const emailIsValid = /^\S+@\S+\.\S+$/.test(email);
  const emailError = emailTouched && !emailIsValid;
  return (
    <div className="access-page">
      <section className="access-card login-card">
        <div className="login-brand">
          <span className="brand-mark">A</span>
          <div>
            <p className="eyebrow">AASAI TALK</p>
            <span>Secure admin portal</span>
          </div>
        </div>
        <h1>Welcome back</h1>
        <p className="login-intro">
          Sign in with the admin account created by your Super Admin.
        </p>
        <form
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            setEmailTouched(true);
            if (emailIsValid) void signIn();
          }}
        >
          <label className="auth-field">
            <span>Admin email</span>
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value.trimStart())}
              onBlur={() => setEmailTouched(true)}
              placeholder="name@example.com"
              type="email"
              inputMode="email"
              autoComplete="off"
              aria-invalid={emailError}
              required
              disabled={busy}
            />
            {emailError && (
              <small className="field-error">
                Enter a valid email address.
              </small>
            )}
          </label>
          <label className="auth-field">
            <span>Password</span>
            <span className="password-control">
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                type={showPassword ? "text" : "password"}
                autoComplete="off"
                minLength={8}
                required
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                disabled={busy}
              >
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </span>
          </label>
          <p className="password-help">
            Your access is based on the role and pages assigned by the Super
            Admin.
          </p>
          <button
            className="primary-button access-button"
            type="submit"
            disabled={busy || !emailIsValid || !passwordIsValid}
          >
            {action === "sign-in" ? (
              <>
                <span className="button-loader" aria-hidden="true" />
                Logging in…
              </>
            ) : (
              "Login"
            )}
          </button>
        </form>
        {message && (
          <p className="login-message" role="status" aria-live="polite">
            {message}
          </p>
        )}
        <p className="login-footer">
          Protected access · Actions are audit logged
        </p>
      </section>
    </div>
  );
}
function AccessCard({ title, message }: { title: string; message: string }) {
  return (
    <div className="access-page">
      <section className="access-card">
        <span className="brand-mark">A</span>
        <p className="eyebrow">AASAI TALK · SECURE ADMIN</p>
        <h1>{title}</h1>
        <p>{message}</p>
        {title === "Checking secure access" && (
          <PortalLoader label="Verifying access" compact />
        )}
      </section>
    </div>
  );
}
function PortalLoader({
  label = "Loading live data",
  compact = false,
}: {
  label?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`portal-loader ${compact ? "compact" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="loader-mark">
        <i />
        <i />
        <i />
      </span>
      <div>
        <strong>{label}</strong>
        <small>Securely connecting to Aasai Talk</small>
      </div>
    </div>
  );
}

function Overview({
  session,
  onNavigate,
}: {
  session: Session;
  onNavigate: (section: Section) => void;
}) {
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);
  const [presence, setPresence] = useState<{
    counts: { hosts: number; male_users: number };
    hosts: Record<string, unknown>[];
    male_users: Record<string, unknown>[];
    checked_at: string;
  } | null>(null);
  const [presenceError, setPresenceError] = useState("");
  const [presenceRefreshing, setPresenceRefreshing] = useState(false);
  const presenceRequest = useRef<Promise<void> | null>(null);
  const [range, setRange] = useState<"7" | "30" | "90" | "all" | "custom">(
    "30",
  );
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (range === "custom" && (!startDate || !endDate)) return;
    setMetrics(null);
    void (async () => {
      try {
        const response = await adminRequest(
          session,
          "dashboard",
          range === "all"
            ? { all_time: true }
            : range === "custom"
              ? { start_date: startDate, end_date: endDate }
              : { days: Number(range) },
        );
        setMetrics(response.metrics || {});
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load live dashboard data.",
        );
      }
    })();
  }, [session, range, startDate, endDate]);
  const refreshPresence = useCallback(async () => {
    if (presenceRequest.current) return presenceRequest.current;
    setPresenceRefreshing(true);
    const request = (async () => {
      try {
        const response = await adminRequest(session, "live_presence");
        setPresence({
          counts: {
            hosts: Number(response.counts?.hosts || 0),
            male_users: Number(response.counts?.male_users || 0),
          },
          hosts: Array.isArray(response.hosts) ? response.hosts : [],
          male_users: Array.isArray(response.male_users)
            ? response.male_users
            : [],
          checked_at: String(response.checked_at || ""),
        });
        setPresenceError("");
      } catch (cause) {
        setPresenceError(
          cause instanceof Error
            ? cause.message
            : "Unable to refresh online members.",
        );
      } finally {
        setPresenceRefreshing(false);
        presenceRequest.current = null;
      }
    })();
    presenceRequest.current = request;
    return request;
  }, [session]);
  useEffect(() => {
    void refreshPresence();
    const interval = window.setInterval(() => void refreshPresence(), 30000);
    return () => window.clearInterval(interval);
  }, [refreshPresence]);
  if (!metrics && !error)
    return (
      <section className="panel page-loader-panel">
        <PortalLoader label="Preparing your operations overview" />
      </section>
    );
  const live = metrics || {};
  const pending = (live.hosts_pending || 0) + (live.payouts_pending || 0);
  const queue = [
    [
      "Host applications",
      `${live.hosts_pending ?? "…"} awaiting review`,
      "Review Hosts",
      "Hosts",
    ],
    [
      "Withdrawal requests",
      `${live.payouts_pending ?? "…"} awaiting finance review`,
      "Review payouts",
      "Payouts",
    ],
    [
      "User reports",
      `${live.safety_pending ?? "…"} reports require action`,
      "Open reports",
      "Reports",
    ],
  ] as const;
  const rangeLabel =
    range === "all"
      ? "All-time"
      : range === "custom"
        ? "Selected dates"
        : `Last ${range} days`;
  const revenue = Number(live.revenue_paise || 0) / 100;
  const earnings = Number(live.host_earnings_paise || 0) / 100;
  const withdrawn = Number(live.withdrawals_completed_paise || 0) / 100;
  const paid = Math.max(revenue, earnings, 1);
  const onlineList = (
    title: string,
    eyebrow: string,
    members: Record<string, unknown>[],
    total: number,
    target: "Hosts" | "Users",
  ) => (
    <section className="presence-list">
      <header>
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h3>{title}</h3>
        </div>
        <strong>{total.toLocaleString("en-IN")}</strong>
      </header>
      {members.length ? (
        <div className="presence-members">
          {members.map((member) => {
            const name = String(
              member.display_name || member.username || "Member",
            );
            const username = String(member.username || "");
            return (
              <article className="presence-member" key={String(member.phone)}>
                <span className="presence-dot" aria-label="Online" />
                <div>
                  <strong>{name}</strong>
                  <span>
                    {String(member.phone || "")}
                    {username ? ` · @${username}` : ""}
                  </span>
                </div>
                <time dateTime={String(member.last_seen_at || "")}>
                  {member.last_seen_at
                    ? new Date(String(member.last_seen_at)).toLocaleTimeString(
                        "en-IN",
                        { hour: "2-digit", minute: "2-digit" },
                      )
                    : ""}
                </time>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="presence-empty">
          {total > 0
            ? "Individual profiles aren’t available with your admin access."
            : "No one is online right now."}
        </p>
      )}
      {members.length > 0 && (
        <button className="text-button" onClick={() => onNavigate(target)}>
          Open {target.toLowerCase()} →
        </button>
      )}
    </section>
  );
  return (
    <div className="page-grid">
      <section className="hero-card">
        <div>
          <p className="eyebrow accent">LIVE OPERATIONS</p>
          <h2>
            Aasai Talk
            <br />
            at a glance.
          </h2>
          <p className="hero-copy">
            Live data from your app: users, Hosts, payments, and reports needing
            a decision.
          </p>
          <div className="dashboard-filter">
            <select
              className="dashboard-range"
              value={range}
              onChange={(event) => setRange(event.target.value as typeof range)}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="all">All time</option>
              <option value="custom">Custom date range</option>
            </select>
            {range === "custom" && (
              <span className="dashboard-dates">
                <input
                  aria-label="Start date"
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
                <span>to</span>
                <input
                  aria-label="End date"
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(event) => setEndDate(event.target.value)}
                />
              </span>
            )}
          </div>
        </div>
        <div className="hero-orb">✓</div>
      </section>
      <section className="metrics">
        <Metric
          label="Revenue"
          value={`₹${revenue}`}
          note={`${rangeLabel} captured payments`}
          tone="coral"
        />
        <Metric
          label="Coin sales"
          value={String(live.coins_sold ?? 0)}
          note="Captured payment coins"
          tone="gold"
        />
        <Metric
          label="Talk time"
          value={formatTalkDuration(live.call_seconds)}
          note="Connected call duration"
          tone="violet"
        />
        <Metric
          label="Host earnings"
          value={`₹${earnings}`}
          note="Recorded earnings"
          tone="mint"
        />
        <Metric
          label="Paid to Hosts"
          value={`₹${withdrawn}`}
          note={`${live.withdrawals_completed ?? 0} completed withdrawal${Number(live.withdrawals_completed || 0) === 1 ? "" : "s"}`}
          tone="violet"
        />
        <Metric
          label="New users"
          value={String(live.new_users ?? 0)}
          note={`${rangeLabel} registrations`}
          tone="coral"
        />
        <Metric
          label="Pending approvals"
          value={String(pending)}
          note="Hosts and withdrawals"
          tone="gold"
        />
        <Metric
          label="Active Hosts"
          value={String(live.active_hosts ?? "…")}
          note="Approved Host profiles"
          tone="violet"
        />
        <Metric
          label="Open reports"
          value={String(live.safety_pending ?? "…")}
          note="Reports needing review"
          tone="mint"
        />
      </section>
      <section className="panel live-presence-panel">
        <div className="presence-heading">
          <div>
            <p className="eyebrow">RIGHT NOW</p>
            <h2>Online members</h2>
            <p>Active app sessions with a heartbeat in the last minute.</p>
          </div>
          <div className="presence-refresh">
            {presence?.checked_at && (
              <span>
                Updated{" "}
                {new Date(presence.checked_at).toLocaleTimeString("en-IN", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
            <button
              className="outline-button"
              onClick={() => void refreshPresence()}
              disabled={presenceRefreshing}
            >
              {presenceRefreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        {presenceError && (
          <p className="presence-error" role="alert">
            {presence
              ? `Could not refresh live presence. Showing the last successful update. ${presenceError}`
              : presenceError}
          </p>
        )}
        {presence ? (
          <div className="presence-grid">
            {onlineList(
              "Hosts online",
              "HOSTS",
              presence.hosts,
              presence.counts.hosts,
              "Hosts",
            )}
            {onlineList(
              "Male users online",
              "MALE USERS",
              presence.male_users,
              presence.counts.male_users,
              "Users",
            )}
          </div>
        ) : (
          !presenceError && (
            <p className="presence-loading">Loading current online members…</p>
          )
        )}
      </section>
      <section className="panel queue-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">PRIORITY QUEUE</p>
            <h2>Needs your attention</h2>
          </div>
          <button className="text-button" onClick={() => onNavigate("Hosts")}>
            View all
          </button>
        </div>
        {queue.map(([title, description, action, target], index) => (
          <div className="queue-row" key={title}>
            <span className={`queue-index i-${index + 1}`}>0{index + 1}</span>
            <div>
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
            <button
              className="outline-button"
              onClick={() => onNavigate(target)}
            >
              {action} →
            </button>
          </div>
        ))}
      </section>
      <section className="panel dashboard-visual">
        <div>
          <p className="eyebrow">PERIOD SNAPSHOT</p>
          <h2>Revenue and Host earnings</h2>
        </div>
        <div className="snapshot-bars">
          <p>
            <span>Captured revenue</span>
            <b>₹{revenue}</b>
            <i>
              <em
                style={{ width: `${Math.max(5, (revenue / paid) * 100)}%` }}
              />
            </i>
          </p>
          <p>
            <span>Host earnings</span>
            <b>₹{earnings}</b>
            <i>
              <em
                style={{ width: `${Math.max(5, (earnings / paid) * 100)}%` }}
              />
            </i>
          </p>
        </div>
        <button
          className="outline-button"
          onClick={() => onNavigate("Performance")}
        >
          Open report center →
        </button>
      </section>
      {error && <p className="login-message">{error}</p>}
    </div>
  );
}
function SuperAdminSecurity({ session }: { session: Session }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password !== confirmPassword)
      return setMessage("The passwords do not match.");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-portal`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ action: "change_own_password", password }),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Unable to change password.");
      setPassword("");
      setConfirmPassword("");
      setMessage("Super Admin password changed successfully.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to change password.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="panel security-form">
      <p className="eyebrow">SUPER ADMIN ONLY</p>
      <h2>Change your password</h2>
      <p>
        Only the Super Admin can update this password or reset staff passwords.
        This action is recorded in the audit log.
      </p>
      <form onSubmit={(event) => void submit(event)}>
        <label className="auth-field">
          <span>New password</span>
          <span className="password-control">
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type={showPassword ? "text" : "password"}
              minLength={8}
              placeholder="At least 8 characters"
              required
              disabled={busy}
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </span>
        </label>
        <label className="auth-field">
          <span>Confirm new password</span>
          <input
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            type={showPassword ? "text" : "password"}
            minLength={8}
            placeholder="Enter the same password again"
            required
            disabled={busy}
          />
        </label>
        <button
          className="primary-button"
          type="submit"
          disabled={busy || password.length < 8 || confirmPassword !== password}
        >
          {busy ? "Saving…" : "Change Super Admin password"}
        </button>
      </form>
      {message && (
        <p className="admin-message" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.7" />
    </svg>
  );
}
function EyeOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m3.5 3.5 17 17M9.7 6.4A10.7 10.7 0 0 1 12 6c6.1 0 9.5 6 9.5 6a17 17 0 0 1-3 3.7M6.1 8.1A17.3 17.3 0 0 0 2.5 12S5.9 18 12 18a10 10 0 0 0 3.2-.5" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}
function AdminAccess({ session }: { session: Session }) {
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<
    "finance_admin" | "moderator" | "support"
  >("support");
  const [newPages, setNewPages] = useState<Section[]>(rolePages.support);
  const [creating, setCreating] = useState(false);
  const call = async (
    action: string,
    payload: Record<string, unknown> = {},
  ) => {
    const response = await fetch(
      `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-portal`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ action, ...payload }),
      },
    );
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "The request could not be completed.");
    return data;
  };
  const load = async () => {
    setLoading(true);
    setMessage("");
    try {
      const data = await call("list_admin_accounts");
      setAccounts(data.accounts || []);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to load admin accounts.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const assign = async (
    userId: string,
    role: "finance_admin" | "moderator" | "support",
  ) => {
    setSaving(userId);
    setMessage("");
    try {
      const data = await call("assign_admin_role", {
        user_id: userId,
        role,
        active: true,
      });
      setAccounts(data.accounts || []);
      setMessage("Admin role updated and recorded in the audit log.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to update the role.",
      );
    } finally {
      setSaving(null);
    }
  };
  const resetPassword = async (userId: string, password: string) => {
    setSaving(userId);
    setMessage("");
    try {
      await call("reset_staff_password", { user_id: userId, password });
      setMessage(
        "Staff password reset successfully. Share it privately with that staff member.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to reset the staff password.",
      );
    } finally {
      setSaving(null);
    }
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    setCreating(true);
    setMessage("");
    try {
      const data = await call("create_admin_account", {
        email: newEmail,
        password: newPassword,
        role: newRole,
        page_access: newPages,
      });
      setAccounts(data.accounts || []);
      setNewEmail("");
      setNewPassword("");
      setNewRole("support");
      setNewPages(rolePages.support);
      setMessage(
        "Staff admin created. Share the temporary password privately.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Unable to create the staff account.",
      );
    } finally {
      setCreating(false);
    }
  };
  const changeRole = (role: "finance_admin" | "moderator" | "support") => {
    setNewRole(role);
    setNewPages(rolePages[role]);
  };
  const toggleNewPage = (page: Section) =>
    setNewPages((pages) =>
      pages.includes(page)
        ? pages.filter((value) => value !== page)
        : [...pages, page],
    );
  return (
    <div className="admin-access-stack">
      <SuperAdminSecurity session={session} />
      <div className="panel admin-access-page">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">SUPER ADMIN ONLY</p>
            <h2>Admin access</h2>
            <p>
              Create staff accounts, select their role, and choose the pages
              they may access.
            </p>
          </div>
          <button
            className="outline-button"
            onClick={() => void load()}
            disabled={loading || creating}
          >
            Refresh
          </button>
        </div>
        <form
          className="create-admin-form"
          onSubmit={(event) => void create(event)}
        >
          <label>
            <span>Staff email</span>
            <input
              value={newEmail}
              onChange={(event) => setNewEmail(event.target.value)}
              type="email"
              placeholder="staff@example.com"
              required
              disabled={creating}
            />
          </label>
          <label>
            <span>Temporary password</span>
            <input
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              type="password"
              minLength={8}
              placeholder="At least 8 characters"
              required
              disabled={creating}
            />
          </label>
          <label>
            <span>Role</span>
            <select
              value={newRole}
              onChange={(event) =>
                changeRole(
                  event.target.value as
                    "finance_admin" | "moderator" | "support",
                )
              }
              disabled={creating}
            >
              <option value="support">Support</option>
              <option value="moderator">Moderator</option>
              <option value="finance_admin">Finance Admin</option>
            </select>
          </label>
          <button
            className="primary-button"
            type="submit"
            disabled={creating || newPassword.length < 8 || !newPages.length}
          >
            {creating ? "Creating…" : "Create admin"}
          </button>
          <fieldset className="page-access-picker">
            <legend>Page access for this role</legend>
            {rolePages[newRole].map((page) => (
              <label key={page}>
                <input
                  type="checkbox"
                  checked={newPages.includes(page)}
                  onChange={() => toggleNewPage(page)}
                  disabled={creating}
                />
                {page}
              </label>
            ))}
          </fieldset>
        </form>
        {loading ? (
          <PortalLoader label="Loading staff access" compact />
        ) : (
          <div className="admin-list">
            {accounts.map((account) => (
              <AdminAccountRow
                key={account.id}
                account={account}
                saving={saving === account.id}
                onAssign={assign}
                onResetPassword={resetPassword}
              />
            ))}
          </div>
        )}
        {message && (
          <p className="admin-message" role="status">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
function AdminAccountRow({
  account,
  saving,
  onAssign,
  onResetPassword,
}: {
  account: AdminAccount;
  saving: boolean;
  onAssign: (
    userId: string,
    role: "finance_admin" | "moderator" | "support",
  ) => void;
  onResetPassword: (userId: string, password: string) => void;
}) {
  const [role, setRole] = useState<"finance_admin" | "moderator" | "support">(
    account.role && account.role !== "super_admin" ? account.role : "support",
  );
  useEffect(() => {
    if (account.role && account.role !== "super_admin") setRole(account.role);
  }, [account.role]);
  const isSuperAdmin = account.role === "super_admin";
  const [password, setPassword] = useState("");
  return (
    <article className="admin-account-row">
      <div>
        <strong>{account.email || "No email"}</strong>
        <span>
          {account.email_confirmed_at
            ? "Email confirmed"
            : "Email confirmation pending"}
        </span>
      </div>
      <span
        className={`role-status ${isSuperAdmin ? "super" : account.active ? "active" : "pending"}`}
      >
        {isSuperAdmin
          ? "Super Admin"
          : account.active
            ? account.role?.replace("_", " ")
            : "Pending review"}
      </span>
      {isSuperAdmin ? (
        <span className="role-locked">Full access</span>
      ) : (
        <div className="role-action">
          <select
            value={role}
            onChange={(event) =>
              setRole(
                event.target.value as "finance_admin" | "moderator" | "support",
              )
            }
            disabled={saving}
          >
            <option value="finance_admin">Finance Admin</option>
            <option value="moderator">Moderator</option>
            <option value="support">Support</option>
          </select>
          <button
            className="primary-button"
            onClick={() => onAssign(account.id, role)}
            disabled={saving || !account.email_confirmed_at}
          >
            {saving
              ? "Saving…"
              : account.active
                ? "Update role"
                : "Approve access"}
          </button>
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
            minLength={8}
            placeholder="New staff password"
            disabled={saving}
          />
          <button
            className="outline-button"
            onClick={() => {
              onResetPassword(account.id, password);
              setPassword("");
            }}
            disabled={saving || password.length < 8}
          >
            Reset password
          </button>
        </div>
      )}
    </article>
  );
}
function SpecialOffers({ session }: { session: Session }) {
  const [packs, setPacks] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [label, setLabel] = useState("Special offer");
  const [coins, setCoins] = useState("");
  const [bonus, setBonus] = useState("0");
  const [price, setPrice] = useState("");
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [active, setActive] = useState(true);
  const [standardEditorOpen, setStandardEditorOpen] = useState(false);
  const [editingStandard, setEditingStandard] =
    useState<Record<string, unknown> | null>(null);
  const [standardCoins, setStandardCoins] = useState("");
  const [standardPrice, setStandardPrice] = useState("");
  const standardEditorRef = useRef<HTMLFormElement>(null);
  const load = async () => {
    setLoading(true);
    setMessage("");
    try {
      const result = await adminRequest(session, "list_coin_packs");
      setPacks(result.items || []);
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Unable to load offers.",
      );
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const reset = () => {
    setEditing(null);
    setLabel("Special offer");
    setCoins("");
    setBonus("0");
    setPrice("");
    setFrom("");
    setUntil("");
    setActive(true);
  };
  const resetStandard = () => {
    setStandardEditorOpen(false);
    setEditingStandard(null);
    setStandardCoins("");
    setStandardPrice("");
  };
  const addStandard = () => {
    setMessage("");
    setEditingStandard(null);
    setStandardCoins("");
    setStandardPrice("");
    setStandardEditorOpen(true);
    window.requestAnimationFrame(() =>
      standardEditorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      }),
    );
  };
  const editStandard = (item: Record<string, unknown>) => {
    const priceValue = Number(item.price_paise || 0) / 100;
    setMessage("");
    setEditingStandard(item);
    setStandardPrice(priceValue.toFixed(2));
    setStandardCoins(
      String(Math.round(priceValue * STANDARD_COINS_PER_RUPEE)),
    );
    setStandardEditorOpen(true);
    window.requestAnimationFrame(() =>
      standardEditorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      }),
    );
  };
  const updateStandardPrice = (value: string) => {
    setStandardPrice(value);
    const amount = Number(value);
    setStandardCoins(
      value.trim() && Number.isFinite(amount) && amount > 0
        ? String(Math.round(amount * STANDARD_COINS_PER_RUPEE))
        : "",
    );
  };
  const updateStandardCoins = (value: string) => {
    setStandardCoins(value);
    const coins = Number(value);
    setStandardPrice(
      value.trim() && Number.isSafeInteger(coins) && coins > 0
        ? (coins / STANDARD_COINS_PER_RUPEE).toFixed(2)
        : "",
    );
  };
  const edit = (item: Record<string, unknown>) => {
    setEditing(item);
    setLabel(String(item.special_label || "Special offer"));
    setCoins(String(item.coins || ""));
    setBonus(String(item.bonus_coins || 0));
    setPrice(String(Number(item.price_paise || 0) / 100));
    setFrom(
      typeof item.available_from === "string"
        ? item.available_from.slice(0, 16)
        : "",
    );
    setUntil(
      typeof item.available_until === "string"
        ? item.available_until.slice(0, 16)
        : "",
    );
    setActive(Boolean(item.active));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    try {
      await adminRequest(session, "save_special_offer", {
        id: editing?.id,
        coins: Number(coins),
        bonus_coins: Number(bonus),
        price_paise: Math.round(Number(price) * 100),
        special_label: label,
        available_from: from || null,
        available_until: until || null,
        active,
      });
      await load();
      reset();
      setMessage(editing ? "Special offer updated." : "Special offer created.");
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Unable to save offer.",
      );
    } finally {
      setSaving(false);
    }
  };
  const saveStandard = async (event: FormEvent) => {
    event.preventDefault();
    const coinsValue = Number(standardCoins);
    const priceValue = Number(standardPrice);
    const pricePaise = Math.round(priceValue * 100);
    const isValid =
      Number.isSafeInteger(coinsValue) &&
      coinsValue > 0 &&
      coinsValue <= 2147483647 &&
      Number.isSafeInteger(pricePaise) &&
      pricePaise > 0 &&
      pricePaise <= 2147483647 &&
      Math.abs(priceValue * 100 - pricePaise) < 1e-8 &&
      Math.round((pricePaise * STANDARD_COINS_PER_RUPEE) / 100) ===
        coinsValue;
    if (!isValid) {
      setMessage("Enter a whole coin amount and a valid price.");
      return;
    }
    const wasEditing = Boolean(editingStandard);
    let saved = false;
    setSaving(true);
    setMessage("");
    try {
      await adminRequest(session, "save_standard_coin_pack", {
        id:
          typeof editingStandard?.id === "string"
            ? editingStandard.id
            : undefined,
        coins: coinsValue,
        price_paise: pricePaise,
      });
      saved = true;
      const result = await adminRequest(session, "list_coin_packs");
      setPacks(result.items || []);
      resetStandard();
      setMessage(wasEditing ? "Normal pack updated." : "Normal pack created.");
    } catch (cause) {
      setMessage(
        saved
          ? "Pack saved, but the list could not be refreshed. Reload to confirm the catalog."
          : cause instanceof Error
            ? cause.message
            : "Unable to save normal pack.",
      );
    } finally {
      setSaving(false);
    }
  };
  const toggle = async (item: Record<string, unknown>) => {
    setSaving(true);
    setMessage("");
    try {
      await adminRequest(session, "set_coin_pack_active", {
        id: item.id,
        active: !item.active,
      });
      await load();
    } catch (cause) {
      setMessage(
        cause instanceof Error ? cause.message : "Unable to update offer.",
      );
    } finally {
      setSaving(false);
    }
  };
  const special = packs.filter((item) => item.is_special);
  const regular = packs.filter((item) => !item.is_special);
  return (
    <div className="offer-manager">
      <section className="panel offer-intro">
        <div>
          <p className="eyebrow">WALLET CATALOG</p>
          <h2>Special offers</h2>
          <p>
            Create, schedule, edit, activate, or pause the offers shown in the
            Aasai Talk wallet.
          </p>
        </div>
        <span>{special.filter((item) => item.active).length} live offers</span>
      </section>
      <section className="panel offer-editor">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">{editing ? "EDIT OFFER" : "NEW OFFER"}</p>
            <h2>{editing ? "Update special offer" : "Create special offer"}</h2>
          </div>
          {editing && (
            <button
              type="button"
              className="outline-button"
              onClick={reset}
              disabled={saving}
            >
              Cancel edit
            </button>
          )}
        </div>
        <form onSubmit={(event) => void save(event)}>
          <label>
            <span>Offer label</span>
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={80}
              required
              disabled={saving}
            />
          </label>
          <label>
            <span>Base coins</span>
            <input
              value={coins}
              onChange={(event) => setCoins(event.target.value)}
              type="number"
              min="1"
              required
              disabled={saving}
            />
          </label>
          <label>
            <span>Bonus coins</span>
            <input
              value={bonus}
              onChange={(event) => setBonus(event.target.value)}
              type="number"
              min="0"
              required
              disabled={saving}
            />
          </label>
          <label>
            <span>Price (₹)</span>
            <input
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              type="number"
              min="0.01"
              step="0.01"
              required
              disabled={saving}
            />
          </label>
          <label>
            <span>
              Available from <small>Optional</small>
            </span>
            <input
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              type="datetime-local"
              disabled={saving}
            />
          </label>
          <label>
            <span>
              Available until <small>Optional</small>
            </span>
            <input
              value={until}
              onChange={(event) => setUntil(event.target.value)}
              type="datetime-local"
              min={from || undefined}
              disabled={saving}
            />
          </label>
          <label className="offer-active">
            <input
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
              type="checkbox"
              disabled={saving}
            />
            Publish when saved
          </label>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? "Saving…" : editing ? "Save offer" : "Create offer"}
          </button>
        </form>
      </section>
      {loading ? (
        <section className="panel page-loader-panel">
          <PortalLoader label="Loading wallet offers" />
        </section>
      ) : (
        <>
          <section className="offer-grid">
            {special.map((item) => (
              <article className="panel offer-card" key={String(item.id)}>
                <div>
                  <p className="eyebrow">
                    {item.active ? "LIVE OFFER" : "PAUSED OFFER"}
                  </p>
                  <h3>{String(item.special_label || "Special offer")}</h3>
                  <strong>
                    {Number(item.coins || 0).toLocaleString("en-IN")} +{" "}
                    {Number(item.bonus_coins || 0).toLocaleString("en-IN")}
                  </strong>
                  <span>coins · ₹{Number(item.price_paise || 0) / 100}</span>
                </div>
                <small>
                  {item.available_from || item.available_until
                    ? `${item.available_from ? formatDateTime(String(item.available_from)) : "Now"} to ${item.available_until ? formatDateTime(String(item.available_until)) : "No end date"}`
                    : "Always available"}
                </small>
                <div>
                  <button
                    className="outline-button"
                    onClick={() => edit(item)}
                    disabled={saving}
                  >
                    Edit
                  </button>
                  <button
                    className="outline-button"
                    onClick={() => void toggle(item)}
                    disabled={saving}
                  >
                    {item.active ? "Pause" : "Activate"}
                  </button>
                </div>
              </article>
            ))}
            {!special.length && (
              <p className="admin-empty">No special offers created yet.</p>
            )}
          </section>
          <section className="panel regular-packs">
            <div className="regular-packs-heading">
              <div>
                <p className="eyebrow">STANDARD COIN PACKS</p>
                <h2>Normal wallet packs</h2>
              </div>
              <button
                type="button"
                className="primary-button"
                onClick={addStandard}
                disabled={saving}
              >
                Add normal pack
              </button>
            </div>
            {standardEditorOpen && (
              <form
                ref={standardEditorRef}
                className="regular-pack-form"
                onSubmit={(event) => void saveStandard(event)}
              >
                <div className="regular-pack-form-heading">
                  <p className="eyebrow">
                    {editingStandard ? "EDIT NORMAL PACK" : "NEW NORMAL PACK"}
                  </p>
                  <h3>
                    {editingStandard ? "Update normal pack" : "Create normal pack"}
                  </h3>
                </div>
                <label>
                  <span>Coins</span>
                  <input
                    value={standardCoins}
                    onChange={(event) => updateStandardCoins(event.target.value)}
                    type="number"
                    min="1"
                    max="2147483647"
                    step="1"
                    required
                    disabled={saving}
                  />
                </label>
                <label>
                  <span>Price (₹)</span>
                  <input
                    value={standardPrice}
                    onChange={(event) => updateStandardPrice(event.target.value)}
                    type="number"
                    min="0.01"
                    max="21474836.47"
                    step="0.01"
                    required
                    disabled={saving}
                  />
                </label>
                <p className="regular-pack-rate">
                  Rate: {STANDARD_COINS_PER_RUPEE} coins per ₹1. Prices round
                  to paise and coins to whole numbers. Existing packs load coins
                  from their price; new packs are active by default, and edits
                  preserve their current status.
                </p>
                <div className="regular-pack-form-actions">
                  <button
                    type="button"
                    className="outline-button"
                    onClick={resetStandard}
                    disabled={saving}
                  >
                    Cancel
                  </button>
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={saving}
                  >
                    {saving
                      ? "Saving…"
                      : editingStandard
                        ? "Save pack"
                        : "Create pack"}
                  </button>
                </div>
              </form>
            )}
            {regular.map((item) => (
              <div className="regular-pack-row" key={String(item.id)}>
                <span>
                  {Number(item.coins || 0).toLocaleString("en-IN")} coins · ₹
                  {Number(item.price_paise || 0) / 100}
                </span>
                <div className="regular-pack-actions">
                  <button
                    className="outline-button"
                    onClick={() => editStandard(item)}
                    disabled={saving}
                  >
                    Edit
                  </button>
                  <button
                    className="outline-button"
                    onClick={() => void toggle(item)}
                    disabled={saving}
                  >
                    {item.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </div>
            ))}
          </section>
        </>
      )}
      {message && (
        <p className="admin-message" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
function PerformanceReports({ session }: { session: Session }) {
  const [range, setRange] = useState<"7" | "30" | "90" | "all" | "custom">(
    "30",
  );
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [view, setView] = useState<
    "Executive" | "Hosts" | "Users" | "Payments" | "Safety"
  >("Executive");
  const [tableSearch, setTableSearch] = useState("");
  const [data, setData] = useState<{
    hosts: Record<string, unknown>[];
    users: Record<string, unknown>[];
    payments: Record<string, unknown>[];
    payouts: Record<string, unknown>[];
    reports: Record<string, unknown>[];
    summary: Record<string, unknown>;
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("aasai-admin-performance-filters") || "{}",
      );
      if (["7", "30", "90", "all", "custom"].includes(saved.range))
        setRange(saved.range);
      if (
        ["Executive", "Hosts", "Users", "Payments", "Safety"].includes(
          saved.view,
        )
      )
        setView(saved.view);
      if (typeof saved.start === "string") setStart(saved.start);
      if (typeof saved.end === "string") setEnd(saved.end);
    } catch {
      /* ignore invalid local preference */
    }
  }, []);
  useEffect(() => {
    localStorage.setItem(
      "aasai-admin-performance-filters",
      JSON.stringify({ range, view, start, end }),
    );
  }, [range, view, start, end]);
  useEffect(() => {
    if (range === "custom" && (!start || !end)) return;
    setData(null);
    setError("");
    void adminRequest(
      session,
      "performance_reports",
      range === "all"
        ? { all_time: true }
        : range === "custom"
          ? { start_date: start, end_date: end }
          : { days: Number(range) },
    )
      .then((result) =>
        setData({
          hosts: result.hosts || [],
          users: result.users || [],
          payments: result.payments || [],
          payouts: result.payouts || [],
          reports: result.reports || [],
          summary: result.summary || {},
        }),
      )
      .catch((cause) =>
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load performance reports.",
        ),
      );
  }, [session, range, start, end]);
  const name = (item: Record<string, unknown>) => {
    const profile =
      item.profile && typeof item.profile === "object"
        ? (item.profile as Record<string, unknown>)
        : {};
    return String(
      profile.display_name || profile.username || item.phone || "Unknown",
    );
  };
  const summary = data?.summary || {};
  const tabs = ["Executive", "Hosts", "Users", "Payments", "Safety"] as const;
  const matches = (item: Record<string, unknown>) =>
    !tableSearch.trim() ||
    JSON.stringify(item)
      .toLowerCase()
      .includes(tableSearch.trim().toLowerCase());
  const hosts = data?.hosts.filter(matches) || [];
  const users = data?.users.filter(matches) || [];
  const payments = data?.payments.filter(matches) || [];
  const reports = data?.reports.filter(matches) || [];
  const cards =
    view === "Hosts"
      ? [
          ["Active Hosts", summary.active_hosts, "Hosts with calls"],
          [
            "Host earnings",
            `₹${Number(summary.host_earnings_paise || 0) / 100}`,
            "Earnings from call ledger",
          ],
          ["Talk time", formatTalkDuration(summary.call_seconds), "Actual call duration"],
        ]
      : view === "Users"
        ? [
            ["Active users", summary.active_users, "Users who made calls"],
            ["Coins spent", summary.user_spent_coins, "Coins spent in calls"],
            [
              "Audio / video",
              `${summary.audio_calls || 0} / ${summary.video_calls || 0}`,
              "Call preference mix",
            ],
          ]
        : view === "Payments"
          ? [
              [
                "Captured payments",
                summary.payments_captured,
                "Successful Razorpay payments",
              ],
              [
                "Failed payments",
                summary.payments_failed,
                "Need reconciliation review",
              ],
              [
                "Revenue",
                `₹${Number(summary.payment_revenue_paise || 0) / 100}`,
                "Captured value",
              ],
            ]
          : view === "Safety"
            ? [
                ["Open reports", summary.reports_open, "Open or under review"],
                [
                  "Resolved reports",
                  summary.reports_resolved,
                  "Resolved in this period",
                ],
                [
                  "Rejected reports",
                  Number(
                    data?.reports.filter(
                      (report) => report.status === "Rejected",
                    ).length || 0,
                  ),
                  "No action taken",
                ],
              ]
            : [
                [
                  "Completed calls",
                  summary.calls_completed,
                  `${formatTalkDuration(summary.call_seconds)} actual talk time`,
                ],
                [
                  "Average connected call",
                  formatTalkDuration(summary.average_call_seconds),
                  `${summary.calls_total || 0} total call attempts`,
                ],
                [
                  "Payment revenue",
                  `₹${Number(summary.payment_revenue_paise || 0) / 100}`,
                  `${summary.payments_captured || 0} captured · ${summary.payments_failed || 0} failed`,
                ],
                [
                  "Payout workload",
                  `${summary.payouts_pending || 0} pending`,
                  `₹${Number(summary.payouts_pending_paise || 0) / 100} awaiting action`,
                ],
              ];
  const table = (title: string, caption: string, content: ReactNode) => (
    <section className="panel report-table">
      <header>
        <div>
          <p className="eyebrow">LIVE REPORT DATA</p>
          <h2>{title}</h2>
        </div>
        <span>{caption}</span>
      </header>
      {content}
    </section>
  );
  const exportCurrent = () => {
    const source =
      view === "Hosts"
        ? hosts
        : view === "Users"
          ? users
          : view === "Payments"
            ? payments
            : view === "Safety"
              ? reports
              : [];
    const columns = source.length
      ? Object.keys(source[0]).filter(
          (key) => !["profile", "provider_payload"].includes(key),
        )
      : [];
    const csv = [
      columns.join(","),
      ...source.map((row) =>
        columns
          .map((column) =>
            JSON.stringify(
              typeof row[column] === "object"
                ? JSON.stringify(row[column])
                : (row[column] ?? ""),
            ),
          )
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aasai-talk-${view.toLowerCase()}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  let reportContent: ReactNode;
  if (view === "Hosts")
    reportContent = table(
      "Host earnings and talk time",
      "Actual duration · earnings · call mix",
      hosts.length ? (
        hosts.map((item) => (
          <article key={String(item.phone)}>
            <div>
              <strong>{name(item)}</strong>
              <small>{String(item.phone)}</small>
            </div>
            <b>{formatTalkDuration(item.talk_seconds)}</b>
            <b>₹{Number(item.earned_paise || 0) / 100}</b>
            <span>
              {Number(item.calls || 0)} calls · {Number(item.audio_calls || 0)}{" "}
              audio · {Number(item.video_calls || 0)} video
            </span>
          </article>
        ))
      ) : (
        <p className="admin-empty">No Host activity matches this search.</p>
      ),
    );
  else if (view === "Users")
    reportContent = table(
      "User spend and talk time",
      "Actual duration · coins · call mix",
      users.length ? (
        users.map((item) => (
          <article key={String(item.phone)}>
            <div>
              <strong>{name(item)}</strong>
              <small>{String(item.phone)}</small>
            </div>
            <b>{formatTalkDuration(item.talk_seconds)}</b>
            <b>{Number(item.spent_coins || 0)} coins</b>
            <span>
              {Number(item.calls || 0)} calls · {Number(item.audio_calls || 0)}{" "}
              audio · {Number(item.video_calls || 0)} video
            </span>
          </article>
        ))
      ) : (
        <p className="admin-empty">No user activity matches this search.</p>
      ),
    );
  else if (view === "Payments")
    reportContent = table(
      "Payment reconciliation",
      "Latest Razorpay orders in the selected period",
      payments.length ? (
        payments.map((item) => (
          <article key={String(item.id)}>
            <div>
              <strong>{name(item)}</strong>
              <small>
                {String(item.phone || "No phone recorded")} ·{" "}
                {formatDateTime(String(item.created_at || ""))}
              </small>
            </div>
            <b>{Number(item.coins || 0)} coins</b>
            <b>₹{Number(item.amount_paise || 0) / 100}</b>
            <span>
              <em
                className={`report-status ${String(item.status || "").toLowerCase()}`}
              >
                {String(item.status || "Unknown")}
              </em>
              {item.credited_at
                ? " · Wallet credited"
                : " · Wallet not credited"}
            </span>
          </article>
        ))
      ) : (
        <p className="admin-empty">No payment orders match this search.</p>
      ),
    );
  else if (view === "Safety")
    reportContent = table(
      "Safety report queue",
      "Reports submitted in the selected period",
      reports.length ? (
        reports.map((item) => (
          <article key={String(item.id)}>
            <div>
              <strong>
                {String(item.reported_user_name || "Unknown user")}
              </strong>
              <small>
                Reported by {String(item.reporter_name || "Unknown")} ·{" "}
                {formatDateTime(String(item.created_at || ""))}
              </small>
            </div>
            <b>{String(item.reason || "No reason")}</b>
            <b>
              <em
                className={`report-status ${String(item.status || "")
                  .toLowerCase()
                  .replaceAll(" ", "-")}`}
              >
                {String(item.status || "Unknown")}
              </em>
            </b>
            <span>
              {String(item.resolution_note || "No resolution note yet")}
            </span>
          </article>
        ))
      ) : (
        <p className="admin-empty">No safety reports match this search.</p>
      ),
    );
  else
    reportContent = (
      <section className="report-snapshot-grid">
        <article className="panel">
          <p className="eyebrow">CALL DELIVERY</p>
          <h2>{Number(summary.calls_completed || 0)} completed calls</h2>
          <p>
            {formatTalkDuration(summary.call_seconds)} actual talk time ·{" "}
            {Number(summary.audio_calls || 0)} audio ·{" "}
            {Number(summary.video_calls || 0)} video
          </p>
        </article>
        <article className="panel">
          <p className="eyebrow">MONEY MOVEMENT</p>
          <h2>₹{Number(summary.payment_revenue_paise || 0) / 100} received</h2>
          <p>
            ₹{Number(summary.host_earnings_paise || 0) / 100} Host earnings · ₹
            {Number(summary.payouts_completed_paise || 0) / 100} paid out
          </p>
        </article>
        <article className="panel">
          <p className="eyebrow">SAFETY STATUS</p>
          <h2>{Number(summary.reports_open || 0)} reports awaiting action</h2>
          <p>
            {Number(summary.reports_resolved || 0)} resolved ·{" "}
            {Number(summary.payouts_pending || 0)} payouts pending
          </p>
        </article>
      </section>
    );
  return (
    <div className="report-center">
      <section className="report-hero">
        <div>
          <p className="eyebrow accent">REPORT CENTER</p>
          <h2>See the story behind your operations.</h2>
          <p>
            Choose a report, then use the period selector to review live Aasai
            Talk activity.
          </p>
        </div>
        <div className="report-period">
          <select
            value={range}
            onChange={(event) => setRange(event.target.value as typeof range)}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
            <option value="custom">Custom dates</option>
          </select>
          {range === "custom" && (
            <>
              <input
                type="date"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
              <input
                type="date"
                value={end}
                min={start || undefined}
                onChange={(event) => setEnd(event.target.value)}
              />
            </>
          )}
        </div>
      </section>
      <nav className="report-tabs">
        {tabs.map((tab) => (
          <button
            key={tab}
            className={view === tab ? "active" : ""}
            onClick={() => {
              setView(tab);
              setTableSearch("");
            }}
          >
            {tab}
          </button>
        ))}
        {view !== "Executive" && (
          <button
            className="report-export"
            onClick={exportCurrent}
            disabled={!data}
          >
            Export CSV
          </button>
        )}
      </nav>
      {view !== "Executive" && (
        <label className="report-table-search">
          <span>⌕</span>
          <input
            value={tableSearch}
            onChange={(event) => setTableSearch(event.target.value)}
            placeholder={`Search ${view.toLowerCase()} report by name, phone, status or detail`}
          />
        </label>
      )}
      {!data && !error ? (
        <section className="panel page-loader-panel">
          <PortalLoader label="Building live report" />
        </section>
      ) : (
        <>
          <section className="report-cards">
            {cards.map(([label, value, note], index) => (
              <Metric
                key={String(label)}
                label={String(label)}
                value={String(value ?? 0)}
                note={String(note)}
                tone={["coral", "gold", "violet", "mint"][index % 4]}
              />
            ))}
          </section>
          {reportContent}
        </>
      )}
      {error && <p className="login-message">{error}</p>}
    </div>
  );
}
function Metric({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
}) {
  return (
    <article className={`metric ${tone}`}>
      <p>{label}</p>
      <strong>{value}</strong>
      <span>{note}</span>
    </article>
  );
}
type LiveSection =
  | "Call history"
  | "Hosts"
  | "Payouts"
  | "Payments"
  | "Users"
  | "Account deletions"
  | "Reports"
  | "Support"
  | "Coin packs"
  | "Audit log";
const listActions: Record<LiveSection, string> = {
  "Call history": "list_call_history",
  Hosts: "list_hosts",
  Payouts: "list_payouts",
  Payments: "list_payments",
  Users: "list_users",
  "Account deletions": "list_account_deletion_requests",
  Reports: "list_safety",
  Support: "list_support_tickets",
  "Coin packs": "list_coin_packs",
  "Audit log": "list_audit_logs",
};
async function adminRequest(
  session: Session,
  action: string,
  payload: Record<string, unknown> = {},
) {
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-portal`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ action, ...payload }),
    },
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "The request could not be completed.");
  return data;
}
type InstagramHostSubmission = {
  payload: Record<string, unknown>;
  photo: File;
  aadhaarFile: File;
  panFile: File;
};
type HostEditSubmission = {
  payload: Record<string, unknown>;
  photo?: File;
  aadhaarFile?: File;
  panFile?: File;
};
async function adminMultipartRequest(
  session: Session,
  action: string,
  submission: InstagramHostSubmission | HostEditSubmission,
) {
  const form = new FormData();
  form.set("payload", JSON.stringify({ action, ...submission.payload }));
  if (submission.photo) form.set("photo", submission.photo);
  if (submission.aadhaarFile) form.set("aadhaar_file", submission.aadhaarFile);
  if (submission.panFile) form.set("pan_file", submission.panFile);
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-portal`,
    {
      method: "POST",
      headers: {
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: form,
    },
  );
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "The Host could not be created.");
  return data;
}
function formatDateTime(value: string) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
}
function formatDate(value: unknown) {
  if (typeof value !== "string" || !value) return "—";
  const date = new Date(value.includes("T") ? value : `${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date);
}
function paymentStatus(item: Record<string, unknown>) {
  const status = String(item.status || "").toLowerCase();
  const credited = Boolean(item.credited_at);
  if (status === "captured")
    return credited
      ? {
          label: "Paid · wallet credited",
          note: "Cashfree confirmed the payment and the coins were added to the wallet.",
          tone: "success",
        }
      : {
          label: "Paid · wallet credit pending",
          note: "Cashfree captured the payment, but the wallet credit is not recorded. Use Credit wallet to reconcile it.",
          tone: "warning",
        };
  if (status === "created")
    return {
      label: "Not confirmed",
      note: "The Cashfree order exists, but no successful payment capture is recorded. Coins have not been credited. If the member reports a debit, verify the payment with Cashfree before taking action.",
      tone: "pending",
    };
  if (status === "authorized")
    return {
      label: "Authorized · capture pending",
      note: "The payment is authorized but not captured yet, so coins have not been credited.",
      tone: "pending",
    };
  if (status === "failed")
    return {
      label: "Payment failed",
      note: "The payment was not completed and no coins were credited.",
      tone: "failed",
    };
  if (status === "expired")
    return {
      label: "Order expired",
      note: "The order expired without a recorded successful capture. No coins were credited.",
      tone: "failed",
    };
  if (status === "refunded")
    return {
      label: "Refunded",
      note: "The order is marked refunded. Review the payment and wallet records before taking further action.",
      tone: "failed",
    };
  return {
    label: status ? status.replaceAll("_", " ") : "Unknown",
    note: "Check the payment provider and wallet records before taking action.",
    tone: "pending",
  };
}
function RecordDetails({
  section,
  item,
  open = false,
}: {
  section: LiveSection;
  item: Record<string, unknown>;
  open?: boolean;
}) {
  if (
    ![
      "Call history",
      "Hosts",
      "Payouts",
      "Payments",
      "Users",
      "Account deletions",
      "Reports",
      "Support",
      "Audit log",
    ].includes(section)
  )
    return null;
  const profile =
    item.profile && typeof item.profile === "object"
      ? (item.profile as Record<string, unknown>)
      : item;
  const application =
    item.application_profile && typeof item.application_profile === "object"
      ? (item.application_profile as Record<string, unknown>)
      : {};
  const account =
    item.bank_account && typeof item.bank_account === "object"
      ? (item.bank_account as Record<string, unknown>)
      : {};
  const isReport = section === "Reports";
  const isDeletionRequest = section === "Account deletions";
  const rows: [string, unknown][] =
    section === "Audit log"
      ? [
          ["Action", item.action],
          ["Entity", item.entity_type],
          ["Record ID", item.entity_id],
          ["Admin ID", item.admin_user_id],
          [
            "Before",
            item.before_state
              ? JSON.stringify(item.before_state)
              : "No earlier value",
          ],
          [
            "After",
            item.after_state
              ? JSON.stringify(item.after_state)
              : "No new value",
          ],
          ["Date & time", formatDateTime(String(item.created_at || ""))],
        ]
      : section === "Call history"
        ? [
            ["Caller", item.caller_name],
            ["Caller phone", item.caller_phone],
            ["Host", item.host_name],
            ["Host phone", item.host_phone],
            [
              "Call type",
              item.call_type === "video" ? "Video" : item.call_type === "audio" ? "Audio" : "Unknown",
            ],
            [
              "Status",
              item.status === "connected"
                ? "In progress"
                : String(item.status || "unknown").replaceAll("_", " "),
            ],
            [
              "Call started",
              item.started_at
                ? formatDateTime(String(item.started_at))
                : "Not connected",
            ],
            [
              "Call ended",
              item.ended_at
                ? formatDateTime(String(item.ended_at))
                : item.status === "connected"
                  ? "In progress"
                  : "No end time recorded",
            ],
            ["Duration", formatTalkDuration(item.duration_seconds)],
            ["User coins spent", `${Number(item.coins_spent || 0)} coins`],
            [
              "Host earnings",
              `₹${Number(item.host_earnings_paise || 0) / 100}`,
            ],
            ["Call requested", formatDateTime(String(item.created_at || ""))],
          ]
      : isDeletionRequest
        ? [
            ["Mobile", item.original_phone || item.phone],
            ...(item.original_phone ? [["Archived as", item.phone] as [string, unknown]] : []),
            ["Name", profile.display_name],
            ["Username", profile.username],
            ["Reason", item.reason],
            ["Details", item.details],
            ["Status", String(item.status || "").replaceAll("_", " ")],
            ["Requested", formatDateTime(String(item.requested_at || ""))],
            ["Scheduled for", formatDateTime(String(item.scheduled_for || ""))],
            ["Last reviewed", formatDateTime(String(item.reviewed_at || ""))],
            ["Review note", item.review_note],
          ]
        : isReport
        ? [
            ["Reported user", item.reported_user_name],
            ["Reporter", item.reporter_name],
            ["Reason", item.reason],
            ["Details", item.details],
            ["Submitted", formatDateTime(String(item.created_at || ""))],
          ]
        : [
            ["Mobile", profile.phone || item.phone || item.host_phone],
            ["Name", profile.display_name],
            ["Username", profile.username],
            ["Gender", profile.gender],
            ["Date of birth", formatDate(profile.date_of_birth)],
            ["City", profile.city],
            ["Bio", profile.bio],
            [
              "Languages",
              Array.isArray(profile.languages)
                ? profile.languages.join(", ")
                : profile.languages,
            ],
            [
              "Interests",
              Array.isArray(profile.interests)
                ? profile.interests.join(", ")
                : profile.interests,
            ],
            ["Profile updated", formatDateTime(String(profile.updated_at || ""))],
            [
              "Joined",
              formatDateTime(
                String(profile.created_at || item.created_at || ""),
              ),
            ],
          ];
  if (section === "Hosts")
    rows.push(
      [
        "Host availability",
        item.is_online ? "Online · accepting calls" : "Offline · not accepting calls",
      ],
      [
        "Call status",
        item.is_in_call === true
          ? "In call · both participants active within 5 minutes"
          : item.call_status_unconfirmed === true
            ? "Call status not verified"
            : item.incoming_call === true
              ? "Incoming call"
              : "Not in a call",
      ],
      [
        "Last active",
        item.last_seen_at
          ? formatDateTime(String(item.last_seen_at))
          : "No recent activity recorded",
      ],
      ["Host application", item.status],
      ["New lead", item.is_new ? "Joined within the last 24 hours" : "No"],
      ["Submitted", formatDateTime(String(item.submitted_at || ""))],
      [
        "Pending login phone",
        item.pending_phone_change && typeof item.pending_phone_change === "object"
          ? (item.pending_phone_change as Record<string, unknown>).new_phone
          : "No pending change",
      ],
      [
        "Aadhaar document",
        application.aadhaarDocument || "No securely stored file",
      ],
      ["PAN document", application.panDocument || "No securely stored file"],
      ["Audio calls", application.audio === true ? "Enabled" : "Disabled"],
      ["Video calls", application.video === true ? "Enabled" : "Disabled"],
      ["Accepting audio calls", item.accepting_audio_calls === true ? "Yes" : "No"],
      ["Accepting video calls", item.accepting_video_calls === true ? "Yes" : "No"],
    );
  if (
    section === "Hosts" &&
    (item.is_in_call === true ||
      item.call_status_unconfirmed === true ||
      item.incoming_call === true)
  ) {
    rows.push([
      "Call type",
      item.active_call_type === "video"
        ? "Video"
        : item.active_call_type === "audio"
          ? "Audio"
          : "Not recorded",
    ]);
    if (item.call_status_unconfirmed === true) {
      rows.push([
        "Call record",
        "The database has a connected call row, but at least one participant has not sent a heartbeat in the last 5 minutes. The portal cannot confirm whether it is still live.",
      ]);
      rows.push([
        "Caller last active",
        item.active_call_counterpart_last_seen_at
          ? formatDateTime(String(item.active_call_counterpart_last_seen_at))
          : "No recent presence recorded",
      ]);
    }
    if (typeof item.active_call_started_at === "string")
      rows.push([
        item.incoming_call === true ? "Incoming call since" : "Call started",
        formatDateTime(item.active_call_started_at),
      ]);
  }
  if (section === "Payments")
    rows.push(
      ["Payment status", paymentStatus(item).label],
      ["Coins", item.coins],
      ["Amount", `₹${Number(item.amount_paise || 0) / 100}`],
      ["Cashfree order", item.provider_order_id],
      ["Cashfree payment reference", item.provider_payment_id || "Not recorded"],
      ["Payment captured at", formatDateTime(String(item.captured_at || ""))],
      [
        "Wallet credit",
        item.credited_at
          ? `Credited at ${formatDateTime(String(item.credited_at))}`
          : "Not credited",
      ],
    );
  if (section === "Payouts" || section === "Hosts") {
    const method = account.payout_method === "upi" ? "UPI ID" : "Bank account";
    rows.push(
      ["Payout method", method],
      ["Account holder", account.account_holder_name || "Not saved"],
    );
    if (account.payout_method === "upi")
      rows.push(["UPI ID", account.upi_id || "Not available"]);
    else
      rows.push(
        ["Bank account number", account.account_number || "Not available"],
        ["IFSC", account.ifsc_code || "Not available"],
      );
    rows.push(["Destination verification", account.status || "Not submitted"]);
  }
  if (section === "Payouts")
    rows.push(
      ["Payment reference / UTR", item.payout_reference || "Not recorded"],
      ["Internal payment note", item.review_note || "Not recorded"],
      [
        "Payment recorded",
        item.status === "completed"
          ? formatDateTime(String(item.updated_at || ""))
          : "Not confirmed",
      ],
    );
  if (section === "Users")
    rows.push(
      ["Member type", item.is_host ? "Host" : profile.gender],
      [
        "Online status",
        item.is_online ? "Online now" : "Offline",
      ],
      [
        "Call status",
        item.is_in_call === true
          ? "In call · both participants active within 5 minutes"
          : item.call_status_unconfirmed === true
            ? "Call status not verified"
            : "Not in a call",
      ],
      [
        "Last active",
        item.last_seen_at
          ? formatDateTime(String(item.last_seen_at))
          : "No recent activity recorded",
      ],
    );
  if (
    section === "Users" &&
    (item.is_in_call === true || item.call_status_unconfirmed === true)
  ) {
    rows.push([
      "Call type",
      item.active_call_type === "video"
        ? "Video"
        : item.active_call_type === "audio"
          ? "Audio"
          : "Not recorded",
    ]);
    if (item.call_status_unconfirmed === true) {
      rows.push([
        "Call record",
        "The database has a connected call row, but at least one participant has not sent a heartbeat in the last 5 minutes. The portal cannot confirm whether it is still live.",
      ]);
      rows.push([
        "Other participant last active",
        item.active_call_counterpart_last_seen_at
          ? formatDateTime(String(item.active_call_counterpart_last_seen_at))
          : "No recent presence recorded",
      ]);
    }
    if (typeof item.active_call_started_at === "string")
      rows.push([
        "Call started",
        formatDateTime(item.active_call_started_at),
      ]);
  }
  if (section === "Hosts") {
    const compliance =
      item.compliance && typeof item.compliance === "object"
        ? (item.compliance as Record<string, unknown>)
        : {};
    rows.push(
      [
        "PAN verification",
        compliance.pan_verified
          ? `Verified ••••${String(compliance.pan_last4 || "")}`
          : "Not verified",
      ],
      [
        "Aadhaar verification",
        compliance.aadhaar_verified
          ? `Verified ••••${String(compliance.aadhaar_last4 || "")}`
          : "Not verified",
      ],
    );
  }
  if (section === "Support")
    rows.push(
      ["Subject", item.subject],
      ["Category", item.category],
      ["Status", String(item.status || "").replaceAll("_", " ")],
      ["Opened", formatDateTime(String(item.created_at || ""))],
      ["Last updated", formatDateTime(String(item.updated_at || ""))],
      ["Resolved", formatDateTime(String(item.resolved_at || ""))],
    );
  const avatar =
    typeof application.photo_preview_url === "string"
      ? application.photo_preview_url
      : typeof application.photo === "string"
        ? application.photo
        : typeof profile.avatar_url === "string"
          ? profile.avatar_url
          : "";
  const notes = Array.isArray(item.moderation_notes)
    ? (item.moderation_notes as Record<string, unknown>[])
    : [];
  if (isReport && item.resolution_note)
    rows.push(["Decision note", item.resolution_note]);
  const messages = Array.isArray(item.messages)
    ? (item.messages as Record<string, unknown>[])
    : [];
  return (
    <details className="record-details" open={open}>
      <summary>{open ? "Record details" : "View details"}</summary>
      <div className="detail-card">
        {avatar && <img src={avatar} alt="Profile" />}
        <dl>
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{String(value || "—")}</dd>
            </div>
          ))}
        </dl>
        {isReport && (
          <div className="moderation-timeline">
            <strong>Review scope</strong>
            <small>
              Review the details submitted with this report. The app does not
              record or store one-to-one call audio or video.
            </small>
          </div>
        )}
        {section === "Support" && (
          <div className="moderation-timeline">
            <strong>Conversation</strong>
            {messages.length ? (
              messages.map((item) => (
                <p key={String(item.id)}>
                  <span>
                    {String(item.sender_type) === "member"
                      ? "Member"
                      : "Support"}{" "}
                    · {formatDateTime(String(item.created_at || ""))}
                  </span>
                  {String(item.message || "")}
                </p>
              ))
            ) : (
              <small>No messages yet.</small>
            )}
          </div>
        )}
        {section === "Payments" && (
          <div className={`payment-status-explanation payment-status-explanation--${paymentStatus(item).tone}`}>
            <strong>{paymentStatus(item).label}</strong>
            <small>{paymentStatus(item).note}</small>
          </div>
        )}
        {isReport && (
          <div className="moderation-timeline">
            <strong>Internal notes</strong>
            {notes.length ? (
              notes.map((note) => (
                <p key={String(note.id)}>
                  <span>{formatDateTime(String(note.created_at || ""))}</span>
                  {String(note.note || "")}
                </p>
              ))
            ) : (
              <small>No internal notes yet.</small>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
function LiveWorkspace({
  section,
  session,
  query,
  canCreateHost,
}: {
  section: LiveSection;
  session: Session;
  query: string;
  canCreateHost: boolean;
}) {
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [callHistoryHasMore, setCallHistoryHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [localSearch, setLocalSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [memberTypeFilter, setMemberTypeFilter] = useState("all");
  const [presenceFilter, setPresenceFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<"newest" | "oldest">("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(
    null,
  );
  const [noteTarget, setNoteTarget] = useState<Record<string, unknown> | null>(
    null,
  );
  const [noteDraft, setNoteDraft] = useState("");
  const [supportResolve, setSupportResolve] = useState(false);
  const [payoutAction, setPayoutAction] = useState<PayoutAction | null>(null);
  const [hostAssistTarget, setHostAssistTarget] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [hostEditTarget, setHostEditTarget] = useState<Record<string, unknown> | null>(null);
  const [creatingInstagramHost, setCreatingInstagramHost] = useState(false);
  const load = async (initial = false, loadOlderCalls = false) => {
    if (initial || !hasLoaded) setLoading(true);
    else setRefreshing(true);
    setError("");
    try {
      const lastCall = loadOlderCalls ? items[items.length - 1] : null;
      if (
        section === "Call history" &&
        loadOlderCalls &&
        (!lastCall ||
          typeof lastCall.created_at !== "string" ||
          typeof lastCall.id !== "string")
      )
        throw new Error("Could not find the cursor for older call records.");
      const data = await adminRequest(
        session,
        listActions[section],
        section === "Call history"
          ? {
              limit: 100,
              ...(loadOlderCalls && lastCall
                ? {
                    before_created_at: lastCall.created_at,
                    before_id: lastCall.id,
                  }
                : {}),
            }
          : {},
      );
      const nextItems = data.items || [];
      if (section === "Call history") {
        setItems((current) =>
          loadOlderCalls ? [...current, ...nextItems] : nextItems,
        );
        setCallHistoryHasMore(data.has_more === true);
      } else {
        setItems(nextItems);
        setCallHistoryHasMore(false);
      }
      setHasLoaded(true);
      setLastUpdated(new Date());
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to load records.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };
  const act = async (
    action: string,
    item: Record<string, unknown>,
    payload: Record<string, unknown>,
    success = "Action saved.",
  ) => {
    const id = String(item.id || item.phone || "");
    setSaving(id);
    setError("");
    setNotice("");
    try {
      await adminRequest(session, action, payload);
      await load();
      setNotice(success);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save the action.",
      );
    } finally {
      setSaving(null);
    }
  };
  const viewDocument = async (
    item: Record<string, unknown>,
    kind: "aadhaar" | "pan",
  ) => {
    const id = String(item.id || "");
    const documentWindow = window.open("", "_blank");
    setSaving(id);
    setError("");
    try {
      const data = await adminRequest(session, "host_document_url", {
        id,
        kind,
      });
      if (documentWindow) documentWindow.location.href = String(data.url);
      else window.location.assign(String(data.url));
    } catch (cause) {
      documentWindow?.close();
      setError(
        cause instanceof Error ? cause.message : "Unable to open the document.",
      );
    } finally {
      setSaving(null);
    }
  };
  useEffect(() => {
    setHasLoaded(false);
    setCallHistoryHasMore(false);
    void load(true);
    setLocalSearch("");
    setStatusFilter("all");
    setMemberTypeFilter("all");
    setPresenceFilter("all");
    setDateFrom("");
    setDateTo("");
    setSort(section === "Payouts" ? "oldest" : "newest");
    setPage(1);
    setSelected(null);
    setNoteTarget(null);
    setSupportResolve(false);
    setPayoutAction(null);
  }, [section]);
  useEffect(() => {
    const refreshWhenReturning = () => {
      if (document.visibilityState === "visible" && hasLoaded) void load();
    };
    const interval =
      (section === "Hosts" ||
        section === "Users" ||
        section === "Account deletions" ||
        section === "Reports") &&
      hasLoaded
        ? window.setInterval(() => void load(), 30000)
        : null;
    window.addEventListener("focus", refreshWhenReturning);
    document.addEventListener("visibilitychange", refreshWhenReturning);
    return () => {
      window.removeEventListener("focus", refreshWhenReturning);
      document.removeEventListener("visibilitychange", refreshWhenReturning);
      if (interval !== null) window.clearInterval(interval);
    };
  }, [section, hasLoaded]);
  const openPayout = (item: Record<string, unknown>) =>
    ["pending", "in_review", "processing"].includes(String(item.status || ""));
  const overduePayout = (item: Record<string, unknown>) =>
    section === "Payouts" &&
    openPayout(item) &&
    typeof item.review_due_at === "string" &&
    Date.parse(item.review_due_at) <= Date.now();
  const overdueCount = items.filter(overduePayout).length;
  const allQuery = `${query} ${localSearch}`.trim().toLowerCase();
  const statuses = [
    ...new Set(
      items.map((item) =>
        String(item.status || item.account_status || "active"),
      ),
    ),
  ].sort();
  const recordDate = (item: Record<string, unknown>) =>
    String(
      section === "Call history"
        ? item.started_at || item.created_at || ""
        : item.requested_at || item.created_at || item.submitted_at || "",
    );
  const filteredRows = items
    .filter((item) => {
      const value = recordDate(item);
      const dateOnly = value.slice(0, 10);
      return (
        JSON.stringify(item).toLowerCase().includes(allQuery) &&
        (statusFilter === "all" ||
          String(item.status || item.account_status || "active") ===
            statusFilter) &&
        (section !== "Users" ||
          memberTypeFilter === "all" ||
          (memberTypeFilter === "hosts" && item.is_host === true) ||
          (memberTypeFilter === "male-users" && item.gender === "Male")) &&
        ((section !== "Users" && section !== "Hosts") ||
          presenceFilter === "all" ||
          (presenceFilter === "in-call" && item.is_in_call === true) ||
          (presenceFilter === "call-unconfirmed" &&
            item.call_status_unconfirmed === true) ||
          (presenceFilter === "online" &&
            item.is_online === true) ||
          (presenceFilter === "offline" &&
            item.is_online !== true)) &&
        (!dateFrom || dateOnly >= dateFrom) &&
        (!dateTo || dateOnly <= dateTo)
      );
    })
    .sort((a, b) => {
      const one = recordDate(a);
      const two = recordDate(b);
      if (section === "Payouts") {
        if (overduePayout(a) !== overduePayout(b))
          return overduePayout(a) ? -1 : 1;
        if (openPayout(a) !== openPayout(b)) return openPayout(a) ? -1 : 1;
      }
      return sort === "newest"
        ? two.localeCompare(one)
        : one.localeCompare(two);
    });
  const perPage = 12;
  const pages = Math.max(1, Math.ceil(filteredRows.length / perPage));
  const rows = filteredRows.slice((page - 1) * perPage, page * perPage);
  const profile = (item: Record<string, unknown>) =>
    item.profile && typeof item.profile === "object"
      ? (item.profile as Record<string, unknown>)
      : {};
  const title = (item: Record<string, unknown>) =>
    String(
      section === "Support"
        ? item.subject || profile(item).display_name || item.phone || item.id
        : section === "Call history"
          ? `${item.caller_name || item.caller_phone || "Unknown caller"} → ${item.host_name || item.host_phone || "Unknown Host"}`
        : profile(item).display_name ||
            item.display_name ||
            item.reported_user_name ||
            item.action ||
            item.special_label ||
            item.phone ||
            item.host_phone ||
            item.id,
    );
  const detail = (item: Record<string, unknown>) => {
    if (section === "Payments")
      return `₹${Number(item.amount_paise || 0) / 100} · ${Number(item.coins || 0)} coins`;
    if (section === "Call history")
      return `${item.status === "connected" ? "In progress" : String(item.status || "unknown").replaceAll("_", " ")} · ${formatTalkDuration(item.duration_seconds)} · ${Number(item.coins_spent || 0)} coins spent · ₹${Number(item.host_earnings_paise || 0) / 100} Host earnings`;
    const value = String(
      item.status ||
        item.account_status ||
        item.username ||
        item.reason ||
        item.entity_type ||
        (item.coins ? `${item.coins} coins` : "—"),
    );
    if (section === "Payouts") {
      const label =
        value === "pending"
          ? "Pending review"
          : value === "in_review" || value === "processing"
            ? "In review"
            : value === "completed"
              ? "Payment confirmed"
              : value === "rejected"
                ? "Rejected — earnings returned"
                : value === "failed"
                  ? "Payment failed — earnings returned"
                  : value;
      return overduePayout(item) ? `Overdue — ${label}` : label;
    }
    if (section === "Hosts" && String(item.status || "") === "new")
      return item.is_new ? "New today · Not a Host yet" : "Not a Host yet";
    if (section === "Support")
      return `${String(item.category || "other")} · ${value.replaceAll("_", " ")}`;
    if (section === "Account deletions")
      return value === "processing" ? "In review" : value[0].toUpperCase() + value.slice(1);
    return value === "archived" ? "Deleted" : value;
  };
  const statusLabel = (status: string) =>
    section === "Account deletions"
      ? status === "processing"
        ? "In review"
        : status[0].toUpperCase() + status.slice(1)
      : section === "Payments"
      ? status === "created"
        ? "Not confirmed"
        : status === "authorized"
          ? "Capture pending"
          : status === "captured"
            ? "Captured"
            : status === "failed"
              ? "Failed"
              : status === "expired"
                ? "Expired"
                : status === "refunded"
                  ? "Refunded"
                  : status
      : section === "Call history"
        ? status === "connected"
          ? "In progress"
          : status === "ended"
            ? "Ended"
            : status === "rejected"
              ? "Declined"
              : status[0].toUpperCase() + status.slice(1)
      : section === "Payouts"
      ? status === "pending"
        ? "Pending review"
        : status === "in_review" || status === "processing"
          ? "In review"
          : status === "completed"
            ? "Payment confirmed"
            : status === "rejected"
              ? "Rejected"
              : status === "failed"
                ? "Payment failed"
                : status
      : status;
  const date = (item: Record<string, unknown>) =>
    section === "Account deletions"
      ? `Requested ${formatDateTime(String(item.requested_at || ""))} · Scheduled ${formatDateTime(String(item.scheduled_for || ""))}`
      : section === "Call history"
        ? `Started ${item.started_at ? formatDateTime(String(item.started_at)) : "Not connected"} · Ended ${item.ended_at ? formatDateTime(String(item.ended_at)) : item.status === "connected" ? "In progress" : "No end time"} · ${formatTalkDuration(item.duration_seconds)}`
      : section === "Payouts"
      ? `₹${Number(item.amount_paise || 0) / 100} · Requested ${formatDateTime(String(item.created_at || ""))}${item.review_due_at ? ` · Review by ${formatDateTime(String(item.review_due_at))}` : ""} · Host total paid ₹${Number(item.total_withdrawn_paise || 0) / 100} · Available ₹${Number(item.available_earnings_paise || 0) / 100}`
      : section === "Coin packs"
        ? `₹${Number(item.price_paise || 0) / 100} · ${item.active ? "Active" : "Inactive"}`
        : section === "Hosts"
          ? `Joined ${formatDateTime(String(profile(item).created_at || item.submitted_at || ""))}`
          : formatDateTime(String(item.created_at || item.submitted_at || ""));
  const controls = (item: Record<string, unknown>) => {
    const id = String(item.id || item.phone || "");
    const disabled = saving === id;
    if (section === "Hosts") {
      const status = String(item.status || "");
      if (status === "new" && canCreateHost)
        return (
          <div className="record-actions host-record-actions">
            <button
              className="host-action host-action--primary"
              onClick={() => setHostAssistTarget(item)}
              disabled={disabled}
            >
              Set up Host
            </button>
          </div>
        );
      if (status === "pending")
        return (
          <div className="record-actions host-record-actions">
            {canCreateHost && (
              <button
                className="host-action host-action--primary"
                onClick={() => setHostAssistTarget(item)}
                disabled={disabled}
              >
                Update details
              </button>
            )}
            <button
              className="host-action host-action--approve"
              onClick={() =>
                void act("review_host", item, { id, status: "approved" })
              }
              disabled={disabled}
            >
              Approve
            </button>
            <button
              className="host-action host-action--reject"
              onClick={() =>
                void act("review_host", item, { id, status: "rejected" })
              }
              disabled={disabled}
            >
              Reject
            </button>
          </div>
        );
      if (status === "archived")
        return (
          <div className="record-actions host-record-actions">
            <button
              className="host-action host-action--restore"
              onClick={() =>
                void act("review_host", item, { id, status: "approved" })
              }
              disabled={disabled}
            >
              Restore Host
            </button>
          </div>
        );
      if (status === "inactive")
        return (
          <div className="record-actions host-record-actions">
            <button
              className="host-action host-action--activate"
              onClick={() =>
                void act("review_host", item, { id, status: "approved" })
              }
              disabled={disabled}
            >
              Activate Host
            </button>
            <button
              className="host-action host-action--delete"
              onClick={() =>
                void act("review_host", item, { id, status: "archived" })
              }
              disabled={disabled}
            >
              Delete Host
            </button>
          </div>
        );
      if (status === "approved")
        return (
          <div className="record-actions host-record-actions">
            {canCreateHost && (
              <button
                className="host-action host-action--primary"
                onClick={() => setHostEditTarget(item)}
                disabled={disabled}
              >
                Edit details
              </button>
            )}
            <button
              className={`host-action ${
                item.is_online === true
                  ? "host-action--offline"
                  : "host-action--online"
              }`}
              onClick={() =>
                void act(
                  "set_host_availability",
                  item,
                  {
                    phone: String(item.phone || ""),
                    accepting_calls: item.is_online !== true,
                  },
                  item.is_online === true
                    ? "Host set offline."
                    : "Host set online.",
                )
              }
              disabled={disabled}
            >
              {item.is_online === true ? "Go offline" : "Go online"}
            </button>
            <button
              className="host-action host-action--inactive"
              onClick={() =>
                void act("review_host", item, { id, status: "inactive" })
              }
              disabled={disabled}
            >
              Make inactive
            </button>
            <button
              className="host-action host-action--delete"
              onClick={() =>
                void act("review_host", item, { id, status: "archived" })
              }
              disabled={disabled}
            >
              Delete Host
            </button>
          </div>
        );
      return (
        <div className="record-actions host-record-actions">
          <button
            className="host-action host-action--inactive"
            onClick={() =>
              void act("review_host", item, { id, status: "inactive" })
            }
            disabled={disabled}
          >
            Make inactive
          </button>
          <button
            className="host-action host-action--delete"
            onClick={() =>
              void act("review_host", item, { id, status: "archived" })
            }
            disabled={disabled}
          >
            Delete Host
          </button>
        </div>
      );
    }
    if (section === "Payouts") {
      const status = String(item.status || "");
      if (["completed", "rejected", "failed"].includes(status))
        return (
          <span className="action-complete">
            {status === "completed" ? "Payment confirmed" : "Closed"}
          </span>
        );
      return (
        <div className="record-actions">
          {status === "pending" ? (
            <button
              onClick={() => setPayoutAction({ item, mode: "review" })}
              disabled={disabled}
            >
              Start review
            </button>
          ) : (
            <span className="action-complete">In review</span>
          )}
          <button
            onClick={() => setPayoutAction({ item, mode: "reject" })}
            disabled={disabled}
          >
            Reject
          </button>
        </div>
      );
    }
    if (section === "Users") {
      const status = String(item.account_status || "active");
      if (status === "archived")
        return (
          <div className="record-actions">
            <button
              onClick={() =>
                void act("set_user_status", item, {
                  phone: item.phone,
                  status: "active",
                })
              }
              disabled={disabled}
            >
              Restore user
            </button>
          </div>
        );
      if (status === "inactive")
        return (
          <div className="record-actions">
            <button
              onClick={() =>
                void act("set_user_status", item, {
                  phone: item.phone,
                  status: "active",
                })
              }
              disabled={disabled}
            >
              Activate user
            </button>
            <button
              onClick={() =>
                void act("set_user_status", item, {
                  phone: item.phone,
                  status: "archived",
                })
              }
              disabled={disabled}
            >
              Delete user
            </button>
          </div>
        );
      return (
        <div className="record-actions">
          <button
            onClick={() =>
              void act("set_user_status", item, {
                phone: item.phone,
                status: "inactive",
              })
            }
            disabled={disabled}
          >
            Make inactive
          </button>
          <button
            onClick={() =>
              void act("set_user_status", item, {
                phone: item.phone,
                status: "archived",
              })
            }
            disabled={disabled}
          >
            Delete user
          </button>
        </div>
      );
    }
    if (section === "Account deletions") {
      const status = String(item.status || "pending");
      if (status === "cancelled" || status === "completed")
        return (
          <span className="action-complete">
            {status === "cancelled" ? "Request cancelled" : "Completed"}
          </span>
        );
      const review = (next: "processing" | "cancelled") => {
        if (
          next === "cancelled" &&
          !window.confirm(
            "Cancel this account-deletion request? This will not delete the account.",
          )
        )
          return;
        const note =
          next === "cancelled"
            ? window.prompt("Optional cancellation note:") || ""
            : "";
        void act(
          "review_account_deletion_request",
          item,
          { phone: item.phone, status: next, note: note.trim() },
          next === "processing"
            ? "Deletion request moved to review."
            : "Deletion request cancelled.",
        );
      };
      const completeDeletion = () => {
        const typed = window.prompt(
          `Permanently delete ${String(item.original_phone || item.phone)}?\n\n` +
            "This removes their profile, photos, ID documents, bank/UPI details, messages and login. " +
            "Payment, coin, earnings, call, support and safety records are kept under an archive ID, " +
            "and any remaining coins or earnings are forfeited.\n\n" +
            "The mobile number can then sign up again as a brand-new account.\n\n" +
            "This cannot be undone. Type DELETE to confirm.",
        );
        if (typed?.trim().toUpperCase() !== "DELETE") return;
        void act(
          "complete_account_deletion",
          item,
          { phone: item.phone },
          "Account deleted.",
        );
      };
      return (
        <div className="record-actions">
          {status === "pending" && (
            <button onClick={() => review("processing")} disabled={disabled}>
              Start review
            </button>
          )}
          {status === "processing" && (
            <button
              onClick={completeDeletion}
              disabled={disabled}
              style={{ background: "#b42318", borderColor: "#b42318", color: "#fff" }}
            >
              Complete deletion
            </button>
          )}
          <button onClick={() => review("cancelled")} disabled={disabled}>
            Cancel request
          </button>
        </div>
      );
    }
    if (section === "Reports") {
      const status = String(item.status || "");
      if (["Resolved", "Rejected"].includes(status))
        return <span className="action-complete">{status}</span>;
      const close = (next: "Resolved" | "Rejected") => {
        const note = window
          .prompt(
            `${next === "Resolved" ? "Resolution" : "Rejection"} note (required):`,
          )
          ?.trim();
        if (note) void act("review_safety", item, { id, status: next, note });
      };
      return (
        <div className="record-actions">
          {status !== "Under review" && (
            <button
              onClick={() =>
                void act("review_safety", item, { id, status: "Under review" })
              }
              disabled={disabled}
            >
              Review
            </button>
          )}
          <button onClick={() => close("Resolved")} disabled={disabled}>
            Resolve
          </button>
          <button onClick={() => close("Rejected")} disabled={disabled}>
            Reject
          </button>
        </div>
      );
    }
    if (section === "Support") {
      const status = String(item.status || "");
      if (status === "resolved")
        return <span className="action-complete">Resolved</span>;
      const compose = (resolve = false) => {
        setSupportResolve(resolve);
        setNoteTarget(item);
        setNoteDraft("");
      };
      return (
        <div className="record-actions">
          {status === "open" && (
            <button
              onClick={() =>
                void act(
                  "review_support_ticket",
                  item,
                  { id },
                  "Ticket moved to In review.",
                )
              }
              disabled={disabled}
            >
              Start review
            </button>
          )}
          <button onClick={() => compose(false)} disabled={disabled}>
            Reply
          </button>
          <button onClick={() => compose(true)} disabled={disabled}>
            Resolve
          </button>
        </div>
      );
    }
    return null;
  };
  const hasDocument = (
    item: Record<string, unknown>,
    kind: "aadhaar" | "pan",
  ) => {
    const application = item.application_profile;
    const newerPath =
      application && typeof application === "object"
        ? (application as Record<string, unknown>)[`${kind}Path`]
        : undefined;
    const legacyPath = item[`${kind}_path`];
    return (
      (typeof newerPath === "string" && newerPath.length > 0) ||
      (typeof legacyPath === "string" && legacyPath.length > 0)
    );
  };
  const extraControls = (item: Record<string, unknown>) => {
    const id = String(item.id || item.phone || "");
    const disabled = saving === id;
    const account =
      item.bank_account && typeof item.bank_account === "object"
        ? (item.bank_account as Record<string, unknown>)
        : null;
    const method = account?.payout_method === "upi" ? "UPI ID" : "bank account";
    if (section === "Hosts" && account?.status === "pending_verification")
      return (
        <div className="record-actions">
          <button
            disabled={disabled}
            onClick={() =>
              void act(
                "review_bank_account",
                item,
                { phone: item.phone, status: "verified" },
                `${method} verified.`,
              )
            }
          >
            Verify {method}
          </button>
          <button
            disabled={disabled}
            onClick={() => {
              const note = window
                .prompt(`Reason for rejecting this ${method}?`)
                ?.trim();
              if (note)
                void act(
                  "review_bank_account",
                  item,
                  { phone: item.phone, status: "rejected", note },
                  `${method} rejected.`,
                );
            }}
          >
            Reject {method}
          </button>
        </div>
      );
    if (
      section === "Payments" &&
      item.status === "captured" &&
      !item.credited_at
    )
      return (
        <div className="record-actions">
          <button
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  "Credit these captured coins to this user wallet? This is audit logged and cannot be reversed here.",
                )
              )
                void act(
                  "reconcile_payment",
                  item,
                  { id: item.id },
                  "Wallet credited successfully.",
                );
            }}
          >
            Credit wallet
          </button>
        </div>
      );
    if (
      section === "Payouts" &&
      ["in_review", "processing"].includes(String(item.status || ""))
    )
      return (
        <div className="record-actions">
          <button
            disabled={disabled}
            onClick={() => setPayoutAction({ item, mode: "complete" })}
          >
            Confirm payment sent
          </button>
          <button
            disabled={disabled}
            onClick={() => setPayoutAction({ item, mode: "failed" })}
          >
            Mark failed
          </button>
        </div>
      );
    if (section === "Reports")
      return (
        <div className="record-actions">
          <button
            disabled={disabled}
            onClick={() => {
              setNoteTarget(item);
              setNoteDraft("");
            }}
          >
            Add note
          </button>
        </div>
      );
    return null;
  };
  const exportRows = () => {
    const values = filteredRows.map((item) => ({
      name: title(item),
      status: detail(item),
      date: date(item),
      phone: String(profile(item).phone || item.phone || item.host_phone || ""),
      amount: item.amount_paise ? Number(item.amount_paise) / 100 : "",
    }));
    const headers = Object.keys(
      values[0] || { name: "", status: "", date: "", phone: "", amount: "" },
    );
    const csv = [
      headers.join(","),
      ...values.map((row) =>
        headers
          .map((header) =>
            JSON.stringify(row[header as keyof typeof row] ?? ""),
          )
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `aasai-talk-${section.toLowerCase().replaceAll(" ", "-")}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const saveNote = () => {
    if (noteTarget && noteDraft.trim()) {
      if (section === "Support")
        void act(
          "reply_support_ticket",
          noteTarget,
          {
            id: noteTarget.id,
            message: noteDraft.trim(),
            resolve: supportResolve,
          },
          supportResolve
            ? "Ticket resolved and member notified."
            : "Reply sent to the member.",
        ).then(() => {
          setNoteDraft("");
          setNoteTarget(null);
          setSupportResolve(false);
        });
      else
        void act(
          "add_moderation_note",
          noteTarget,
          {
            entity_type: "safety_report",
            entity_id: noteTarget.id,
            note: noteDraft.trim(),
          },
          "Internal note saved.",
        ).then(() => {
          setNoteDraft("");
          setNoteTarget(null);
        });
    }
  };
  const savePayoutAction = (reference: string, note: string) => {
    if (!payoutAction) return;
    const status =
      payoutAction.mode === "review"
        ? "in_review"
        : payoutAction.mode === "complete"
          ? "completed"
          : payoutAction.mode === "reject"
            ? "rejected"
            : "failed";
    const success =
      status === "completed"
        ? "Payment confirmed and recorded."
        : status === "in_review"
          ? "Payout moved to In review."
          : status === "rejected"
            ? "Payout rejected and earnings restored."
            : "Payment failed and earnings restored.";
    void act(
      "review_payout",
      payoutAction.item,
      {
        id: payoutAction.item.id,
        status,
        reference: reference || undefined,
        note,
      },
      success,
    ).then(() => setPayoutAction(null));
  };
  return (
    <>
      {payoutAction && (
        <PayoutReviewModal
          action={payoutAction}
          saving={saving !== null}
          onClose={() => setPayoutAction(null)}
          onSave={savePayoutAction}
        />
      )}
      {hostAssistTarget && (
        <HostOnboardingModal
          item={hostAssistTarget}
          saving={saving !== null}
          onClose={() => setHostAssistTarget(null)}
          onSave={async (payload) => {
            setSaving(String(hostAssistTarget.phone || ""));
            setError("");
            setNotice("");
            try {
              await adminRequest(session, "assist_host_onboarding", payload);
              setHostAssistTarget(null);
              await load();
              setNotice(
                payload.approve
                  ? "Host approved after assisted setup."
                  : "Host details saved for review.",
              );
            } finally {
              setSaving(null);
            }
          }}
        />
      )}
      {hostEditTarget && (
        <HostEditModal
          item={hostEditTarget}
          saving={saving === String(hostEditTarget.phone || "")}
          onClose={() => setHostEditTarget(null)}
          onSave={async (submission) => {
            setSaving(String(hostEditTarget.phone || ""));
            setError("");
            setNotice("");
            try {
              const result = await adminMultipartRequest(session, "update_host_details", submission);
              setHostEditTarget(null);
              await load();
              setNotice(
                result.phone_change_requested === true
                  ? "Host details updated. The Host must confirm the new phone number in the app."
                  : "Host details updated.",
              );
            } finally {
              setSaving(null);
            }
          }}
        />
      )}
      {creatingInstagramHost && (
        <InstagramHostModal
          saving={saving !== null}
          onClose={() => setCreatingInstagramHost(false)}
          onSave={async (submission) => {
            setSaving("instagram-host");
            setError("");
            setNotice("");
            try {
              const result = await adminMultipartRequest(session, "create_instagram_host", submission);
              await load();
              const saveMessage =
                submission.payload.approve === true
                  ? "Instagram Host profile created and approved."
                  : "Instagram Host profile created for review.";
              setNotice(
                result.photo_scan_fallback === true
                  ? `${saveMessage} Google Vision billing is disabled, so the photo was handled through your required manual safety review.`
                  : saveMessage,
              );
              setCreatingInstagramHost(false);
            } finally {
              setSaving(null);
            }
          }}
        />
      )}
      <div className="panel live-workspace">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">
              {section === "Hosts" || section === "Users"
                ? "LIVE DATA · ONLINE STATUS UPDATES EVERY 30 SECONDS"
                : "LIVE DATA"}
            </p>
            <h2>
              {section}
              {section === "Audit log" || section === "Call history"
                ? ""
                : " operations"}
            </h2>
            <p>
              {section === "Payouts"
                ? overdueCount
                  ? `${overdueCount} overdue request${overdueCount === 1 ? "" : "s"} needs attention. Open requests are prioritised oldest first.`
                  : "Open requests are prioritised oldest first so you can meet the review target."
                : section === "Call history"
                  ? "User charges and Host earnings are summed from their billing ledgers. Load older calls to browse, search, or filter prior records."
                : section === "Users" || section === "Hosts"
                  ? "Host availability reflects the Go online setting. A call is shown as live only when both participants have sent a heartbeat within 5 minutes; otherwise its connected record is marked not verified."
                  : "Protected records from Supabase."}
            </p>
          </div>
          <div className="workspace-heading-actions">
            {section === "Hosts" && canCreateHost && (
              <button
                className="primary-button"
                onClick={() => setCreatingInstagramHost(true)}
                disabled={saving !== null}
              >
                + New Instagram Host
              </button>
            )}
            <small aria-live="polite">
              {refreshing
                ? "Refreshing…"
                : lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
                  : ""}
            </small>
            <button
              className="outline-button"
              onClick={exportRows}
              disabled={loading || !filteredRows.length}
            >
              {section === "Call history" ? "Export loaded CSV" : "Export CSV"}
            </button>
            <button
              className="outline-button"
              onClick={() => void load()}
              disabled={loading || refreshing}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        {section === "Payments" && (
          <div className="payment-status-guide">
            <strong>How to read payment status</strong>
            <span>
              Created means payment is not confirmed and coins are not credited.
              Captured means Cashfree confirmed payment. Wallet credit is tracked
              separately; only captured payments can be reconciled here.
            </span>
          </div>
        )}
        <div className="workspace-tools">
          <label>
            <span>⌕</span>
            <input
              value={localSearch}
              onChange={(event) => {
                setLocalSearch(event.target.value);
                setPage(1);
              }}
              placeholder={`Search ${section.toLowerCase()}`}
            />
          </label>
          {section === "Users" && (
            <select
              aria-label="Filter users by member type"
              value={memberTypeFilter}
              onChange={(event) => {
                setMemberTypeFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All members</option>
              <option value="hosts">Hosts</option>
              <option value="male-users">Male users</option>
            </select>
          )}
          {(section === "Hosts" || section === "Users") && (
            <select
              aria-label="Filter by presence status"
              value={presenceFilter}
              onChange={(event) => {
                setPresenceFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">All presence statuses</option>
              <option value="online">Online now</option>
              <option value="offline">Offline</option>
              <option value="in-call">In a call</option>
              <option value="call-unconfirmed">Call status not verified</option>
            </select>
          )}
          {(section === "Payouts" || section === "Call history") && (
            <>
              <label className="date-filter">
                <span>From</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => {
                    setDateFrom(event.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <label className="date-filter">
                <span>To</span>
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(event) => {
                    setDateTo(event.target.value);
                    setPage(1);
                  }}
                />
              </label>
            </>
          )}
          <select
            value={statusFilter}
            onChange={(event) => {
              setStatusFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All statuses</option>
            {statuses.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as "newest" | "oldest")
            }
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
          <small>
            {section === "Call history"
              ? `${items.length} calls loaded`
              : `${filteredRows.length} records`}
          </small>
        </div>
        {noteTarget && (
          <section className="case-composer">
            <div>
              <strong>Add internal note</strong>
              <span>{title(noteTarget)}</span>
            </div>
            <textarea
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder="Write a clear internal note for the moderation timeline…"
              maxLength={2000}
            />
            <div>
              <button
                className="outline-button"
                onClick={() => {
                  setNoteTarget(null);
                  setNoteDraft("");
                }}
                disabled={saving !== null}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                onClick={saveNote}
                disabled={!noteDraft.trim() || saving !== null}
              >
                {saving ? "Saving…" : "Save note"}
              </button>
            </div>
          </section>
        )}
        {loading ? (
          <PortalLoader label={`Loading ${section.toLowerCase()}`} />
        ) : (
          <div className="live-list">
            {rows.map((item) => (
              <article
                key={String(item.id || item.phone)}
                className={
                  section === "Hosts" && item.status === "archived"
                    ? "host-row host-row--deleted"
                    : section === "Hosts" && item.status === "inactive"
                      ? "host-row host-row--inactive"
                      : undefined
                }
              >
                <div>
                  <div className="member-title-line">
                    <strong>{title(item)}</strong>
                    {(section === "Hosts" || section === "Users") && (
                      <span
                        className={`member-online-badge ${
                          item.is_online === true ? "is-online" : ""
                        }`}
                      >
                        {item.is_online === true ? "Online" : "Offline"}
                      </span>
                    )}
                    {(section === "Hosts" || section === "Users") &&
                      (item.is_in_call === true ||
                        item.call_status_unconfirmed === true ||
                        item.incoming_call === true) && (
                        <span
                          className={`member-online-badge ${
                            item.is_in_call === true
                              ? "is-in-call"
                              : item.call_status_unconfirmed === true
                                ? "is-call-unconfirmed"
                                : "is-incoming-call"
                          }`}
                        >
                          {item.is_in_call === true
                            ? "In call"
                            : item.call_status_unconfirmed === true
                              ? "Status not verified"
                              : "Incoming call"}
                        </span>
                      )}
                  </div>
                  {section === "Payments" && (
                    <div className={`payment-status-badge payment-status-badge--${paymentStatus(item).tone}`}>
                      {paymentStatus(item).label}
                    </div>
                  )}
                  <span>{detail(item)}</span>
                  {(section === "Hosts" || section === "Users") &&
                    typeof item.last_seen_at === "string" && (
                      <small className="member-last-active">
                        Last active {formatDateTime(String(item.last_seen_at))}
                      </small>
                    )}
                  <small>{date(item)}</small>
                  <button
                    className="detail-trigger"
                    onClick={() => setSelected(item)}
                  >
                    Open details
                  </button>
                </div>
                <div className="record-control-stack">
                  {controls(item)}
                  {extraControls(item)}
                  {section === "Hosts" && (
                    <div className="host-document-actions">
                      <div className="record-actions host-record-actions">
                        <button
                          className="host-action host-action--document"
                          onClick={() => void viewDocument(item, "aadhaar")}
                          disabled={
                            saving === String(item.id) ||
                            !hasDocument(item, "aadhaar")
                          }
                          title={
                            hasDocument(item, "aadhaar")
                              ? "Open Aadhaar document"
                              : "No secure Aadhaar file was uploaded for this application."
                          }
                        >
                          View Aadhaar
                        </button>
                        <button
                          className="host-action host-action--document"
                          onClick={() => void viewDocument(item, "pan")}
                          disabled={
                            saving === String(item.id) ||
                            !hasDocument(item, "pan")
                          }
                          title={
                            hasDocument(item, "pan")
                              ? "Open PAN document"
                              : "No secure PAN file was uploaded for this application."
                          }
                        >
                          View PAN
                        </button>
                      </div>
                      {(!hasDocument(item, "aadhaar") ||
                        !hasDocument(item, "pan")) && (
                        <small className="document-unavailable">
                          No secure document uploaded
                        </small>
                      )}
                    </div>
                  )}
                </div>
              </article>
            ))}
            {!rows.length && <p className="admin-empty">No records found.</p>}
          </div>
        )}
        {!loading &&
          (pages > 1 || (section === "Call history" && callHistoryHasMore)) && (
          <div className="list-pagination">
            <button
              className="outline-button"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="outline-button"
              disabled={page === pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
            {section === "Call history" &&
              callHistoryHasMore && (
                <button
                  className="outline-button"
                  onClick={() => void load(false, true)}
                  disabled={refreshing}
                >
                  {refreshing ? "Loading…" : "Load older calls"}
                </button>
              )}
          </div>
        )}
        {error && <p className="login-message">{error}</p>}
        {notice && (
          <p className="workspace-notice" role="status">
            ✓ {notice}
          </p>
        )}
      </div>
      {selected && (
        <div className="drawer-backdrop" onMouseDown={() => setSelected(null)}>
          <aside
            className="record-drawer"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <p className="eyebrow">RECORD DETAILS</p>
                <h2>{title(selected)}</h2>
              </div>
              <button
                className="drawer-close"
                onClick={() => setSelected(null)}
                aria-label="Close details"
              >
                ×
              </button>
            </header>
            <RecordDetails section={section} item={selected} open />
          </aside>
        </div>
      )}
    </>
  );
}
function PayoutReviewModal({
  action,
  saving,
  onClose,
  onSave,
}: {
  action: PayoutAction;
  saving: boolean;
  onClose: () => void;
  onSave: (reference: string, note: string) => void;
}) {
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const item = action.item;
  const account =
    item.bank_account && typeof item.bank_account === "object"
      ? (item.bank_account as Record<string, unknown>)
      : {};
  const isUpi = account.payout_method === "upi";
  const title =
    action.mode === "review"
      ? "Start payout review"
      : action.mode === "complete"
        ? "Confirm payment sent"
        : action.mode === "reject"
          ? "Reject withdrawal"
          : "Mark payment failed";
  const needsReference = action.mode === "complete";
  const needsDestination = action.mode === "complete";
  const needsNote = true;
  const valid =
    (!needsReference || reference.trim().length > 0) &&
    (!needsNote || note.trim().length > 0);
  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="record-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(event) => event.stopPropagation()}
        style={{ maxWidth: 620 }}
      >
        <header>
          <div>
            <p className="eyebrow">MANUAL PAYOUT</p>
            <h2>{title}</h2>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="detail-card" style={{ gap: 18 }}>
          <div className="payout-review-amount">
            <span>Withdrawal amount</span>
            <strong>₹{Number(item.amount_paise || 0) / 100}</strong>
          </div>
          {needsDestination && (
            <section className="payout-destination-card">
              <p className="eyebrow">SEND TO VERIFIED DESTINATION</p>
              <strong>{String(account.account_holder_name || "Host")}</strong>
              <span>{isUpi ? "UPI ID" : "Bank account"}</span>
              <b>
                {isUpi
                  ? String(account.upi_id || "Not available")
                  : String(account.account_number || "Not available")}
              </b>
              {!isUpi && (
                <small>
                  IFSC: {String(account.ifsc_code || "Not available")}
                </small>
              )}
            </section>
          )}
          <label className="auth-field">
            <span>
              {needsReference
                ? "UTR / transfer reference"
                : "Internal reviewer note"}
            </span>
            {needsReference ? (
              <input
                value={reference}
                onChange={(event) => setReference(event.target.value)}
                placeholder="Enter the reference from your bank or GPay"
                autoFocus
              />
            ) : (
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={
                  action.mode === "review"
                    ? "Why are you starting this review?"
                    : "Explain this decision for the Host."
                }
                rows={4}
              />
            )}
          </label>
          {needsReference && (
            <label className="auth-field">
              <span>Internal payment note</span>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Example: Paid to verified UPI ID after final check."
                rows={4}
              />
            </label>
          )}
          <p className="payout-review-help">
            {action.mode === "complete"
              ? "Check the destination and complete the transfer first. Both the UTR and payment note are required. They are kept in the admin record only."
              : action.mode === "review"
                ? "The Host will see that the request is being checked."
                : "This action is recorded and the Host will see the outcome in their withdrawal history."}
          </p>
          <div className="record-actions">
            <button
              className="outline-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              className="primary-button"
              onClick={() => onSave(reference.trim(), note.trim())}
              disabled={!valid || saving}
            >
              {saving
                ? "Saving…"
                : action.mode === "complete"
                  ? "Confirm payment"
                  : action.mode === "review"
                    ? "Start review"
                    : action.mode === "reject"
                      ? "Reject request"
                      : "Mark failed"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
function HostEditModal({
  item,
  saving,
  onClose,
  onSave,
}: {
  item: Record<string, unknown>;
  saving: boolean;
  onClose: () => void;
  onSave: (submission: HostEditSubmission) => Promise<void>;
}) {
  const profile =
    item.profile && typeof item.profile === "object"
      ? (item.profile as Record<string, unknown>)
      : {};
  const application =
    item.application_profile && typeof item.application_profile === "object"
      ? (item.application_profile as Record<string, unknown>)
      : {};
  const payout =
    item.bank_account && typeof item.bank_account === "object"
      ? (item.bank_account as Record<string, unknown>)
      : {};
  const compliance =
    item.compliance && typeof item.compliance === "object"
      ? (item.compliance as Record<string, unknown>)
      : {};
  const pendingPhone =
    item.pending_phone_change && typeof item.pending_phone_change === "object"
      ? (item.pending_phone_change as Record<string, unknown>)
      : null;
  const [name, setName] = useState(String(profile.display_name || ""));
  const [username, setUsername] = useState(String(profile.username || ""));
  const [dateOfBirth, setDateOfBirth] = useState(String(profile.date_of_birth || ""));
  const [city, setCity] = useState(String(profile.city || ""));
  const [bio, setBio] = useState(String(profile.bio || ""));
  const [languages, setLanguages] = useState(
    Array.isArray(profile.languages) ? profile.languages.filter((value): value is string => typeof value === "string") : [],
  );
  const [interests, setInterests] = useState(
    Array.isArray(profile.interests) ? profile.interests.filter((value): value is string => typeof value === "string") : [],
  );
  const [audio, setAudio] = useState(application.audio === true || application.audio === "true");
  const [video, setVideo] = useState(application.video === true || application.video === "true");
  const [acceptingAudioCalls, setAcceptingAudioCalls] = useState(item.accepting_audio_calls !== false);
  const [acceptingVideoCalls, setAcceptingVideoCalls] = useState(item.accepting_video_calls !== false);
  const [newPhone, setNewPhone] = useState("");
  const [photo, setPhoto] = useState<File | undefined>();
  const [aadhaarFile, setAadhaarFile] = useState<File | undefined>();
  const [panFile, setPanFile] = useState<File | undefined>();
  const [pan, setPan] = useState("");
  const [aadhaar, setAadhaar] = useState("");
  const [identityAttested, setIdentityAttested] = useState(false);
  const [panVerified, setPanVerified] = useState(compliance.pan_verified === true);
  const [aadhaarVerified, setAadhaarVerified] = useState(compliance.aadhaar_verified === true);
  const [method, setMethod] = useState<"upi" | "bank" | "">(
    payout.payout_method === "upi" || payout.payout_method === "bank" ? payout.payout_method : "",
  );
  const [holder, setHolder] = useState(String(payout.account_holder_name || ""));
  const [upi, setUpi] = useState(String(payout.upi_id || ""));
  const [account, setAccount] = useState(String(payout.account_number || ""));
  const [ifsc, setIfsc] = useState(String(payout.ifsc_code || ""));
  const [payoutAttested, setPayoutAttested] = useState(false);
  const [photoAttested, setPhotoAttested] = useState(false);
  const [saveError, setSaveError] = useState("");
  const hasPayoutInput = !!(method || holder.trim() || upi.trim() || account.trim() || ifsc.trim());
  const payoutValid =
    (!hasPayoutInput && !payout.payout_method) ||
    (hasPayoutInput &&
    (!!method &&
      holder.trim().length >= 2 &&
      holder.trim().length <= 120 &&
      (method === "upi"
        ? /^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9._-]{1,64}$/.test(upi.trim())
        : /^\d{9,18}$/.test(account.replace(/\s/g, "")) &&
          /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase()))));
  const identityReviewRequired =
    !!(pan || aadhaar || panFile || aadhaarFile) ||
    panVerified !== (compliance.pan_verified === true) ||
    aadhaarVerified !== (compliance.aadhaar_verified === true);
  const ready =
    name.trim().length >= 2 &&
    name.trim().length <= 50 &&
    /^[A-Za-z0-9_]{3,20}$/.test(username.trim()) &&
    isAdultHostDateOfBirth(dateOfBirth) &&
    city.trim().length >= 2 &&
    city.trim().length <= 80 &&
    bio.trim().length >= 12 &&
    bio.trim().length <= 500 &&
    languages.length >= 1 &&
    languages.length <= 4 &&
    interests.length >= 1 &&
    interests.length <= 6 &&
    (audio || video) &&
    (!acceptingAudioCalls || audio) &&
    (!acceptingVideoCalls || video) &&
    (!!profile.avatar_url || !!photo) &&
    (!photo || photoAttested) &&
    (!identityReviewRequired || identityAttested) &&
    (!photo || isValidHostUpload(photo, hostPhotoTypes, 5 * 1024 * 1024)) &&
    (!aadhaarFile || isValidHostUpload(aadhaarFile, hostDocumentTypes, 10 * 1024 * 1024)) &&
    (!panFile || isValidHostUpload(panFile, hostDocumentTypes, 10 * 1024 * 1024)) &&
    ((!pan && !panFile) || (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) && !!panFile)) &&
    ((!aadhaar && !aadhaarFile) || (/^\d{12}$/.test(aadhaar) && !!aadhaarFile)) &&
    payoutValid &&
    (!newPhone.trim() || /^\+91\d{10}$/.test(newPhone.trim()));
  const toggleOption = (
    current: string[],
    value: string,
    setValue: (next: string[]) => void,
    maximum: number,
  ) => {
    setValue(
      current.includes(value)
        ? current.filter((entry) => entry !== value)
        : current.length < maximum
          ? [...current, value]
          : current,
    );
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ready || saving) return;
    setSaveError("");
    try {
      await onSave({
        photo,
        aadhaarFile,
        panFile,
        payload: {
          phone: item.phone,
          display_name: name.trim(),
          username: username.trim(),
          date_of_birth: dateOfBirth,
          city: city.trim(),
          bio: bio.trim(),
          languages,
          interests,
          audio,
          video,
          accepting_audio_calls: acceptingAudioCalls,
          accepting_video_calls: acceptingVideoCalls,
          new_phone: newPhone.trim(),
          pan_number: pan.trim().toUpperCase(),
          aadhaar_number: aadhaar.replace(/\s/g, ""),
          admin_identity_review_attested: identityAttested,
          pan_verified: panVerified,
          aadhaar_verified: aadhaarVerified,
          account_holder_name: holder.trim(),
          payout_method: method,
          upi_id: upi.trim(),
          account_number: account.replace(/\s/g, ""),
          ifsc_code: ifsc.trim().toUpperCase(),
          payout_verified: payoutAttested,
          admin_payout_review_attested: payoutAttested,
          admin_photo_safety_attested: photoAttested,
        },
      });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Unable to update Host details.");
    }
  };
  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!saving) onClose();
      }}
    >
      <section
        className="record-drawer instagram-host-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Edit Host details"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">EDIT APPROVED HOST</p>
            <h2>{String(profile.display_name || item.phone || "Host")}</h2>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="Close" disabled={saving}>×</button>
        </header>
        <form className="detail-card assisted-host-onboarding" onSubmit={(event) => void submit(event)}>
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>Changes to profile details publish immediately. New photos require your safety review. Full PAN/Aadhaar values are used only to calculate their final four characters and are not saved.</p>
          </div>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">01 · PROFILE</p>
              <h3>Public Host details</h3>
            </div>
            <div className="host-onboarding-grid">
              <label className="auth-field"><span>Display name</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={50} required /></label>
              <label className="auth-field"><span>Username</span><input value={username} onChange={(event) => setUsername(event.target.value)} maxLength={20} required /></label>
              <label className="auth-field"><span>Date of birth</span><input type="date" value={dateOfBirth} max={maximumHostDateOfBirth()} onChange={(event) => setDateOfBirth(event.target.value)} required /></label>
              <label className="auth-field"><span>City</span><input value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} required /></label>
            </div>
            <label className="auth-field"><span>Bio</span><textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={3} maxLength={500} required /></label>
            <div>
              <p className="host-choice-label">Languages · choose 1–4</p>
              <div className="host-choice-grid">
                {instagramHostLanguages.map((value) => (
                  <label className="host-choice" key={value}><input type="checkbox" checked={languages.includes(value)} onChange={() => toggleOption(languages, value, setLanguages, 4)} />{value}</label>
                ))}
              </div>
            </div>
            <div>
              <p className="host-choice-label">Interests · choose 1–6</p>
              <div className="host-choice-grid">
                {instagramHostInterests.map((value) => (
                  <label className="host-choice" key={value}><input type="checkbox" checked={interests.includes(value)} onChange={() => toggleOption(interests, value, setInterests, 6)} />{value}</label>
                ))}
              </div>
            </div>
            {typeof profile.avatar_url === "string" && profile.avatar_url && (
              <img src={profile.avatar_url} alt="Current Host profile" className="host-edit-photo-preview" />
            )}
            <label className="auth-field"><span>Replace profile photo (optional)</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setPhoto(event.target.files?.[0])} /><small>JPG, PNG, or WEBP up to 5 MB. Published after upload and your safety attestation.</small></label>
            {photo && (
              <label className="payout-confirm-check"><input type="checkbox" checked={photoAttested} onChange={(event) => setPhotoAttested(event.target.checked)} />I personally reviewed this photo and confirm it follows the Host photo-safety rules.</label>
            )}
          </section>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading"><p className="eyebrow">02 · CALL SETTINGS</p><h3>Call capabilities and preferences</h3></div>
            <div className="host-choice-grid">
              <label className="host-choice"><input type="checkbox" checked={audio} onChange={(event) => { setAudio(event.target.checked); if (!event.target.checked) setAcceptingAudioCalls(false); }} />Audio calls enabled</label>
              <label className="host-choice"><input type="checkbox" checked={video} onChange={(event) => { setVideo(event.target.checked); if (!event.target.checked) setAcceptingVideoCalls(false); }} />Video calls enabled</label>
              <label className="host-choice"><input type="checkbox" checked={acceptingAudioCalls} disabled={!audio} onChange={(event) => setAcceptingAudioCalls(event.target.checked)} />Accept audio calls</label>
              <label className="host-choice"><input type="checkbox" checked={acceptingVideoCalls} disabled={!video} onChange={(event) => setAcceptingVideoCalls(event.target.checked)} />Accept video calls</label>
            </div>
          </section>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading"><p className="eyebrow">03 · LOGIN PHONE</p><h3>Request a verified phone-number change</h3></div>
            {pendingPhone && <p className="host-onboarding-help">A change to {String(pendingPhone.new_phone || "")} is already pending until {formatDateTime(String(pendingPhone.expires_at || ""))}. The Host must complete OTP verification in their signed-in app.</p>}
            <label className="auth-field"><span>New Indian mobile number (optional)</span><input value={newPhone} onChange={(event) => setNewPhone(event.target.value.replace(/[^\d+]/g, ""))} placeholder="+919876543210" inputMode="tel" maxLength={13} /><small>The new number is not activated until the Host verifies the OTP from the app.</small></label>
          </section>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading"><p className="eyebrow">04 · PAYOUT</p><h3>Bank account or UPI destination</h3></div>
            <label className="auth-field"><span>Payout method</span><select value={method} onChange={(event) => setMethod(event.target.value as "upi" | "bank" | "")}><option value="">Choose payout method</option><option value="upi">UPI ID</option><option value="bank">Bank account</option></select></label>
            {method && (
              <>
                <label className="auth-field"><span>Account holder name</span><input value={holder} onChange={(event) => setHolder(event.target.value)} maxLength={120} /></label>
                {method === "upi" ? (
                  <label className="auth-field"><span>UPI ID</span><input value={upi} onChange={(event) => setUpi(event.target.value)} /></label>
                ) : (
                  <div className="host-onboarding-grid">
                    <label className="auth-field"><span>Bank account number</span><input value={account} onChange={(event) => setAccount(event.target.value.replace(/\s/g, ""))} inputMode="numeric" /></label>
                    <label className="auth-field"><span>IFSC code</span><input value={ifsc} onChange={(event) => setIfsc(event.target.value.toUpperCase())} maxLength={11} /></label>
                  </div>
                )}
                <p className="host-onboarding-help">Current destination status: {String(payout.status || "Not submitted")}. A changed destination returns to pending verification unless you attest that you verified it.</p>
                <label className="payout-confirm-check"><input type="checkbox" checked={payoutAttested} onChange={(event) => setPayoutAttested(event.target.checked)} />I personally verified this payout destination with the Host.</label>
              </>
            )}
          </section>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading"><p className="eyebrow">05 · IDENTITY DOCUMENTS</p><h3>Update private KYC records</h3></div>
            <p className="host-onboarding-help">Saved PAN: {compliance.pan_last4 ? `••••${String(compliance.pan_last4)}` : "Not recorded"} · Aadhaar: {compliance.aadhaar_last4 ? `••••${String(compliance.aadhaar_last4)}` : "Not recorded"}. To replace an identifier, provide its full number and document together. Full identifiers are never stored.</p>
            <div className="host-onboarding-grid">
              <label className="auth-field"><span>Replace PAN (optional)</span><input value={pan} onChange={(event) => { setPan(event.target.value.toUpperCase()); setPanVerified(false); }} placeholder="ABCDE1234F" maxLength={10} /></label>
              <label className="auth-field"><span>Replace Aadhaar (optional)</span><input value={aadhaar} onChange={(event) => { setAadhaar(event.target.value.replace(/\D/g, "")); setAadhaarVerified(false); }} placeholder="12-digit number" inputMode="numeric" maxLength={12} /></label>
            </div>
            <div className="host-onboarding-grid">
              <label className="auth-field"><span>New Aadhaar image or PDF (optional)</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { setAadhaarFile(event.target.files?.[0]); setAadhaarVerified(false); }} /></label>
              <label className="auth-field"><span>New PAN image or PDF (optional)</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => { setPanFile(event.target.files?.[0]); setPanVerified(false); }} /></label>
            </div>
            <label className="payout-confirm-check"><input type="checkbox" checked={identityAttested} onChange={(event) => setIdentityAttested(event.target.checked)} />I personally reviewed the current or updated identity details and documents.</label>
            <div className="host-choice-grid">
              <label className="host-choice"><input type="checkbox" checked={panVerified} disabled={!identityAttested && !panVerified} onChange={(event) => setPanVerified(event.target.checked)} />PAN verified</label>
              <label className="host-choice"><input type="checkbox" checked={aadhaarVerified} disabled={!identityAttested && !aadhaarVerified} onChange={(event) => setAadhaarVerified(event.target.checked)} />Aadhaar verified</label>
            </div>
          </section>
          {saveError && <p className="login-message" role="alert">{saveError}</p>}
          <div className="host-onboarding-footer">
            <button type="button" className="outline-button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="primary-button" disabled={!ready || saving}>{saving ? "Saving…" : "Save Host details"}</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function HostOnboardingModal({
  item,
  saving,
  onClose,
  onSave,
}: {
  item: Record<string, unknown>;
  saving: boolean;
  onClose: () => void;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const profile =
    item.profile && typeof item.profile === "object"
      ? (item.profile as Record<string, unknown>)
      : {};
  const existing =
    item.bank_account && typeof item.bank_account === "object"
      ? (item.bank_account as Record<string, unknown>)
      : {};
  const hasExistingApplication = typeof item.status === "string" && item.status !== "new";
  const [pan, setPan] = useState("");
  const [aadhaar, setAadhaar] = useState("");
  const [holder, setHolder] = useState(String(existing.account_holder_name || ""));
  const [method, setMethod] = useState<"upi" | "bank">(
    existing.payout_method === "bank" ? "bank" : "upi",
  );
  const [upi, setUpi] = useState(String(existing.upi_id || ""));
  const [account, setAccount] = useState(String(existing.account_number || ""));
  const [ifsc, setIfsc] = useState(String(existing.ifsc_code || ""));
  const [verified, setVerified] = useState(existing.status === "verified");
  const [approve, setApprove] = useState(!hasExistingApplication);
  const [saveError, setSaveError] = useState("");
  const ready =
    /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim()) &&
    /^\d{12}$/.test(aadhaar.replace(/\s/g, "")) &&
    holder.trim().length >= 2 &&
    holder.trim().length <= 120 &&
    (method === "upi"
      ? /^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9._-]{1,64}$/.test(upi.trim())
      : /^\d{9,18}$/.test(account.replace(/\s/g, "")) &&
        /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase()));
  const submit = async () => {
    if (!ready || saving) return;
    setSaveError("");
    try {
      await onSave({
        phone: item.phone,
        pan_number: pan,
        aadhaar_number: aadhaar,
        account_holder_name: holder,
        payout_method: method,
        upi_id: upi,
        account_number: account,
        ifsc_code: ifsc,
        payout_verified: verified,
        approve,
      });
    } catch (cause) {
      setSaveError(
        cause instanceof Error ? cause.message : "Unable to save Host details.",
      );
    }
  };
  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!saving) onClose();
      }}
    >
      <section
        className="record-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Assisted Host setup"
        onMouseDown={(event) => event.stopPropagation()}
        style={{ maxWidth: 640 }}
      >
        <header>
          <div>
            <p className="eyebrow">ASSISTED HOST ONBOARDING</p>
            <h2>{String(profile.display_name || item.phone || "New Host")}</h2>
          </div>
          <button
            className="drawer-close"
            onClick={onClose}
            aria-label="Close"
            disabled={saving}
          >
            ×
          </button>
        </header>
        <div className="detail-card assisted-host-onboarding">
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>
              Record only details the member has provided and you have checked.
              PAN and Aadhaar are protected verification references; only their
              final four characters are retained.
            </p>
          </div>
          <section className="host-onboarding-section" aria-labelledby="verification-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">01 · IDENTITY VERIFICATION</p>
              <h3 id="verification-heading">Confirm the Host&apos;s identity</h3>
            </div>
            <div className="host-onboarding-grid">
            <label className="auth-field">
              <span>PAN number</span>
              <input
                value={pan}
                onChange={(event) => setPan(event.target.value.toUpperCase())}
                placeholder="ABCDE1234F"
                maxLength={10}
              />
            </label>
            <label className="auth-field">
              <span>Aadhaar number</span>
              <input
                value={aadhaar}
                onChange={(event) =>
                  setAadhaar(event.target.value.replace(/\D/g, ""))
                }
                placeholder="12-digit Aadhaar"
                inputMode="numeric"
                maxLength={12}
              />
            </label>
            </div>
          </section>
          <section className="host-onboarding-section" aria-labelledby="payout-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">02 · PAYOUT DESTINATION</p>
              <h3 id="payout-heading">Where should earnings be sent?</h3>
            </div>
            <label className="auth-field">
              <span>Account holder name</span>
              <input
                value={holder}
                onChange={(event) => setHolder(event.target.value)}
                placeholder="Name on bank or UPI account"
              />
            </label>
            <div className="payout-method-picker" role="group" aria-label="Payout method">
            <button
              className={method === "upi" ? "selected" : ""}
              type="button"
              onClick={() => setMethod("upi")}
            >
              <strong>UPI ID</strong>
              <span>Instantly payable</span>
            </button>
            <button
              className={method === "bank" ? "selected" : ""}
              type="button"
              onClick={() => setMethod("bank")}
            >
              <strong>Bank account</strong>
              <span>Account + IFSC</span>
            </button>
            </div>
            {method === "upi" ? (
            <label className="auth-field">
              <span>Verified UPI ID</span>
              <input
                value={upi}
                onChange={(event) => setUpi(event.target.value)}
                placeholder="name@bank"
              />
            </label>
            ) : (
            <div className="host-onboarding-grid">
              <label className="auth-field">
                <span>Bank account number</span>
                <input
                  value={account}
                  onChange={(event) =>
                    setAccount(event.target.value.replace(/\s/g, ""))
                  }
                  inputMode="numeric"
                />
              </label>
              <label className="auth-field">
                <span>IFSC code</span>
                <input
                  value={ifsc}
                  onChange={(event) =>
                    setIfsc(event.target.value.toUpperCase())
                  }
                  placeholder="ABCD0123456"
                  maxLength={11}
                />
              </label>
            </div>
            )}
          </section>
          <section className="host-onboarding-section host-onboarding-confirm" aria-labelledby="approval-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">03 · FINAL CHECK</p>
              <h3 id="approval-heading">Review before saving</h3>
            </div>
            <label className="payout-confirm-check">
            <input
              type="checkbox"
              checked={verified}
              onChange={(event) => setVerified(event.target.checked)}
            />{" "}
            I have verified this payout destination with the Host.
            </label>
            {!hasExistingApplication && (
              <label className="payout-confirm-check">
                <input
                  type="checkbox"
                  checked={approve}
                  onChange={(event) => setApprove(event.target.checked)}
                />{" "}
                Approve this member as a Host now.
              </label>
            )}
          </section>
          {saveError && (
            <p className="login-message" role="alert">
              {saveError}
            </p>
          )}
          <div className="host-onboarding-footer">
            <button
              className="outline-button"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              className="primary-button"
              disabled={!ready || saving}
              onClick={() => void submit()}
            >
              {saving
                ? "Saving…"
                : approve
                  ? "Save & approve Host"
                  : "Save for review"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
const instagramHostLanguages = [
  "Hindi",
  "English",
  "Tamil",
  "Telugu",
  "Kannada",
  "Malayalam",
  "Bengali",
  "Marathi",
  "Gujarati",
  "Punjabi",
  "Urdu",
  "Odia",
  "Assamese",
  "Konkani",
  "Other",
];
const instagramHostInterests = [
  "Music",
  "Movies",
  "Travel",
  "Food",
  "Books",
  "Poetry",
  "Coffee",
  "Comedy",
  "Fitness",
  "Fashion",
  "Gaming",
  "Sports",
  "Technology",
  "Photography",
  "Art & culture",
  "Business",
  "Spirituality",
  "Late night talks",
];
const hostPhotoTypes = ["image/jpeg", "image/png", "image/webp"];
const hostDocumentTypes = [...hostPhotoTypes, "application/pdf"];

function maximumHostDateOfBirth() {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(date.getUTCFullYear() - 18);
  return date.toISOString().slice(0, 10);
}

function isAdultHostDateOfBirth(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return value <= maximumHostDateOfBirth();
}

function isValidHostUpload(file: File | null, types: string[], maximumBytes: number) {
  return !!file && file.size > 0 && file.size <= maximumBytes && types.includes(file.type);
}

function InstagramHostModal({
  saving,
  onClose,
  onSave,
}: {
  saving: boolean;
  onClose: () => void;
  onSave: (submission: InstagramHostSubmission) => Promise<void>;
}) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [city, setCity] = useState("");
  const [bio, setBio] = useState("");
  const [languages, setLanguages] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [audio, setAudio] = useState(true);
  const [video, setVideo] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [panFile, setPanFile] = useState<File | null>(null);
  const [pan, setPan] = useState("");
  const [aadhaar, setAadhaar] = useState("");
  const [holder, setHolder] = useState("");
  const [method, setMethod] = useState<"upi" | "bank">("upi");
  const [upi, setUpi] = useState("");
  const [account, setAccount] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [payoutVerified, setPayoutVerified] = useState(false);
  const [approve, setApprove] = useState(true);
  const [attested, setAttested] = useState(false);
  const [photoSafetyAttested, setPhotoSafetyAttested] = useState(false);
  const [error, setError] = useState("");
  const normalizedPan = pan.trim().toUpperCase();
  const normalizedAadhaar = aadhaar.replace(/\s/g, "");
  const normalizedAccount = account.replace(/\s/g, "");
  const normalizedIfsc = ifsc.trim().toUpperCase();
  const validationErrors: string[] = [];
  if (!/^\+91\d{10}$/.test(phone.trim())) validationErrors.push("valid Indian phone number");
  if (name.trim().length < 2 || name.trim().length > 50) validationErrors.push("display name (2–50 characters)");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username.trim())) validationErrors.push("username (3–20 letters, numbers, or underscores)");
  if (!isAdultHostDateOfBirth(dateOfBirth)) validationErrors.push("valid date of birth (18 or older)");
  if (city.trim().length < 2 || city.trim().length > 80) validationErrors.push("city (2–80 characters)");
  if (bio.trim().length < 12 || bio.trim().length > 500) validationErrors.push("bio (12–500 characters)");
  if (languages.length < 1 || languages.length > 4) validationErrors.push("1–4 languages");
  if (interests.length < 1 || interests.length > 6) validationErrors.push("1–6 interests");
  if (!audio && !video) validationErrors.push("at least one call preference");
  if (!isValidHostUpload(photo, hostPhotoTypes, 5 * 1024 * 1024)) validationErrors.push("profile photo (JPG, PNG, or WEBP; max 5 MB)");
  if (!isValidHostUpload(aadhaarFile, hostDocumentTypes, 10 * 1024 * 1024)) validationErrors.push("Aadhaar document (image or PDF; max 10 MB)");
  if (!isValidHostUpload(panFile, hostDocumentTypes, 10 * 1024 * 1024)) validationErrors.push("PAN document (image or PDF; max 10 MB)");
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalizedPan)) validationErrors.push("valid PAN number");
  if (!/^\d{12}$/.test(normalizedAadhaar)) validationErrors.push("12-digit Aadhaar number");
  if (holder.trim().length < 2 || holder.trim().length > 120) validationErrors.push("payout account holder name (2–120 characters)");
  if (method === "upi") {
    if (!/^[A-Za-z0-9._-]{2,255}@[A-Za-z][A-Za-z0-9._-]{1,64}$/.test(upi.trim())) validationErrors.push("valid UPI ID");
  } else if (!/^\d{9,18}$/.test(normalizedAccount) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(normalizedIfsc)) {
    validationErrors.push("valid bank account number and IFSC");
  }
  if (!attested) validationErrors.push("identity, age, and consent confirmation");
  if (!photoSafetyAttested) validationErrors.push("profile photo safety confirmation");
  const ready = validationErrors.length === 0;
  const toggle = (
    values: string[],
    setValues: (values: string[]) => void,
    value: string,
    maximum: number,
  ) => {
    setValues(
      values.includes(value)
        ? values.filter((selected) => selected !== value)
        : values.length < maximum
          ? [...values, value]
          : values,
    );
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!ready || !photo || !aadhaarFile || !panFile) {
      setError("Complete the required Host details and verification checks.");
      return;
    }
    try {
      await onSave({
        payload: {
          phone: phone.trim(),
          name: name.trim(),
          username: username.trim(),
          date_of_birth: dateOfBirth,
          city: city.trim(),
          bio: bio.trim(),
          languages,
          interests,
          audio,
          video,
          pan_number: pan.trim().toUpperCase(),
          aadhaar_number: aadhaar.replace(/\s/g, ""),
          account_holder_name: holder.trim(),
          payout_method: method,
          upi_id: upi.trim(),
          account_number: account.replace(/\s/g, ""),
          ifsc_code: ifsc.trim().toUpperCase(),
          payout_verified: payoutVerified,
          approve,
          admin_identity_consent_attested: attested,
          admin_photo_safety_attested: photoSafetyAttested,
        },
        photo,
        aadhaarFile,
        panFile,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The Host could not be created. Please try again.",
      );
    }
  };
  const selectFile = (
    event: React.ChangeEvent<HTMLInputElement>,
    setFile: (file: File | null) => void,
  ) => {
    setFile(event.target.files?.[0] || null);
  };
  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onMouseDown={() => {
        if (!saving) onClose();
      }}
    >
      <section
        className="record-drawer instagram-host-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Create Instagram Host profile"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">INSTAGRAM LEAD · NEW HOST</p>
            <h2>Create a Host profile</h2>
          </div>
          <button
            className="drawer-close"
            onClick={onClose}
            aria-label="Close"
            disabled={saving}
          >
            ×
          </button>
        </header>
        <form className="detail-card assisted-host-onboarding" onSubmit={submit}>
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>
              This sets up the Host record only. She must still verify this
              phone number with the app&apos;s OTP flow before she can sign in.
              Full PAN/Aadhaar numbers are never saved; only the final four
              characters are retained for compliance.
            </p>
          </div>
          <p className="host-onboarding-help">
            Complete all profile fields, identity numbers and documents, payout
            details, and the required admin confirmations before saving. Payout
            verification and immediate approval are optional choices.
          </p>
          <section className="host-onboarding-section" aria-labelledby="lead-profile-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">01 · PROFILE</p>
              <h3 id="lead-profile-heading">Details for her app profile</h3>
            </div>
            <div className="host-onboarding-grid">
              <label className="auth-field">
                <span>Phone number *</span>
                <input type="tel" inputMode="tel" required maxLength={13} value={phone} onChange={(event) => setPhone(event.target.value.replace(/[^\d+]/g, ""))} placeholder="+919876543210" autoComplete="tel" />
              </label>
              <label className="auth-field">
                <span>Display name *</span>
                <input required value={name} onChange={(event) => setName(event.target.value)} maxLength={50} />
              </label>
              <label className="auth-field">
                <span>Username *</span>
                <input required pattern="[A-Za-z0-9_]{3,20}" value={username} onChange={(event) => setUsername(event.target.value.replace(/[^A-Za-z0-9_]/g, ""))} maxLength={20} placeholder="3–20 letters, numbers, or _" />
              </label>
              <label className="auth-field">
                <span>Date of birth (18 or older) *</span>
                <input required type="date" max={maximumHostDateOfBirth()} value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} />
              </label>
              <label className="auth-field">
                <span>City *</span>
                <input required value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} />
              </label>
              <label className="auth-field">
                <span>Profile photo · JPG, PNG, or WEBP (max 5 MB) *</span>
                <input required type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => selectFile(event, setPhoto)} />
                {photo && <small>{photo.name}</small>}
              </label>
            </div>
            <label className="auth-field">
              <span>Short bio *</span>
              <textarea required value={bio} onChange={(event) => setBio(event.target.value)} maxLength={500} rows={3} />
              <small>{bio.trim().length}/500 characters · at least 12 required</small>
            </label>
            <div>
              <p className="host-choice-label">Languages · select 1–4 *</p>
              <div className="host-choice-grid">
                {instagramHostLanguages.map((language) => (
                  <label key={language} className="host-choice">
                    <input type="checkbox" checked={languages.includes(language)} onChange={() => toggle(languages, setLanguages, language, 4)} />
                    {language}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="host-choice-label">Interests · select 1–6 *</p>
              <div className="host-choice-grid">
                {instagramHostInterests.map((interest) => (
                  <label key={interest} className="host-choice">
                    <input type="checkbox" checked={interests.includes(interest)} onChange={() => toggle(interests, setInterests, interest, 6)} />
                    {interest}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="host-choice-label">Call preferences · select at least one *</p>
              <div className="host-choice-grid">
                <label className="host-choice">
                  <input type="checkbox" checked={audio} onChange={(event) => setAudio(event.target.checked)} />
                  Audio calls
                </label>
                <label className="host-choice">
                  <input type="checkbox" checked={video} onChange={(event) => setVideo(event.target.checked)} />
                  Video calls
                </label>
              </div>
            </div>
          </section>
          <section className="host-onboarding-section" aria-labelledby="host-documents-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">02 · HOST VERIFICATION</p>
              <h3 id="host-documents-heading">Verify identity documents</h3>
            </div>
            <p className="host-onboarding-help">
              Upload the document images/PDFs required by the in-app Host application.
              Files are stored privately for authorized review.
            </p>
            <div className="host-onboarding-grid">
              <label className="auth-field">
                <span>PAN document · image or PDF (max 10 MB) *</span>
                <input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => selectFile(event, setPanFile)} />
                {panFile && <small>{panFile.name}</small>}
              </label>
              <label className="auth-field">
                <span>Aadhaar document · image or PDF (max 10 MB) *</span>
                <input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => selectFile(event, setAadhaarFile)} />
                {aadhaarFile && <small>{aadhaarFile.name}</small>}
              </label>
              <label className="auth-field">
                <span>PAN number · retained as last four only *</span>
                <input required pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" value={pan} onChange={(event) => setPan(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="ABCDE1234F" maxLength={10} autoCapitalize="characters" />
              </label>
              <label className="auth-field">
                <span>Aadhaar number · retained as last four only *</span>
                <input required pattern="[0-9]{12}" value={aadhaar} onChange={(event) => setAadhaar(event.target.value.replace(/\D/g, ""))} placeholder="12-digit Aadhaar" inputMode="numeric" maxLength={12} />
              </label>
            </div>
          </section>
          <section className="host-onboarding-section" aria-labelledby="instagram-payout-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">03 · PAYOUT DESTINATION</p>
              <h3 id="instagram-payout-heading">Where should earnings be sent?</h3>
            </div>
            <label className="auth-field">
              <span>Account holder name *</span>
              <input required value={holder} onChange={(event) => setHolder(event.target.value)} maxLength={120} />
            </label>
            <div className="payout-method-picker" role="group" aria-label="Payout method">
              <button type="button" className={method === "upi" ? "selected" : ""} onClick={() => setMethod("upi")}>
                <strong>UPI ID</strong><span>Instantly payable</span>
              </button>
              <button type="button" className={method === "bank" ? "selected" : ""} onClick={() => setMethod("bank")}>
                <strong>Bank account</strong><span>Account + IFSC</span>
              </button>
            </div>
            {method === "upi" ? (
              <label className="auth-field">
                <span>UPI ID *</span>
                <input required value={upi} onChange={(event) => setUpi(event.target.value)} placeholder="name@bank" />
              </label>
            ) : (
              <div className="host-onboarding-grid">
                <label className="auth-field">
                  <span>Bank account number *</span>
                  <input required value={account} onChange={(event) => setAccount(event.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={18} />
                </label>
                <label className="auth-field">
                  <span>IFSC code *</span>
                  <input required pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" value={ifsc} onChange={(event) => setIfsc(event.target.value.toUpperCase())} maxLength={11} />
                </label>
              </div>
            )}
          </section>
          <section className="host-onboarding-section host-onboarding-confirm" aria-labelledby="instagram-attestation-heading">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">04 · ADMIN ATTESTATION</p>
              <h3 id="instagram-attestation-heading">Review before saving</h3>
            </div>
            <label className="payout-confirm-check">
              <input required type="checkbox" checked={photoSafetyAttested} onChange={(event) => setPhotoSafetyAttested(event.target.checked)} />
              I reviewed this profile photo and confirmed it follows the Host photo-safety rules. This confirmation is required to save.
            </label>
            <label className="payout-confirm-check">
              <input required type="checkbox" checked={attested} onChange={(event) => setAttested(event.target.checked)} />
              I personally verified this phone number, checked the original identity documents and confirmed that she is at least 18 and consents to creating this account and Host profile.
            </label>
            <label className="payout-confirm-check">
              <input type="checkbox" checked={payoutVerified} onChange={(event) => setPayoutVerified(event.target.checked)} />
              I separately verified the payout destination with the Host.
            </label>
            <label className="payout-confirm-check">
              <input type="checkbox" checked={approve} onChange={(event) => setApprove(event.target.checked)} />
              Approve this Host application now. If unchecked, save it for review.
            </label>
          </section>
          {validationErrors.length > 0 && (
            <p className="host-onboarding-help" role="status" aria-live="polite">
              To save, complete or correct: {validationErrors.join("; ")}.
            </p>
          )}
          {error && <p className="login-message" role="alert">{error}</p>}
          <div className="host-onboarding-footer">
            <button type="button" className="outline-button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="primary-button" disabled={!ready || saving}>
              {saving ? "Creating Host…" : approve ? "Create & approve Host" : "Create for review"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
function QueuePage({ section, query }: { section: Section; query: string }) {
  return (
    <div className="panel empty-page">
      <div className="empty-symbol">▦</div>
      <p className="eyebrow">{section.toUpperCase()}</p>
      <h2>{section}</h2>
      <p>
        {query
          ? `Searching for “${query}”`
          : "This workspace is being connected."}
      </p>
    </div>
  );
}
export default App;
