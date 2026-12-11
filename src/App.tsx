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
import { adminRequest, clockDuration, formatDateTime, formatTalkDuration } from "./lib/api";
import { AppHealthPanel, AppUpdatesPanel, AuditLogPage, LiveCallsPanel, MemberActivity, TrendsPanel } from "./insights";
import { PaymentsTable } from "./payments-table";
import { DataTable, optionsFrom, type Column, type Filter } from "./data-table";
import "./styles.css";
import {
  Avatar,
  Icon,
  StatusPill,
  count,
  fromLocalInput,
  relativeTime,
  rupees,
  toLocalInput,
  useConfirm,
  useToast,
  type ConfirmOptions,
} from "./ui";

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

const navigation: { name: Section; icon: string; group: string; summary: string }[] = [
  { name: "Overview", icon: "overview", group: "Dashboard", summary: "Live numbers and the work that needs you today." },
  { name: "Performance", icon: "performance", group: "Dashboard", summary: "Reports on calls, Hosts, users, payments and safety." },
  { name: "Hosts", icon: "hosts", group: "People", summary: "Review applications, set up and manage Hosts." },
  { name: "Users", icon: "users", group: "People", summary: "Find members and manage account status." },
  { name: "Call history", icon: "calls", group: "People", summary: "Every call with duration, coins spent and Host earnings." },
  { name: "Payouts", icon: "payouts", group: "Money", summary: "Review and pay Host withdrawal requests." },
  { name: "Payments", icon: "payments", group: "Money", summary: "Coin purchases from Cashfree and wallet credits." },
  { name: "Coin packs", icon: "coins", group: "Money", summary: "Wallet packs and special offers shown in the app." },
  { name: "Reports", icon: "reports", group: "Trust & safety", summary: "Member reports that need a decision." },
  { name: "Support", icon: "support", group: "Trust & safety", summary: "Reply to member support requests." },
  { name: "Account deletions", icon: "deletions", group: "Trust & safety", summary: "Review and complete account-deletion requests." },
  { name: "Admin access", icon: "access", group: "Settings", summary: "Staff accounts, roles and page access." },
  { name: "Audit log", icon: "audit", group: "Settings", summary: "Every admin action, with before and after values." },
];
const navigationGroups = ["Dashboard", "People", "Money", "Trust & safety", "Settings"];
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

function App() {
  const toast = useToast();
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
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  // Desktop sidebar can shrink to an icon rail; the choice is remembered.
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage.getItem("aasai-admin-sidebar") === "collapsed",
  );
  useEffect(() => {
    window.localStorage.setItem("aasai-admin-sidebar", collapsed ? "collapsed" : "expanded");
  }, [collapsed]);
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const [badges, setBadges] = useState<Partial<Record<Section, number>>>({});
  // Desktop alerts for new pending work while the portal is open.
  const [alertsOn, setAlertsOn] = useState(
    () => typeof Notification !== "undefined" && Notification.permission === "granted" && localStorage.getItem("aasai-admin-alerts") === "on",
  );
  const lastCounts = useRef<Partial<Record<Section, number>> | null>(null);
  const toggleAlerts = async () => {
    if (typeof Notification === "undefined") {
      toast.error("This browser does not support desktop alerts.");
      return;
    }
    if (alertsOn) {
      localStorage.setItem("aasai-admin-alerts", "off");
      setAlertsOn(false);
      return;
    }
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted") {
      toast.error("Alerts are blocked. Allow notifications for this site in your browser settings.");
      return;
    }
    localStorage.setItem("aasai-admin-alerts", "on");
    setAlertsOn(true);
    toast.success("Alerts on. You'll get a desktop alert for new work while this page is open.");
  };
  const searchInput = useRef<HTMLInputElement | null>(null);
  const sectionTitle = useMemo(
    () => (section === "Overview" ? "Operations overview" : section),
    [section],
  );
  // Pending-work counts for the sidebar, refreshed every minute.
  useEffect(() => {
    if (access !== "allowed" || !session) return;
    let active = true;
    const loadBadges = () =>
      void adminRequest(session, "dashboard", { days: 30 })
        .then((data) => {
          if (!active) return;
          const metrics = (data.metrics || {}) as Record<string, number>;
          const next: Partial<Record<Section, number>> = {
            Hosts: Number(metrics.hosts_pending || 0),
            Payouts: Number(metrics.payouts_pending || 0),
            Reports: Number(metrics.safety_pending || 0),
            Support: Number(metrics.support_open || 0),
          };
          setBadges(next);
          const previous = lastCounts.current;
          lastCounts.current = next;
          if (!previous || localStorage.getItem("aasai-admin-alerts") !== "on") return;
          if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
          const labels: Partial<Record<Section, [string, string]>> = {
            Hosts: ["new Host application", "new Host applications"],
            Payouts: ["new payout request", "new payout requests"],
            Reports: ["new safety report", "new safety reports"],
            Support: ["new support ticket", "new support tickets"],
          };
          const news = (Object.keys(next) as Section[])
            .map((key) => ({ key, added: Number(next[key] || 0) - Number(previous[key] || 0) }))
            .filter((item) => item.added > 0);
          if (!news.length) return;
          const body = news
            .map(({ key, added }) => `${added} ${labels[key]?.[added === 1 ? 0 : 1] || key}`)
            .join(" · ");
          const alert = new Notification("Aasai Talk Admin", { body, tag: "aasai-admin-work" });
          alert.onclick = () => {
            window.focus();
            go(news[0].key);
            alert.close();
          };
        })
        .catch(() => undefined);
    loadBadges();
    const interval = window.setInterval(loadBadges, 60000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [access, session]);
  // Show how much work is waiting in the browser tab, e.g. "(3) Aasai Talk Admin".
  useEffect(() => {
    const waiting = Object.values(badges).reduce((total, value) => total + Number(value || 0), 0);
    document.title = waiting ? `(${waiting}) Aasai Talk Admin` : "Aasai Talk Admin";
  }, [badges]);
  // "/" focuses search; Escape closes the mobile menu.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchInput.current?.focus();
      } else if (event.key === "[" && !typing && !event.ctrlKey && !event.metaKey) {
        setCollapsed((value) => !value);
      } else if (event.key === "Escape") {
        setNavigationOpen(false);
        setAccountMenuOpen(false);
        if (target === searchInput.current) setSearchResults([]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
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
        message="This account has not been approved by a Super Admin yet. Sign out and use an approved admin account, or ask your Super Admin for access."
        onSignOut={() => void supabase.auth.signOut()}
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
  const visibleNavigation = navigation.filter((item) =>
    adminInfo?.pages.includes(item.name),
  );
  const current = navigation.find((item) => item.name === section);
  const roleLabel =
    adminInfo?.role === "super_admin"
      ? "Super Admin"
      : adminInfo?.role === "finance_admin"
        ? "Finance Admin"
        : adminInfo?.role === "moderator"
          ? "Moderator"
          : "Support";
  const go = (next: Section) => {
    setSection(next);
    setNavigationOpen(false);
  };
  // Labels for the icon-only menu. Drawn outside the sidebar so the sidebar
  // can still scroll on short screens.
  const showTip = (target: EventTarget) => {
    if (!collapsed || !(target instanceof Element)) return;
    const item = target.closest<HTMLElement>("[data-tip]");
    if (!item) return setTip(null);
    const box = item.getBoundingClientRect();
    setTip({ text: item.dataset.tip || "", top: box.top + box.height / 2, left: box.right + 12 });
  };
  return (
    <main
      className={`admin-shell ${navigationOpen ? "navigation-open" : ""} ${collapsed ? "sidebar-collapsed" : ""}`}
    >
      <button
        className="mobile-nav-backdrop"
        aria-label="Close navigation"
        onClick={() => setNavigationOpen(false)}
      />
      <aside
        className="sidebar"
        onMouseOver={(event) => showTip(event.target)}
        onFocus={(event) => showTip(event.target)}
        onMouseLeave={() => setTip(null)}
        onBlur={() => setTip(null)}
        onScroll={() => setTip(null)}
      >
        <div className="brand">
          <img src="/aasai-talk-favicon.jpg" alt="" className="brand-logo" />
          <div>
            <strong>Aasai Talk</strong>
            <span>Admin portal</span>
          </div>
          <button
            className="brand-collapse"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            aria-pressed={collapsed}
            data-tip={collapsed ? "Expand menu" : "Collapse menu"}
            title={collapsed ? undefined : "Collapse menu  ["}
          >
            <Icon name="sidebar" size={16} />
          </button>
          <button
            className="sidebar-close"
            aria-label="Close navigation"
            onClick={() => setNavigationOpen(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label="Admin sections">
          {navigationGroups.map((group) => {
            const items = visibleNavigation.filter((item) => item.group === group);
            if (!items.length) return null;
            return (
              <div className="nav-group" key={group}>
                <p className="nav-group__label">{group}</p>
                {items.map((item) => (
                  <button
                    key={item.name}
                    className={`nav-item ${section === item.name ? "selected" : ""}`}
                    aria-current={section === item.name ? "page" : undefined}
                    onClick={() => go(item.name)}
                    data-tip={item.name}
                  >
                    <Icon name={item.icon} />
                    <span>{item.name}</span>
                    {Boolean(badges[item.name]) && (
                      <span className="nav-count" aria-label={`${badges[item.name]} pending`}>
                        {badges[item.name]}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <button
            className="sidebar-toggle"
            data-tip={alertsOn ? "Alerts on" : "Turn on alerts"}
            onClick={() => void toggleAlerts()}
            aria-pressed={alertsOn}
            title="Desktop alerts for new Host applications, payouts, reports and support tickets"
          >
            <Icon name="bell" size={17} />
            <span>{alertsOn ? "Alerts on" : "Turn on alerts"}</span>
          </button>
          <div className="sidebar-footer">
            <Icon name="shield" size={15} />
            <span>Every action is audit logged</span>
          </div>
        </div>
      </aside>
      {collapsed && tip && (
        <div className="sidebar-tip" role="tooltip" style={{ top: tip.top, left: tip.left }}>
          {tip.text}
        </div>
      )}
      <section className="content">
        <header className="topbar">
          <button
            className="icon-button mobile-menu-button"
            aria-label="Open navigation"
            aria-expanded={navigationOpen}
            onClick={() => setNavigationOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <div className="global-search">
            <label className="search">
              <Icon name="search" size={16} />
              <input
                ref={searchInput}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search members, Hosts, payouts…"
                aria-label="Search portal records"
              />
              {search ? (
                <button
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setSearchResults([]);
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              ) : (
                <kbd title="Press / to search">/</kbd>
              )}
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
                    <span className="search-results__kind">{String(result.kind)}</span>
                    <strong>{String(result.title)}</strong>
                    <small>{String(result.subtitle)}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="account-menu">
            <button
              className="admin-identity"
              aria-haspopup="menu"
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((open) => !open)}
            >
              <span className="admin-avatar">
                {(adminInfo?.email || "A").slice(0, 1).toUpperCase()}
              </span>
              <span className="admin-identity__text">
                <strong>{roleLabel}</strong>
                <small>{adminInfo?.email}</small>
              </span>
            </button>
            {accountMenuOpen && (
              <>
                <button
                  className="menu-backdrop"
                  aria-label="Close menu"
                  onClick={() => setAccountMenuOpen(false)}
                />
                <div className="menu" role="menu">
                  <div className="menu__header">
                    <strong>{adminInfo?.email}</strong>
                    <small>{roleLabel}</small>
                  </div>
                  <button
                    role="menuitem"
                    className="menu__item menu__item--danger"
                    onClick={() => void logout()}
                    disabled={signingOut}
                  >
                    <Icon name="logout" size={16} />
                    {signingOut ? "Logging out…" : "Log out"}
                  </button>
                </div>
              </>
            )}
          </div>
        </header>
        <div className="page-header">
          <div>
            <h1>{sectionTitle}</h1>
            {current && <p>{current.summary}</p>}
          </div>
        </div>
        {section === "Overview" ? (
          <Overview key={section} session={session} onNavigate={go} canEditAppRelease={adminInfo?.role === "super_admin"} />
        ) : section === "Performance" ? (
          <PerformanceReports key={section} session={session} />
        ) : section === "Admin access" && adminInfo?.role === "super_admin" ? (
          <AdminAccess key={section} session={session} />
        ) : section === "Coin packs" ? (
          <SpecialOffers key={section} session={session} />
        ) : section === "Audit log" && adminInfo?.role === "super_admin" ? (
          <AuditLogPage key={section} session={session} />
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
  const [failed, setFailed] = useState(false);
  const [action, setAction] = useState<"sign-in" | null>(null);
  const busy = action !== null;
  const emailIsValid = /^\S+@\S+\.\S+$/.test(email);
  const emailError = emailTouched && !emailIsValid;
  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Chrome fills saved details without telling the page, so read the
    // fields themselves rather than relying on typed state.
    const form = new FormData(event.currentTarget);
    const typedEmail = String(form.get("email") || "").trim();
    const typedPassword = String(form.get("password") || "");
    setEmail(typedEmail);
    setPassword(typedPassword);
    setEmailTouched(true);
    if (!/^\S+@\S+\.\S+$/.test(typedEmail)) return;
    if (typedPassword.length < 8) {
      setFailed(true);
      setMessage("Enter your password (at least 8 characters).");
      return;
    }
    setAction("sign-in");
    setMessage("");
    setFailed(false);
    const result = await supabase.auth.signInWithPassword({ email: typedEmail, password: typedPassword });
    setAction(null);
    setFailed(Boolean(result.error));
    setMessage(result.error ? result.error.message : "Signed in successfully.");
  };
  return (
    <div className="signin">
      <div className="signin__aurora" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="signin__grid" aria-hidden="true" />
      <div className="signin__layout">
        <section className="signin__intro">
          <div className="signin__brand">
            <span className="signin__logo">
              <img src="/aasai-talk-favicon.jpg" alt="" />
            </span>
            <div>
              <strong>Aasai Talk</strong>
              <span>Admin portal</span>
            </div>
          </div>
          <h1>
            Run <span className="signin__gradient">Aasai Talk</span>
            <br />
            with confidence.
          </h1>
          <p className="signin__lead">
            Hosts, members, money and safety, in one secure place for the Aasai Talk team.
          </p>
          <ul className="signin__features">
            <li>
              <span className="signin__badge signin__badge--rose"><Icon name="users" size={18} /></span>
              <div><strong>People</strong><small>Hosts, members and accounts</small></div>
            </li>
            <li>
              <span className="signin__badge signin__badge--gold"><Icon name="wallet" size={18} /></span>
              <div><strong>Money</strong><small>Payments, coin packs and payouts</small></div>
            </li>
            <li>
              <span className="signin__badge signin__badge--violet"><Icon name="shield" size={18} /></span>
              <div><strong>Safety</strong><small>Reports, support and deletions</small></div>
            </li>
            <li>
              <span className="signin__badge signin__badge--mint"><Icon name="audit" size={18} /></span>
              <div><strong>Audit log</strong><small>Every change is recorded</small></div>
            </li>
          </ul>
        </section>
        <main className="signin__panel">
          <section className="signin__card" aria-labelledby="signin-title">
            <div className="signin__card-brand">
              <span className="signin__logo signin__logo--small">
                <img src="/aasai-talk-favicon.jpg" alt="" />
              </span>
              <span>Aasai Talk Admin</span>
            </div>
            <span className="signin__chip">
              <span className="signin__chip-dot" /> Secure admin sign in
            </span>
            <h2 id="signin-title">Welcome back</h2>
            <p className="signin__hint">Sign in with the admin account your Super Admin created for you.</p>
            <form autoComplete="on" onSubmit={(event) => void signIn(event)} noValidate>
              <label className="signin__field">
                <span>Email</span>
                <span className={`signin__input ${emailError ? "is-invalid" : ""}`}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v12H4z" /><path d="m4 7 8 6 8-6" /></svg>
                  <input
                    name="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value.trimStart())}
                    onBlur={() => setEmailTouched(true)}
                    placeholder="name@example.com"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    aria-invalid={emailError}
                    disabled={busy}
                  />
                </span>
                {emailError && <small className="signin__error">Enter a valid email address.</small>}
              </label>
              <label className="signin__field">
                <span>Password</span>
                <span className="signin__input">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                  <input
                    name="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Your password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="signin__eye"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    disabled={busy}
                  >
                    {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                  </button>
                </span>
              </label>
              <button className="signin__submit" type="submit" disabled={busy}>
                {action === "sign-in" ? (
                  <>
                    <span className="button-loader" aria-hidden="true" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign in
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></svg>
                  </>
                )}
              </button>
            </form>
            {message && (
              <p className={`signin__message ${failed ? "is-error" : "is-ok"}`} role="status" aria-live="polite">
                {message}
              </p>
            )}
            <p className="signin__foot">
              <Icon name="shield" size={13} /> Your role decides which pages you can open. Every action is audit logged.
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}
function AccessCard({
  title,
  message,
  onSignOut,
}: {
  title: string;
  message: string;
  onSignOut?: () => void;
}) {
  return (
    <div className="access-page">
      <section className="access-card">
        <img src="/aasai-talk-favicon.jpg" alt="" className="brand-logo brand-logo--large" />
        <p className="eyebrow">AASAI TALK · SECURE ADMIN</p>
        <h1>{title}</h1>
        <p>{message}</p>
        {title === "Checking secure access" && (
          <PortalLoader label="Verifying access" compact />
        )}
        {onSignOut && (
          <button className="btn btn--ghost access-button" onClick={onSignOut}>
            <Icon name="logout" size={16} /> Sign out
          </button>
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
  canEditAppRelease = false,
}: {
  canEditAppRelease?: boolean;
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
  const rangeLabel =
    range === "all"
      ? "All-time"
      : range === "custom"
        ? "Selected dates"
        : `Last ${range} days`;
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
        <strong className="presence-total">{total.toLocaleString("en-IN")}</strong>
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
                <span className="presence-avatar">
                  <Avatar name={name} src={member.avatar_url} size={34} />
                  <span className="presence-dot" aria-label="Online" />
                </span>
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
  const queueItems = [
    {
      title: "Host applications",
      value: live.hosts_pending,
      text: "awaiting review",
      action: "Review Hosts",
      target: "Hosts" as Section,
      icon: "hosts",
    },
    {
      title: "Withdrawal requests",
      value: live.payouts_pending,
      text: "awaiting finance review",
      action: "Review payouts",
      target: "Payouts" as Section,
      icon: "payouts",
    },
    {
      title: "Member reports",
      value: live.safety_pending,
      text: "need a decision",
      action: "Open reports",
      target: "Reports" as Section,
      icon: "reports",
    },
  ];
  return (
    <div className="page-grid overview">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Date range">
          {(["7", "30", "90", "all"] as const).map((value) => (
            <button
              key={value}
              className={range === value ? "active" : ""}
              onClick={() => setRange(value)}
            >
              {value === "all" ? "All time" : `${value} days`}
            </button>
          ))}
          <button
            className={range === "custom" ? "active" : ""}
            onClick={() => setRange("custom")}
          >
            Custom
          </button>
        </div>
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
        <span className="toolbar__note">Showing {rangeLabel.toLowerCase()}</span>
      </div>
      {error && (
        <p className="inline-alert" role="alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
      <section className="queue-cards" aria-label="Needs your attention">
        {queueItems.map((item) => (
          <button
            key={item.title}
            className={`queue-card ${Number(item.value || 0) > 0 ? "has-work" : ""}`}
            onClick={() => onNavigate(item.target)}
          >
            <span className="queue-card__icon">
              <Icon name={item.icon} size={20} />
            </span>
            <span className="queue-card__text">
              <strong>{count(item.value)}</strong>
              <span>
                {item.title} {item.text}
              </span>
            </span>
            <span className="queue-card__action">
              {item.action} <Icon name="chevron" size={14} />
            </span>
          </button>
        ))}
      </section>
      <section className="metrics">
        <Metric label="Revenue" value={rupees(live.revenue_paise)} note={`${rangeLabel} · captured payments`} tone="coral" icon="trend" />
        <Metric label="Coins sold" value={count(live.coins_sold)} note="From captured payments" tone="gold" icon="coins" />
        <Metric label="Talk time" value={formatTalkDuration(live.call_seconds)} note="Connected call duration" tone="violet" icon="clock" />
        <Metric label="Host earnings" value={rupees(live.host_earnings_paise)} note="Recorded earnings" tone="mint" icon="wallet" />
        <Metric
          label="Paid to Hosts"
          value={rupees(live.withdrawals_completed_paise)}
          note={`${count(live.withdrawals_completed)} completed withdrawal${Number(live.withdrawals_completed || 0) === 1 ? "" : "s"}`}
          tone="violet"
          icon="payouts"
        />
        <Metric label="New users" value={count(live.new_users)} note={`${rangeLabel} · sign-ups`} tone="coral" icon="users" />
        <Metric label="Active Hosts" value={count(live.active_hosts)} note="Approved Host profiles" tone="violet" icon="hosts" />
        <Metric label="Pending approvals" value={count(pending)} note="Hosts and withdrawals" tone="gold" icon="clock" />
      </section>
      <LiveCallsPanel session={session} />
      <AppHealthPanel session={session} />
      <AppUpdatesPanel session={session} canEdit={canEditAppRelease} />
      <section className="panel live-presence-panel">
        <div className="presence-heading">
          <div>
            <h2>
              <span className="live-dot" aria-hidden="true" /> Online right now
            </h2>
            <p>Members with an active app session in the last minute.</p>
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
              className="btn btn--ghost btn--sm"
              onClick={() => void refreshPresence()}
              disabled={presenceRefreshing}
            >
              <Icon name="refresh" size={15} />
              {presenceRefreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
        {presenceError && (
          <p className="inline-alert" role="alert">
            <Icon name="alert" size={16} />
            {presence
              ? `Could not refresh. Showing the last update. ${presenceError}`
              : presenceError}
          </p>
        )}
        {presence ? (
          <div className="presence-grid">
            {onlineList("Hosts online", "HOSTS", presence.hosts, presence.counts.hosts, "Hosts")}
            {onlineList("Male users online", "MALE USERS", presence.male_users, presence.counts.male_users, "Users")}
          </div>
        ) : (
          !presenceError && <p className="presence-loading">Loading online members…</p>
        )}
      </section>
      <TrendsPanel session={session} />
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
  const [createOpen, setCreateOpen] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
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
  const toast = useToast();
  const confirm = useConfirm();
  /** Saves role, page access and active state together, so one never resets another. */
  const assign = async (
    userId: string,
    role: "finance_admin" | "moderator" | "support",
    pageAccess: Section[],
    active: boolean,
    success = "Staff access updated.",
  ) => {
    setSaving(userId);
    try {
      const data = await call("assign_admin_role", {
        user_id: userId,
        role,
        active,
        page_access: pageAccess,
      });
      setAccounts(data.accounts || []);
      toast.success(success);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to update the role.",
      );
    } finally {
      setSaving(null);
    }
  };
  const setActive = async (account: AdminAccount, active: boolean) => {
    if (!account.role || account.role === "super_admin") return;
    if (!active) {
      const answer = await confirm({
        title: `Turn off access for ${account.email}?`,
        message: "They are signed out of the admin portal and cannot sign in until you turn access back on.",
        confirmLabel: "Turn off access",
        tone: "danger",
      });
      if (!answer.confirmed) return;
    }
    await assign(
      account.id,
      account.role,
      account.page_access?.length ? account.page_access : rolePages[account.role],
      active,
      active ? "Access turned on." : "Access turned off.",
    );
  };
  const resetPassword = async (userId: string, password: string) => {
    setSaving(userId);
    try {
      await call("reset_staff_password", { user_id: userId, password });
      toast.success("Password reset. Share it privately with that staff member.");
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to reset the staff password.",
      );
      return false;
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
      setCreateOpen(false);
      toast.success("Staff admin created. Share the temporary password privately.");
    } catch (error) {
      toast.error(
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
  const roleNames: Record<string, string> = {
    super_admin: "Super Admin",
    finance_admin: "Finance Admin",
    moderator: "Moderator",
    support: "Support",
  };
  const statusOf = (account: AdminAccount) =>
    account.role === "super_admin"
      ? { key: "super", label: "Super Admin", tone: "info" }
      : !account.role
        ? { key: "awaiting", label: "Awaiting approval", tone: "warning" }
        : account.active
          ? { key: "active", label: "Active", tone: "success" }
          : { key: "off", label: "Access off", tone: "muted" };
  const pagesOf = (account: AdminAccount) =>
    account.role === "super_admin"
      ? "Every page"
      : account.page_access?.length
        ? account.page_access.join(", ")
        : account.role
          ? rolePages[account.role].join(", ")
          : "None yet";
  const asAccount = (item: Record<string, unknown>) => item as unknown as AdminAccount;
  const managed = accounts.find((account) => account.id === managing) || null;
  const closeCreate = () => {
    if (creating) return;
    setCreateOpen(false);
  };
  const columns: Column[] = [
    {
      key: "account", label: "Account", primary: true,
      render: (item) => {
        const account = asAccount(item);
        return (
          <span className="data-table__person">
            <Avatar name={account.email || "?"} size={34} />
            <span>
              <strong>{account.email || "No email"}</strong>
              {!account.email_confirmed_at && <small className="text-warning">Email not confirmed</small>}
            </span>
          </span>
        );
      },
      sortValue: (item) => String(item.email || "").toLowerCase(),
      exportValue: (item) => String(item.email || ""),
    },
    {
      key: "role", label: "Role",
      render: (item) => {
        const role = asAccount(item).role;
        return role ? <span className={`pill pill--soft ${role === "super_admin" ? "pill--info" : ""}`}>{roleNames[role]}</span> : <span className="text-muted">No role yet</span>;
      },
      sortValue: (item) => roleNames[String(item.role)] || "",
      exportValue: (item) => roleNames[String(item.role)] || "",
    },
    {
      key: "pages", label: "Pages", hideBelow: "md",
      render: (item) => {
        const account = asAccount(item);
        const text = pagesOf(account);
        return <span className="access-pages" title={text}>{text}</span>;
      },
      exportValue: (item) => pagesOf(asAccount(item)),
    },
    {
      key: "status", label: "Status",
      render: (item) => {
        const status = statusOf(asAccount(item));
        return <StatusPill status={status.label} tone={status.tone} />;
      },
      sortValue: (item) => statusOf(asAccount(item)).label,
      exportValue: (item) => statusOf(asAccount(item)).label,
    },
    {
      key: "created", label: "Created", nowrap: true, hideBelow: "lg", sortFirst: "desc",
      render: (item) => formatDateTime(String(item.created_at || "")),
      sortValue: (item) => String(item.created_at || ""),
      exportValue: (item) => formatDateTime(String(item.created_at || "")),
    },
  ];
  const filters: Filter[] = [
    {
      key: "role", label: "All roles",
      options: [...Object.entries(roleNames).map(([value, label]) => ({ value, label })), { value: "none", label: "No role yet" }],
      match: (item, value) => (value === "none" ? !item.role : item.role === value),
    },
    {
      key: "status", label: "All statuses",
      options: [
        { value: "active", label: "Active" },
        { value: "awaiting", label: "Awaiting approval" },
        { value: "off", label: "Access off" },
        { value: "super", label: "Super Admin" },
      ],
      match: (item, value) => statusOf(asAccount(item)).key === value,
    },
  ];
  return (
    <div className="admin-access-stack">
      <SuperAdminSecurity session={session} />
      <section className="panel live-workspace">
        <div className="workspace-heading">
          <p className="workspace-heading__text">
            Staff who can sign in to this portal. Only the Super Admin can create staff accounts, choose their role and pick the pages they may open.
          </p>
          <div className="workspace-heading-actions">
            <button className="btn btn--ghost btn--sm" onClick={() => void load()} disabled={loading || creating} aria-label="Refresh">
              <Icon name="refresh" size={15} />
              <span className="hide-sm">Refresh</span>
            </button>
            <button className="btn btn--primary btn--sm" onClick={() => setCreateOpen(true)} disabled={creating}>
              <Icon name="plus" size={15} /> New staff admin
            </button>
          </div>
        </div>
        {message && (
          <p className="inline-alert" role="alert">
            <Icon name="alert" size={16} /> {message}
          </p>
        )}
        {loading && !accounts.length ? (
          <PortalLoader label="Loading staff access" compact />
        ) : (
          <DataTable
            rows={accounts as unknown as Record<string, unknown>[]}
            rowKey={(item) => String(item.id)}
            columns={columns}
            filters={filters}
            searchText={(item) => [item.email, roleNames[String(item.role)], pagesOf(asAccount(item))].join(" ")}
            searchPlaceholder="Search email, role or page"
            defaultSort={{ key: "created", dir: "desc" }}
            noun={["account", "accounts"]}
            exportName="admin-access"
            onOpen={(item) => {
              if (item.role !== "super_admin") setManaging(String(item.id));
            }}
            actions={(item) => {
              const account = asAccount(item);
              if (account.role === "super_admin") return <span className="action-complete">Full access</span>;
              return (
                <div className="record-actions">
                  <button className="host-action host-action--primary" onClick={() => setManaging(account.id)} disabled={saving === account.id}>
                    {account.role ? "Manage" : "Review"}
                  </button>
                  {account.role && (
                    <button
                      className={`host-action ${account.active ? "host-action--inactive" : "host-action--activate"}`}
                      onClick={() => void setActive(account, !account.active)}
                      disabled={saving === account.id}
                    >
                      {account.active ? "Turn off access" : "Turn on access"}
                    </button>
                  )}
                </div>
              );
            }}
            summary={(rows) => {
              const list = rows.map(asAccount);
              const awaiting = list.filter((account) => statusOf(account).key === "awaiting").length;
              return [
                { label: "Staff accounts", value: count(list.length), note: "including the Super Admin" },
                { label: "Active", value: count(list.filter((account) => statusOf(account).key === "active").length), tone: "success" },
                { label: "Awaiting approval", value: count(awaiting), tone: awaiting ? "warning" : undefined },
                { label: "Access off", value: count(list.filter((account) => statusOf(account).key === "off").length), note: "Cannot sign in" },
              ];
            }}
          />
        )}
      </section>
      {createOpen && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={closeCreate}>
          <section className="record-drawer" role="dialog" aria-modal="true" aria-label="New staff admin" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <p className="eyebrow">SUPER ADMIN ONLY</p>
                <h2>New staff admin</h2>
              </div>
              <button className="drawer-close" onClick={closeCreate} aria-label="Close" disabled={creating}>×</button>
            </header>
            <form className="detail-card pack-form" onSubmit={(event) => void create(event)}>
              <label className="auth-field pack-form__wide">
                <span>Staff email</span>
                <input value={newEmail} onChange={(event) => setNewEmail(event.target.value)} type="email" placeholder="staff@example.com" required disabled={creating} />
              </label>
              <label className="auth-field">
                <span>Temporary password</span>
                <input value={newPassword} onChange={(event) => setNewPassword(event.target.value)} type="password" minLength={8} placeholder="At least 8 characters" required disabled={creating} autoComplete="new-password" />
              </label>
              <label className="auth-field">
                <span>Role</span>
                <select value={newRole} onChange={(event) => changeRole(event.target.value as "finance_admin" | "moderator" | "support")} disabled={creating}>
                  <option value="support">Support</option>
                  <option value="moderator">Moderator</option>
                  <option value="finance_admin">Finance Admin</option>
                </select>
              </label>
              <fieldset className="page-access-picker pack-form__wide">
                <legend>Pages this person can open</legend>
                {rolePages[newRole].map((page) => (
                  <label key={page}>
                    <input type="checkbox" checked={newPages.includes(page)} onChange={() => toggleNewPage(page)} disabled={creating} />
                    {page}
                  </label>
                ))}
              </fieldset>
              <p className="regular-pack-rate pack-form__wide">
                Share the temporary password with them privately. They can change it after signing in.
              </p>
              <div className="record-actions pack-form__wide">
                <button type="button" onClick={closeCreate} disabled={creating}>Cancel</button>
                <button className="host-action host-action--primary" type="submit" disabled={creating || newPassword.length < 8 || !newPages.length}>
                  {creating ? "Creating…" : "Create admin"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {managed && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => { if (saving !== managed.id) setManaging(null); }}>
          <section className="record-drawer" role="dialog" aria-modal="true" aria-label="Manage staff access" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <p className="eyebrow">{managed.role ? "MANAGE STAFF ACCESS" : "REVIEW ACCESS REQUEST"}</p>
                <h2>{managed.email}</h2>
                <StatusPill status={statusOf(managed).label} tone={statusOf(managed).tone} />
              </div>
              <button className="drawer-close" onClick={() => setManaging(null)} aria-label="Close" disabled={saving === managed.id}>×</button>
            </header>
            <AdminAccountEditor
              key={managed.id}
              account={managed}
              saving={saving === managed.id}
              onAssign={(role, pages) =>
                void assign(managed.id, role, pages, true, managed.active ? "Role and page access updated." : "Access approved.")
              }
              onSetActive={(active) => void setActive(managed, active)}
              onResetPassword={(password) => resetPassword(managed.id, password)}
            />
          </section>
        </div>
      )}
    </div>
  );
}
function AdminAccountEditor({

  account,
  saving,
  onAssign,
  onSetActive,
  onResetPassword,
}: {
  account: AdminAccount;
  saving: boolean;
  onAssign: (role: "finance_admin" | "moderator" | "support", pages: Section[]) => void;
  onSetActive: (active: boolean) => void;
  onResetPassword: (password: string) => Promise<boolean>;
}) {
  type StaffRole = "finance_admin" | "moderator" | "support";
  const isSuperAdmin = account.role === "super_admin";
  const startingRole: StaffRole =
    account.role && account.role !== "super_admin" ? account.role : "support";
  const [role, setRole] = useState<StaffRole>(startingRole);
  const [pages, setPages] = useState<Section[]>(
    account.page_access?.length ? account.page_access : rolePages[startingRole],
  );
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (account.role && account.role !== "super_admin") setRole(account.role);
    setPages(
      account.page_access?.length
        ? account.page_access
        : account.role && account.role !== "super_admin"
          ? rolePages[account.role]
          : rolePages.support,
    );
  }, [account.role, account.page_access]);
  const changeRole = (next: StaffRole) => {
    setRole(next);
    setPages(rolePages[next]);
  };
  const togglePage = (page: Section) =>
    setPages((current) =>
      current.includes(page)
        ? current.filter((value) => value !== page)
        : [...current, page],
    );
  if (isSuperAdmin) return null;
  return (
        <div className="detail-card admin-account-editor">
          {!account.email_confirmed_at && (
            <p className="inline-alert">This person has not confirmed their email yet. You can approve access after they confirm it.</p>
          )}
          <div className="role-action">
            <label className="field">
              <span>Role</span>
              <select
                value={role}
                onChange={(event) => changeRole(event.target.value as StaffRole)}
                disabled={saving}
              >
                <option value="finance_admin">Finance Admin</option>
                <option value="moderator">Moderator</option>
                <option value="support">Support</option>
              </select>
            </label>
            <fieldset className="page-access-picker">
              <legend>Pages this person can open</legend>
              {rolePages[role].map((page) => (
                <label key={page}>
                  <input
                    type="checkbox"
                    checked={pages.includes(page)}
                    onChange={() => togglePage(page)}
                    disabled={saving}
                  />
                  {page}
                </label>
              ))}
            </fieldset>
            <div className="role-action__buttons">
              <button
                className="btn btn--primary btn--sm"
                onClick={() => onAssign(role, pages.filter((page) => rolePages[role].includes(page)))}
                disabled={saving || !account.email_confirmed_at || !pages.length}
              >
                {saving ? "Saving…" : account.active ? "Save role and pages" : "Approve access"}
              </button>
              {account.role && (
                <button
                  className={`btn btn--sm ${account.active ? "btn--danger" : "btn--ghost"}`}
                  onClick={() => onSetActive(!account.active)}
                  disabled={saving}
                >
                  {account.active ? "Turn off access" : "Turn access back on"}
                </button>
              )}
            </div>
          </div>
          <div className="password-reset">
            <label className="field">
              <span>Reset password</span>
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                minLength={8}
                placeholder="New password, at least 8 characters"
                disabled={saving}
                autoComplete="new-password"
              />
            </label>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() =>
                void onResetPassword(password).then((done) => {
                  if (done) setPassword("");
                })
              }
              disabled={saving || password.length < 8}
            >
              Reset password
            </button>
          </div>
        </div>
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
  const [offerOpen, setOfferOpen] = useState(false);
  const [standardEditorOpen, setStandardEditorOpen] = useState(false);
  const [editingStandard, setEditingStandard] =
    useState<Record<string, unknown> | null>(null);
  const [standardCoins, setStandardCoins] = useState("");
  const [standardPrice, setStandardPrice] = useState("");
  const standardEditorRef = useRef<HTMLFormElement>(null);
  const toast = useToast();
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
    setFrom(toLocalInput(item.available_from));
    setUntil(toLocalInput(item.available_until));
    setActive(Boolean(item.active));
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
        // datetime-local has no time zone; send the admin's local time as UTC.
        available_from: fromLocalInput(from),
        available_until: fromLocalInput(until),
        active,
      });
      await load();
      reset();
      setOfferOpen(false);
      toast.success(editing ? "Special offer updated." : "Special offer created.");
    } catch (cause) {
      toast.error(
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
      toast.error("Enter a whole coin amount and a valid price.");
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
      toast.success(wasEditing ? "Normal pack updated." : "Normal pack created.");
    } catch (cause) {
      toast.error(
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
      toast.success(item.active ? "Pack paused. Members no longer see it." : "Pack is live in the wallet.");
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Unable to update offer.",
      );
    } finally {
      setSaving(false);
    }
  };
  const special = packs.filter((item) => item.is_special);
  const packState = (item: Record<string, unknown>) => {
    if (!item.active) return "paused";
    const now = Date.now();
    if (item.available_from && Date.parse(String(item.available_from)) > now) return "scheduled";
    if (item.available_until && Date.parse(String(item.available_until)) < now) return "ended";
    return "live";
  };
  const stateLabel: Record<string, string> = { live: "Live", paused: "Paused", scheduled: "Scheduled", ended: "Ended" };
  const totalCoins = (item: Record<string, unknown>) => Number(item.coins || 0) + Number(item.bonus_coins || 0);
  const availability = (item: Record<string, unknown>) =>
    !item.is_special
      ? "Always"
      : item.available_from || item.available_until
        ? `${item.available_from ? formatDateTime(String(item.available_from)) : "Now"} to ${item.available_until ? formatDateTime(String(item.available_until)) : "no end date"}`
        : "Always";
  const openNewOffer = () => {
    reset();
    resetStandard();
    setOfferOpen(true);
  };
  const columns: Column[] = [
    {
      key: "pack", label: "Pack", primary: true,
      render: (item) => (
        <span className="pack-cell">
          <span className={`pack-cell__icon ${item.is_special ? "is-special" : ""}`}>
            <Icon name="coins" size={15} />
          </span>
          <span>
            <strong>
              {count(item.coins)}
              {Number(item.bonus_coins || 0) > 0 && <span className="pack-bonus"> + {count(item.bonus_coins)} bonus</span>} coins
            </strong>
            <small>{item.is_special ? String(item.special_label || "Special offer") : "Normal pack"}</small>
          </span>
        </span>
      ),
      sortValue: totalCoins,
      exportValue: (item) => `${Number(item.coins || 0)} + ${Number(item.bonus_coins || 0)} coins`,
    },
    {
      key: "type", label: "Type",
      render: (item) => (item.is_special ? <span className="pill pill--info pill--soft">Special offer</span> : "Normal"),
      sortValue: (item) => (item.is_special ? "Special" : "Normal"),
      exportValue: (item) => (item.is_special ? "Special offer" : "Normal pack"),
    },
    {
      key: "price", label: "Price", align: "right", nowrap: true,
      render: (item) => <strong>{rupees(item.price_paise)}</strong>,
      sortValue: (item) => Number(item.price_paise || 0),
      exportValue: (item) => Number(item.price_paise || 0) / 100,
    },
    {
      key: "rate", label: "Coins per ₹1", align: "right", hideBelow: "md",
      render: (item) => {
        const price = Number(item.price_paise || 0) / 100;
        return price ? (totalCoins(item) / price).toFixed(2) : "—";
      },
      sortValue: (item) => totalCoins(item) / Math.max(1, Number(item.price_paise || 0)),
    },
    {
      key: "when", label: "Available", hideBelow: "lg",
      render: (item) => <span className="text-muted">{availability(item)}</span>,
      exportValue: availability,
    },
    {
      key: "status", label: "Status",
      render: (item) => <StatusPill status={packState(item) === "live" ? "active" : packState(item) === "paused" ? "inactive" : "pending"} label={stateLabel[packState(item)]} />,
      sortValue: (item) => stateLabel[packState(item)],
      exportValue: (item) => stateLabel[packState(item)],
    },
  ];
  const filters: Filter[] = [
    {
      key: "type", label: "All packs",
      options: [{ value: "special", label: "Special offers" }, { value: "normal", label: "Normal packs" }],
      match: (item, value) => (value === "special" ? item.is_special === true : !item.is_special),
    },
    {
      key: "status", label: "All statuses",
      options: Object.entries(stateLabel).map(([value, label]) => ({ value, label })),
      match: (item, value) => packState(item) === value,
    },
  ];
  return (
    <div className="offer-manager">
      <section className="panel live-workspace">
        <div className="workspace-heading">
          <p className="workspace-heading__text">
            The coin packs members see in the Aasai Talk wallet. Normal packs follow {STANDARD_COINS_PER_RUPEE} coins per ₹1; special offers can add bonus coins and run for set dates.
          </p>
          <div className="workspace-heading-actions">
            <button className="btn btn--ghost btn--sm" onClick={() => void load()} disabled={loading || saving} aria-label="Refresh">
              <Icon name="refresh" size={15} />
              <span className="hide-sm">Refresh</span>
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => { reset(); setOfferOpen(false); addStandard(); }} disabled={saving}>
              <Icon name="plus" size={15} /> Normal pack
            </button>
            <button className="btn btn--primary btn--sm" onClick={openNewOffer} disabled={saving}>
              <Icon name="plus" size={15} /> Special offer
            </button>
          </div>
        </div>
        {message && (
          <p className="inline-alert" role="alert">
            <Icon name="alert" size={16} /> {message}
          </p>
        )}
        {loading && !packs.length ? (
          <div className="page-loader-panel">
            <PortalLoader label="Loading wallet packs" />
          </div>
        ) : (
          <DataTable
            rows={packs}
            rowKey={(item) => String(item.id)}
            columns={columns}
            filters={filters}
            searchText={(item) => [item.special_label, item.coins, item.bonus_coins, Number(item.price_paise || 0) / 100, item.is_special ? "special offer" : "normal pack"].join(" ")}
            searchPlaceholder="Search label, coins or price"
            defaultSort={{ key: "price", dir: "asc" }}
            noun={["pack", "packs"]}
            exportName="coin-packs"
            actions={(item) => (
              <div className="record-actions">
                <button
                  className="host-action host-action--primary"
                  onClick={() => {
                    if (item.is_special) {
                      resetStandard();
                      edit(item);
                      setOfferOpen(true);
                    } else {
                      reset();
                      setOfferOpen(false);
                      editStandard(item);
                    }
                  }}
                  disabled={saving}
                >
                  Edit
                </button>
                <button
                  className={`host-action ${item.active ? "host-action--inactive" : "host-action--activate"}`}
                  onClick={() => void toggle(item)}
                  disabled={saving}
                >
                  {item.active ? "Pause" : "Activate"}
                </button>
              </div>
            )}
            summary={(rows) => [
              { label: "Live special offers", value: count(special.filter((item) => packState(item) === "live").length), tone: "success" },
              { label: "Active normal packs", value: count(packs.filter((item) => !item.is_special && item.active).length) },
              { label: "Scheduled", value: count(rows.filter((item) => packState(item) === "scheduled").length), note: "Start later" },
              { label: "Paused or ended", value: count(rows.filter((item) => ["paused", "ended"].includes(packState(item))).length), note: "Hidden from members" },
            ]}
          />
        )}
      </section>
      {offerOpen && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => { if (!saving) { reset(); setOfferOpen(false); } }}>
          <section className="record-drawer" role="dialog" aria-modal="true" aria-label="Special offer" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <p className="eyebrow">{editing ? "EDIT SPECIAL OFFER" : "NEW SPECIAL OFFER"}</p>
                <h2>{editing ? String(editing.special_label || "Special offer") : "Create special offer"}</h2>
              </div>
              <button className="drawer-close" onClick={() => { reset(); setOfferOpen(false); }} aria-label="Close" disabled={saving}>×</button>
            </header>
            <form className="detail-card pack-form" onSubmit={(event) => void save(event)}>
              <label className="auth-field pack-form__wide">
                <span>Offer label</span>
                <input value={label} onChange={(event) => setLabel(event.target.value)} maxLength={80} required disabled={saving} />
              </label>
              <label className="auth-field">
                <span>Base coins</span>
                <input value={coins} onChange={(event) => setCoins(event.target.value)} type="number" min="1" required disabled={saving} />
              </label>
              <label className="auth-field">
                <span>Bonus coins</span>
                <input value={bonus} onChange={(event) => setBonus(event.target.value)} type="number" min="0" required disabled={saving} />
              </label>
              <label className="auth-field">
                <span>Price (₹)</span>
                <input value={price} onChange={(event) => setPrice(event.target.value)} type="number" min="0.01" step="0.01" required disabled={saving} />
              </label>
              <div className="pack-form__preview">
                <span>Members get</span>
                <strong>{count(Number(coins || 0) + Number(bonus || 0))} coins</strong>
                <small>{Number(price) > 0 ? `${((Number(coins || 0) + Number(bonus || 0)) / Number(price)).toFixed(2)} coins per ₹1` : "Enter a price"}</small>
              </div>
              <label className="auth-field">
                <span>Available from <small>Optional · your local time</small></span>
                <input value={from} onChange={(event) => setFrom(event.target.value)} type="datetime-local" disabled={saving} />
              </label>
              <label className="auth-field">
                <span>Available until <small>Optional</small></span>
                <input value={until} onChange={(event) => setUntil(event.target.value)} type="datetime-local" min={from || undefined} disabled={saving} />
              </label>
              <label className="payout-confirm-check pack-form__wide">
                <input checked={active} onChange={(event) => setActive(event.target.checked)} type="checkbox" disabled={saving} />
                Publish when saved
              </label>
              <div className="record-actions pack-form__wide">
                <button type="button" onClick={() => { reset(); setOfferOpen(false); }} disabled={saving}>Cancel</button>
                <button className="host-action host-action--primary" type="submit" disabled={saving}>
                  {saving ? "Saving…" : editing ? "Save offer" : "Create offer"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
      {standardEditorOpen && (
        <div className="drawer-backdrop" role="presentation" onMouseDown={() => { if (!saving) resetStandard(); }}>
          <section className="record-drawer" role="dialog" aria-modal="true" aria-label="Normal pack" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <p className="eyebrow">{editingStandard ? "EDIT NORMAL PACK" : "NEW NORMAL PACK"}</p>
                <h2>{editingStandard ? `${count(editingStandard.coins)} coins` : "Create normal pack"}</h2>
              </div>
              <button className="drawer-close" onClick={resetStandard} aria-label="Close" disabled={saving}>×</button>
            </header>
            <form ref={standardEditorRef} className="detail-card pack-form" onSubmit={(event) => void saveStandard(event)}>
              <label className="auth-field">
                <span>Coins</span>
                <input value={standardCoins} onChange={(event) => updateStandardCoins(event.target.value)} type="number" min="1" max="2147483647" step="1" required disabled={saving} />
              </label>
              <label className="auth-field">
                <span>Price (₹)</span>
                <input value={standardPrice} onChange={(event) => updateStandardPrice(event.target.value)} type="number" min="0.01" max="21474836.47" step="0.01" required disabled={saving} />
              </label>
              <p className="regular-pack-rate pack-form__wide">
                Rate: {STANDARD_COINS_PER_RUPEE} coins per ₹1. Change either box and the other updates. Prices round to paise and coins to whole numbers. New packs are active by default; edits keep the current status.
              </p>
              <div className="record-actions pack-form__wide">
                <button type="button" onClick={resetStandard} disabled={saving}>Cancel</button>
                <button className="host-action host-action--primary" type="submit" disabled={saving}>
                  {saving ? "Saving…" : editingStandard ? "Save pack" : "Create pack"}
                </button>
              </div>
            </form>
          </section>
        </div>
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
  const hosts = data?.hosts || [];
  const users = data?.users || [];
  const payments = data?.payments || [];
  const reports = data?.reports || [];
  const cards =
    view === "Hosts"
      ? [
          ["Active Hosts", summary.active_hosts, "Hosts with calls"],
          [
            "Host earnings",
            rupees(summary.host_earnings_paise),
            "Earnings from call ledger",
          ],
          ["Talk time", formatTalkDuration(summary.call_seconds), "Actual call duration"],
        ]
      : view === "Users"
        ? [
            ["Active users", summary.active_users, "Users who made calls"],
            ["Coins spent", count(summary.user_spent_coins), "Coins spent in calls"],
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
                "Successful Cashfree payments",
              ],
              [
                "Failed payments",
                summary.payments_failed,
                "Need reconciliation review",
              ],
              [
                "Revenue",
                rupees(summary.payment_revenue_paise),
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
                  rupees(summary.payment_revenue_paise),
                  `${summary.payments_captured || 0} captured · ${summary.payments_failed || 0} failed`,
                ],
                [
                  "Payout workload",
                  `${summary.payouts_pending || 0} pending`,
                  `${rupees(summary.payouts_pending_paise)} awaiting action`,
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
  let reportContent: ReactNode;
  type Item = Record<string, unknown>;
  const num = (value: unknown) => Number(value || 0);
  const personColumn = (label: string): Column => ({
    key: "person", label, primary: true,
    render: (item) => (
      <span className="data-table__person">
        <Avatar name={name(item)} size={34} />
        <span>
          <strong>{name(item)}</strong>
          <small>{String(item.phone || "No phone recorded")}</small>
        </span>
      </span>
    ),
    sortValue: (item) => name(item).toLowerCase(),
    exportValue: (item) => name(item),
  });
  const phoneExport: Column = { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: (item) => String(item.phone || "") };
  const callMix = (item: Item) => `${num(item.audio_calls)} audio · ${num(item.video_calls)} video`;
  const callsColumn: Column = {
    key: "calls", label: "Calls", align: "right", sortFirst: "desc",
    render: (item) => (
      <span className="audit-time">
        {count(item.calls)}
        <small>{callMix(item)}</small>
      </span>
    ),
    sortValue: (item) => num(item.calls),
    exportValue: (item) => num(item.calls),
  };
  const talkColumn: Column = {
    key: "talk", label: "Talk time", align: "right", nowrap: true, sortFirst: "desc",
    render: (item) => formatTalkDuration(item.talk_seconds),
    sortValue: (item) => num(item.talk_seconds),
    exportValue: (item) => formatTalkDuration(item.talk_seconds),
  };
  const statusText = (item: Item) => String(item.status || "Unknown");
  if (view === "Hosts")
    reportContent = table(
      "Host earnings and talk time",
      "Duration · earnings · calls · answer rate · rating",
      <DataTable
        rows={hosts}
        rowKey={(item) => String(item.phone)}
        columns={[
          personColumn("Host"),
          phoneExport,
          {
            key: "earned", label: "Earnings", align: "right", nowrap: true, sortFirst: "desc",
            render: (item) => <strong>{rupees(item.earned_paise)}</strong>,
            sortValue: (item) => num(item.earned_paise),
            exportValue: (item) => num(item.earned_paise) / 100,
          },
          talkColumn,
          callsColumn,
          { key: "audio", label: "Audio calls", exportOnly: true, render: () => null, exportValue: (item) => num(item.audio_calls) },
          { key: "video", label: "Video calls", exportOnly: true, render: () => null, exportValue: (item) => num(item.video_calls) },
          {
            key: "answer", label: "Answered", align: "right", hideBelow: "md", sortFirst: "desc",
            render: (item) => (
              <span className="audit-time">
                {item.answer_rate == null ? "—" : `${num(item.answer_rate)}%`}
                {num(item.missed_calls) > 0 && <small className="text-warning">{count(item.missed_calls)} missed</small>}
              </span>
            ),
            sortValue: (item) => (item.answer_rate == null ? "" : num(item.answer_rate)),
            exportValue: (item) => (item.answer_rate == null ? "" : num(item.answer_rate)),
          },
          { key: "missed", label: "Missed calls", exportOnly: true, render: () => null, exportValue: (item) => num(item.missed_calls) },
          {
            key: "avg", label: "Avg call", align: "right", nowrap: true, hideBelow: "lg", sortFirst: "desc",
            render: (item) => (num(item.avg_call_seconds) ? formatTalkDuration(num(item.avg_call_seconds)) : "—"),
            sortValue: (item) => num(item.avg_call_seconds),
            exportValue: (item) => (num(item.avg_call_seconds) ? formatTalkDuration(num(item.avg_call_seconds)) : ""),
          },
          {
            key: "rating", label: "Rating", align: "right", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) =>
              item.rating_avg != null ? (
                <span className="audit-time">
                  ★ {num(item.rating_avg).toFixed(1)}
                  <small>{count(item.rating_count)} ratings</small>
                </span>
              ) : (
                <span className="text-muted">No ratings</span>
              ),
            sortValue: (item) => (item.rating_avg == null ? "" : num(item.rating_avg)),
            exportValue: (item) => (item.rating_avg == null ? "" : num(item.rating_avg).toFixed(1)),
          },
          {
            key: "poor", label: "Poor-quality reports", align: "right", hideBelow: "lg", sortFirst: "desc",
            render: (item) => (num(item.poor_reports) ? <span className="text-danger">{count(item.poor_reports)}</span> : "—"),
            sortValue: (item) => num(item.poor_reports),
            exportValue: (item) => num(item.poor_reports),
          },
        ]}
        filters={[
          {
            key: "flags", label: "All Hosts",
            options: [
              { value: "missed", label: "Missed calls" },
              { value: "poor", label: "Poor-quality reports" },
              { value: "unrated", label: "No ratings yet" },
            ],
            match: (item, value) =>
              value === "missed" ? num(item.missed_calls) > 0 : value === "poor" ? num(item.poor_reports) > 0 : item.rating_avg == null,
          },
        ]}
        searchText={(item) => [name(item), item.phone].join(" ")}
        searchPlaceholder="Search Host name or phone"
        defaultSort={{ key: "earned", dir: "desc" }}
        noun={["Host", "Hosts"]}
        exportName="performance-hosts"
        rowClassName={(item) => (num(item.poor_reports) > 0 ? "is-attention" : undefined)}
      />,
    );
  else if (view === "Users")
    reportContent = table(
      "User spend and talk time",
      "Actual duration · coins · call mix",
      <DataTable
        rows={users}
        rowKey={(item) => String(item.phone)}
        columns={[
          personColumn("User"),
          phoneExport,
          {
            key: "spent", label: "Coins spent", align: "right", nowrap: true, sortFirst: "desc",
            render: (item) => <strong>{count(item.spent_coins)}</strong>,
            sortValue: (item) => num(item.spent_coins),
            exportValue: (item) => num(item.spent_coins),
          },
          talkColumn,
          callsColumn,
          { key: "audio", label: "Audio calls", exportOnly: true, render: () => null, exportValue: (item) => num(item.audio_calls) },
          { key: "video", label: "Video calls", exportOnly: true, render: () => null, exportValue: (item) => num(item.video_calls) },
        ]}
        filters={[
          {
            key: "mix", label: "Any call type",
            options: [
              { value: "audio", label: "Made audio calls" },
              { value: "video", label: "Made video calls" },
            ],
            match: (item, value) => num(value === "audio" ? item.audio_calls : item.video_calls) > 0,
          },
        ]}
        searchText={(item) => [name(item), item.phone].join(" ")}
        searchPlaceholder="Search user name or phone"
        defaultSort={{ key: "spent", dir: "desc" }}
        noun={["user", "users"]}
        exportName="performance-users"
      />,
    );
  else if (view === "Payments")
    reportContent = table(
      "Payment reconciliation",
      "Latest Cashfree orders in the selected period",
      <DataTable
        rows={payments}
        rowKey={(item) => String(item.id)}
        columns={[
          personColumn("Member"),
          phoneExport,
          {
            key: "amount", label: "Amount", align: "right", nowrap: true, sortFirst: "desc",
            render: (item) => <strong>{rupees(item.amount_paise)}</strong>,
            sortValue: (item) => num(item.amount_paise),
            exportValue: (item) => num(item.amount_paise) / 100,
          },
          {
            key: "coins", label: "Coins", align: "right", sortFirst: "desc",
            render: (item) => count(item.coins),
            sortValue: (item) => num(item.coins),
            exportValue: (item) => num(item.coins),
          },
          {
            key: "status", label: "Status",
            render: (item) => <StatusPill status={statusText(item).toLowerCase()} label={statusText(item)} />,
            sortValue: statusText,
            exportValue: statusText,
          },
          {
            key: "wallet", label: "Wallet", hideBelow: "md",
            render: (item) => (item.credited_at ? <span className="text-success">Credited</span> : <span className="text-warning">Not credited</span>),
            sortValue: (item) => (item.credited_at ? "Credited" : "Not credited"),
            exportValue: (item) => (item.credited_at ? "Credited" : "Not credited"),
          },
          {
            key: "date", label: "Date", nowrap: true, sortFirst: "desc",
            render: (item) => formatDateTime(String(item.created_at || "")),
            sortValue: (item) => String(item.created_at || ""),
            exportValue: (item) => formatDateTime(String(item.created_at || "")),
          },
          { key: "order", label: "Order ID", exportOnly: true, render: () => null, exportValue: (item) => String(item.id || "") },
        ]}
        filters={[
          { key: "status", label: "All statuses", options: optionsFrom(payments, statusText, (value) => value), match: (item, value) => statusText(item) === value },
          {
            key: "wallet", label: "Wallet: any",
            options: [{ value: "yes", label: "Wallet credited" }, { value: "no", label: "Wallet not credited" }],
            match: (item, value) => (value === "yes" ? Boolean(item.credited_at) : !item.credited_at),
          },
        ]}
        dateFilter={{ label: "Any date", value: (item) => item.created_at }}
        searchText={(item) => [name(item), item.phone, item.id, statusText(item)].join(" ")}
        searchPlaceholder="Search name, phone or order"
        defaultSort={{ key: "date", dir: "desc" }}
        noun={["payment", "payments"]}
        exportName="performance-payments"
        rowClassName={(item) => (String(item.status || "").toLowerCase() === "captured" && !item.credited_at ? "is-danger" : undefined)}
      />,
    );
  else if (view === "Safety")
    reportContent = table(
      "Safety report queue",
      "Reports submitted in the selected period",
      <DataTable
        rows={reports}
        rowKey={(item) => String(item.id)}
        columns={[
          {
            key: "reported", label: "Reported person", primary: true,
            render: (item) => (
              <span className="data-table__person">
                <Avatar name={String(item.reported_user_name || "?")} size={34} />
                <span>
                  <strong>{String(item.reported_user_name || "Unknown user")}</strong>
                  <small>{String(item.reason || "No reason")}</small>
                </span>
              </span>
            ),
            sortValue: (item) => String(item.reported_user_name || "").toLowerCase(),
            exportValue: (item) => String(item.reported_user_name || ""),
          },
          { key: "reason", label: "Reason", exportOnly: true, render: () => null, exportValue: (item) => String(item.reason || "") },
          {
            key: "reporter", label: "Reported by", hideBelow: "md",
            render: (item) => String(item.reporter_name || "Unknown"),
            sortValue: (item) => String(item.reporter_name || "").toLowerCase(),
            exportValue: (item) => String(item.reporter_name || ""),
          },
          {
            key: "status", label: "Status",
            render: (item) => <StatusPill status={statusText(item).toLowerCase().replaceAll(" ", "_")} label={statusText(item)} />,
            sortValue: statusText,
            exportValue: statusText,
          },
          {
            key: "note", label: "Resolution note", hideBelow: "lg",
            render: (item) => <span className="access-pages">{String(item.resolution_note || "—")}</span>,
            exportValue: (item) => String(item.resolution_note || ""),
          },
          {
            key: "date", label: "Reported", nowrap: true, sortFirst: "desc",
            render: (item) => formatDateTime(String(item.created_at || "")),
            sortValue: (item) => String(item.created_at || ""),
            exportValue: (item) => formatDateTime(String(item.created_at || "")),
          },
        ]}
        filters={[
          { key: "status", label: "All statuses", options: optionsFrom(reports, statusText, (value) => value), match: (item, value) => statusText(item) === value },
          { key: "reason", label: "All reasons", options: optionsFrom(reports, (item) => String(item.reason || ""), (value) => value), match: (item, value) => item.reason === value },
        ]}
        dateFilter={{ label: "Any date", value: (item) => item.created_at }}
        searchText={(item) => [item.reported_user_name, item.reporter_name, item.reason, item.resolution_note, statusText(item)].join(" ")}
        searchPlaceholder="Search name, reason or note"
        defaultSort={{ key: "date", dir: "desc" }}
        noun={["report", "reports"]}
        exportName="performance-safety"
        rowClassName={(item) => (["open", "under review"].includes(statusText(item).toLowerCase()) ? "is-attention" : undefined)}
      />,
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
          <h2>{rupees(summary.payment_revenue_paise)} received</h2>
          <p>
            {rupees(summary.host_earnings_paise)} Host earnings ·{" "}
            {rupees(summary.payouts_completed_paise)} paid out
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
      <section className="toolbar report-hero">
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
          <span className="toolbar__note">Choose a report below</span>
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
            onClick={() => setView(tab)}
          >
            {tab}
          </button>
        ))}
      </nav>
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
      {error && (
        <p className="inline-alert" role="alert">
          <Icon name="alert" size={16} /> {error}
        </p>
      )}
    </div>
  );
}
function Metric({
  label,
  value,
  note,
  tone,
  icon,
}: {
  label: string;
  value: string;
  note: string;
  tone: string;
  icon?: string;
}) {
  return (
    <article className={`metric ${tone}`}>
      <p>
        {icon && (
          <span className="metric__icon">
            <Icon name={icon} size={16} />
          </span>
        )}
        {label}
      </p>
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
            ["Host earnings", rupees(item.host_earnings_paise)],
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
            ["#Profile", null],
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
  if (section === "Users" && String(item.account_status || "") === "archived")
    rows.unshift(
      ["#Deleted account", null],
      ["Original number", item.original_phone || "Not recorded"],
      ["Archive ID", item.phone],
      ["Deletion reason", item.deletion_reason],
      ["Details from the member", item.deletion_details],
      ["Deletion requested", formatDateTime(String(item.deletion_requested_at || ""))],
      ["Deleted on", formatDateTime(String(item.deleted_at || ""))],
      [
        "What was kept",
        "The name, photo, date of birth and other personal details were erased at the member’s request. Wallet, call, payment and safety records are kept under the archive ID. The original number is free to sign up again as a new account.",
      ],
    );
  if (section === "Hosts")
    rows.push(
      ["#Availability and calls", null],
      [
        "Host availability",
        item.is_online
          ? "Online · accepting calls"
          : item.accepting_calls === true
            ? "Offline to members · this Host's phone can't ring yet. Ask the Host to install the latest app, sign in once and allow Aasai Talk notifications."
            : "Offline · not accepting calls",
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
      ["#Application and documents", null],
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
      ["#Payment", null],
      ["Payment status", paymentStatus(item).label],
      ["Coins", item.coins],
      ["Amount", rupees(item.amount_paise)],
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
      ["#Payout destination", null],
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
      ["#Payout record", null],
      ["Amount", rupees(item.amount_paise)],
      ["Requested", formatDateTime(String(item.created_at || ""))],
      ["Review due", formatDateTime(String(item.review_due_at || ""))],
      ["Host total paid", rupees(item.total_withdrawn_paise)],
      ["Host available balance", rupees(item.available_earnings_paise)],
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
      ["#Activity", null],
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
      ["#Verification", null],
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
      ["#Ticket", null],
      ["Subject", item.subject],
      ["Category", item.category],
      ["Status", String(item.status || "").replaceAll("_", " ")],
      ["Opened", formatDateTime(String(item.created_at || ""))],
      ["Last updated", formatDateTime(String(item.updated_at || ""))],
      ["Resolved", formatDateTime(String(item.resolved_at || ""))],
    );
  // On money and ticket pages the record itself matters most; the member's
  // profile moves to the end.
  if (section === "Payments" || section === "Payouts" || section === "Support") {
    const start = rows.findIndex(([label]) => label === "#Profile");
    if (start >= 0) {
      let end = rows.findIndex(([label], i) => i > start && label.startsWith("#"));
      if (end < 0) end = rows.length;
      rows.push(...rows.splice(start, end - start));
    }
  }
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
          {rows.map(([label, value]) =>
            label.startsWith("#") ? (
              <h3 className="detail-group" key={label}>
                {label.slice(1)}
              </h3>
            ) : (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{String(value || "—")}</dd>
              </div>
            ),
          )}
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
  const [memberEditTarget, setMemberEditTarget] = useState<Record<string, unknown> | null>(null);
  const [refundTarget, setRefundTarget] = useState<Record<string, unknown> | null>(null);
  const [phoneMoveTarget, setPhoneMoveTarget] = useState<Record<string, unknown> | null>(null);
  // Rows ticked for a bulk action (Hosts and Users), keyed by phone.
  const [bulk, setBulk] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [creatingInstagramHost, setCreatingInstagramHost] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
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
  /** Runs an admin action, refreshes the list and reports the result. */
  const act = async (
    action: string,
    item: Record<string, unknown>,
    payload: Record<string, unknown>,
    success = "Action saved.",
  ) => {
    const id = String(item.id || item.phone || "");
    setSaving(id);
    try {
      await adminRequest(session, action, payload);
      toast.success(success);
      await load();
      return true;
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Unable to save the action.",
      );
      return false;
    } finally {
      setSaving(null);
    }
  };
  /** Asks first, then runs the action. A written note is sent as `note`. */
  const confirmAct = async (
    options: ConfirmOptions,
    action: string,
    item: Record<string, unknown>,
    payload: Record<string, unknown>,
    success?: string,
  ) => {
    const answer = await confirm(options);
    if (!answer.confirmed) return false;
    return act(
      action,
      item,
      options.note ? { ...payload, note: answer.note } : payload,
      success,
    );
  };
  const who = (item: Record<string, unknown>) => title(item);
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
      toast.error(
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
  type DuplicateMatch = { phone: string; name: string; status: string; reasons: string[] };
  const duplicatesOf = (item: Record<string, unknown>): DuplicateMatch[] =>
    Array.isArray(item.possible_duplicates) ? (item.possible_duplicates as DuplicateMatch[]) : [];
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
            {/* Someone who signed up as female by mistake can be corrected
                here; once saved as male they move to the Users list. */}
            <button
              className="host-action"
              onClick={() => setMemberEditTarget({ ...profile(item), phone: item.phone })}
              disabled={disabled}
            >
              Edit details
            </button>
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
                void confirmAct(
                  {
                    title: `Approve ${who(item)} as a Host?`,
                    message: "They will appear to members and can start receiving calls.",
                    confirmLabel: "Approve Host",
                  },
                  "review_host",
                  item,
                  { id, status: "approved" },
                  "Host approved.",
                )
              }
              disabled={disabled}
            >
              Approve
            </button>
            <button
              className="host-action host-action--reject"
              onClick={() =>
                void confirmAct(
                  {
                    title: `Reject ${who(item)}'s Host application?`,
                    message: "They will not become a Host. You can set them up again later.",
                    confirmLabel: "Reject application",
                    tone: "danger",
                  },
                  "review_host",
                  item,
                  { id, status: "rejected" },
                  "Host application rejected.",
                )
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
                void confirmAct(
                  {
                    title: `Delete ${who(item)} as a Host?`,
                    message: "They are removed from Explore and can no longer receive calls. You can restore them later.",
                    confirmLabel: "Delete Host",
                    tone: "danger",
                  },
                  "review_host",
                  item,
                  { id, status: "archived" },
                  "Host deleted.",
                )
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
                item.accepting_calls === true
                  ? "host-action--offline"
                  : "host-action--online"
              }`}
              onClick={() =>
                void act(
                  "set_host_availability",
                  item,
                  {
                    phone: String(item.phone || ""),
                    accepting_calls: item.accepting_calls !== true,
                  },
                  item.accepting_calls === true
                    ? "Host set offline."
                    : item.call_alerts_ready === true
                      ? "Host set online."
                      : "Host set to accept calls. Members see this Host as Online only while the app is open, until the phone is set up to ring.",
                )
              }
              disabled={disabled}
            >
              {item.accepting_calls === true ? "Go offline" : "Go online"}
            </button>
            <button
              className="host-action host-action--inactive"
              onClick={() =>
                void confirmAct(
                  {
                    title: `Make ${who(item)} inactive?`,
                    message: "They are hidden from members and cannot receive calls until you activate them again.",
                    confirmLabel: "Make inactive",
                    tone: "danger",
                  },
                  "review_host",
                  item,
                  { id, status: "inactive" },
                  "Host made inactive.",
                )
              }
              disabled={disabled}
            >
              Make inactive
            </button>
            <button
              className="host-action host-action--delete"
              onClick={() =>
                void confirmAct(
                  {
                    title: `Delete ${who(item)} as a Host?`,
                    message: "They are removed from Explore and can no longer receive calls. You can restore them later.",
                    confirmLabel: "Delete Host",
                    tone: "danger",
                  },
                  "review_host",
                  item,
                  { id, status: "archived" },
                  "Host deleted.",
                )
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
              void confirmAct(
                {
                  title: `Make ${who(item)} inactive?`,
                  message: "They are hidden from members and cannot receive calls until you activate them again.",
                  confirmLabel: "Make inactive",
                  tone: "danger",
                },
                "review_host",
                item,
                { id, status: "inactive" },
                "Host made inactive.",
              )
            }
            disabled={disabled}
          >
            Make inactive
          </button>
          <button
            className="host-action host-action--delete"
            onClick={() =>
              void confirmAct(
                {
                  title: `Delete ${who(item)} as a Host?`,
                  message: "They are removed from Explore and can no longer receive calls. You can restore them later.",
                  confirmLabel: "Delete Host",
                  tone: "danger",
                },
                "review_host",
                item,
                { id, status: "archived" },
                "Host deleted.",
              )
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
            <button className="host-action host-action--primary"
              onClick={() => setPayoutAction({ item, mode: "review" })}
              disabled={disabled}
            >
              Start review
            </button>
          ) : (
            <span className="action-complete">In review</span>
          )}
          <button className="host-action host-action--reject"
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
      const editMember = canCreateHost && !item.is_host ? (
        <button className="host-action host-action--primary" onClick={() => setMemberEditTarget(item)} disabled={disabled}>
          Edit details
        </button>
      ) : null;
      const movePhone = canCreateHost ? (
        <button className="host-action host-action--info" onClick={() => { setSelected(null); setPhoneMoveTarget(item); }} disabled={disabled}>
          Change phone number
        </button>
      ) : null;
      if (status === "archived")
        return (
          <div className="record-actions">
            <button className="host-action host-action--restore"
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
            {editMember}
            {movePhone}
            <button className="host-action host-action--activate"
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
            <button className="host-action host-action--delete"
              onClick={() =>
                void confirmAct(
                  {
                    title: `Delete ${who(item)}'s account?`,
                    message: "Their account is locked and hidden. You can restore it later from this page.",
                    confirmLabel: "Delete user",
                    tone: "danger",
                  },
                  "set_user_status",
                  item,
                  { phone: item.phone, status: "archived" },
                  "User deleted.",
                )
              }
              disabled={disabled}
            >
              Delete user
            </button>
          </div>
        );
      return (
        <div className="record-actions">
          {editMember}
          {movePhone}
          <button className="host-action host-action--inactive"
            onClick={() =>
              void confirmAct(
                {
                  title: `Make ${who(item)} inactive?`,
                  message: "They are signed out of the app and cannot use it until you activate them again.",
                  confirmLabel: "Make inactive",
                  tone: "danger",
                },
                "set_user_status",
                item,
                { phone: item.phone, status: "inactive" },
                "User made inactive.",
              )
            }
            disabled={disabled}
          >
            Make inactive
          </button>
          <button className="host-action host-action--delete"
            onClick={() =>
              void confirmAct(
                {
                  title: `Delete ${who(item)}'s account?`,
                  message: "Their account is locked and hidden. You can restore it later from this page.",
                  confirmLabel: "Delete user",
                  tone: "danger",
                },
                "set_user_status",
                item,
                { phone: item.phone, status: "archived" },
                "User deleted.",
              )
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
        if (next === "processing") {
          void act(
            "review_account_deletion_request",
            item,
            { phone: item.phone, status: next, note: "" },
            "Deletion request moved to review.",
          );
          return;
        }
        void confirmAct(
          {
            title: "Cancel this deletion request?",
            message: "The account stays active. The member can request deletion again later.",
            confirmLabel: "Cancel request",
            cancelLabel: "Keep request",
            tone: "danger",
            note: "optional",
            noteLabel: "Cancellation note",
            notePlaceholder: "Why is this request being cancelled?",
          },
          "review_account_deletion_request",
          item,
          { phone: item.phone, status: next },
          "Deletion request cancelled.",
        );
      };
      const completeDeletion = () =>
        void confirmAct(
          {
            title: `Permanently delete ${String(item.original_phone || item.phone)}?`,
            message: (
              <>
                <p>
                  This removes their profile, photos, ID documents, bank/UPI details,
                  messages and login. Payment, coin, earnings, call, support and
                  safety records are kept under an archive ID, and any remaining
                  coins or earnings are forfeited.
                </p>
                <p>The mobile number can then sign up again as a brand-new account.</p>
                <p>
                  <b>This cannot be undone.</b>
                </p>
              </>
            ),
            confirmLabel: "Delete permanently",
            tone: "danger",
            typeToConfirm: "DELETE",
          },
          "complete_account_deletion",
          item,
          { phone: item.phone },
          "Account deleted.",
        );
      return (
        <div className="record-actions">
          {status === "pending" && (
            <button className="host-action host-action--primary" onClick={() => review("processing")} disabled={disabled}>
              Start review
            </button>
          )}
          {status === "processing" && (
            <button className="btn--danger-solid" onClick={completeDeletion} disabled={disabled}>
              Complete deletion
            </button>
          )}
          <button className="host-action host-action--reject" onClick={() => review("cancelled")} disabled={disabled}>
            Cancel request
          </button>
        </div>
      );
    }
    if (section === "Reports") {
      const status = String(item.status || "");
      if (["Resolved", "Rejected"].includes(status))
        return <span className="action-complete">{status}</span>;
      const close = (next: "Resolved" | "Rejected") =>
        void confirmAct(
          {
            title: next === "Resolved" ? "Resolve this report?" : "Reject this report?",
            message:
              next === "Resolved"
                ? "Record what action was taken. The note is kept with the report."
                : "Explain why no action is needed. The note is kept with the report.",
            confirmLabel: next === "Resolved" ? "Resolve report" : "Reject report",
            tone: next === "Rejected" ? "danger" : "primary",
            note: "required",
            noteLabel: next === "Resolved" ? "Resolution note" : "Rejection note",
            notePlaceholder:
              next === "Resolved"
                ? "Example: Warned the member and removed the photo."
                : "Example: No evidence of a rule violation.",
          },
          "review_safety",
          item,
          { id, status: next },
          next === "Resolved" ? "Report resolved." : "Report rejected.",
        );
      return (
        <div className="record-actions">
          {status !== "Under review" && (
            <button className="host-action host-action--primary"
              onClick={() =>
                void act("review_safety", item, { id, status: "Under review" })
              }
              disabled={disabled}
            >
              Review
            </button>
          )}
          <button className="host-action host-action--online" onClick={() => close("Resolved")} disabled={disabled}>
            Resolve
          </button>
          <button className="host-action host-action--reject" onClick={() => close("Rejected")} disabled={disabled}>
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
            <button className="host-action host-action--primary"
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
          <button className="host-action host-action--info" onClick={() => compose(false)} disabled={disabled}>
            Reply
          </button>
          <button className="host-action host-action--online" onClick={() => compose(true)} disabled={disabled}>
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
    if (section === "Call history") {
      const spent = Number(item.coins_spent) || 0;
      const refunded = Number(item.refunded_coins) || 0;
      const finished = !["ringing", "connected"].includes(String(item.status || ""));
      if (refunded > 0)
        return (
          <div className="record-actions">
            <span className="pill pill--success pill--soft">Refunded {refunded} coins</span>
          </div>
        );
      if (!canCreateHost || spent <= 0 || !finished) return null;
      return (
        <div className="record-actions">
          <button className="host-action host-action--inactive" disabled={disabled} onClick={() => { setSelected(null); setRefundTarget(item); }}>
            Refund coins
          </button>
        </div>
      );
    }
    const account =
      item.bank_account && typeof item.bank_account === "object"
        ? (item.bank_account as Record<string, unknown>)
        : null;
    const method = account?.payout_method === "upi" ? "UPI ID" : "bank account";
    if (section === "Hosts" && account?.status === "pending_verification")
      return (
        <div className="record-actions">
          <button className="host-action host-action--approve"
            disabled={disabled}
            onClick={() =>
              void confirmAct(
                {
                  title: `Verify this ${method}?`,
                  message: "Only verify after checking the details belong to this Host. Payouts are sent here.",
                  confirmLabel: `Verify ${method}`,
                },
                "review_bank_account",
                item,
                { phone: item.phone, status: "verified" },
                `${method} verified.`,
              )
            }
          >
            Verify {method}
          </button>
          <button className="host-action host-action--reject"
            disabled={disabled}
            onClick={() =>
              void confirmAct(
                {
                  title: `Reject this ${method}?`,
                  message: "The Host sees the reason and can submit a new payout destination.",
                  confirmLabel: `Reject ${method}`,
                  tone: "danger",
                  note: "required",
                  noteLabel: "Reason",
                  notePlaceholder: "Example: Account holder name does not match the Host.",
                },
                "review_bank_account",
                item,
                { phone: item.phone, status: "rejected" },
                `${method} rejected.`,
              )
            }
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
          <button className="host-action host-action--approve"
            disabled={disabled}
            onClick={() =>
              void confirmAct(
                {
                  title: `Credit ${count(item.coins)} coins to this wallet?`,
                  message: "Only do this when Cashfree shows the payment as captured. It is audit logged and cannot be reversed here.",
                  confirmLabel: "Credit wallet",
                },
                "reconcile_payment",
                item,
                { id: item.id },
                "Wallet credited.",
              )
            }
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
          <button className="host-action host-action--approve"
            disabled={disabled}
            onClick={() => setPayoutAction({ item, mode: "complete" })}
          >
            Confirm payment sent
          </button>
          <button className="host-action host-action--reject"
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
          <button className="host-action"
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
  // ---------- Table pages (Payments, Support, Account deletions, Users, Hosts) ----------
  const tableSection = (["Payments", "Support", "Account deletions", "Users", "Hosts", "Payouts", "Reports", "Call history"] as Section[]).includes(section);
  const words = (value: string) => {
    const text = value.replaceAll("_", " ");
    return text ? text[0].toUpperCase() + text.slice(1) : "—";
  };
  const when = (value: unknown) => (value ? formatDateTime(String(value)) : "");
  const isoOf = (value: unknown) => (typeof value === "string" ? value : "");
  const personStatusLabel = (item: Record<string, unknown>) => {
    if (section === "Hosts") {
      const status = String(item.status || "");
      return status === "new" ? (item.is_new ? "New today" : "Not a Host yet") : words(status);
    }
    const status = String(item.account_status || "active");
    return status === "archived" ? "Deleted" : words(status);
  };
  const presenceKey = (item: Record<string, unknown>) =>
    item.is_in_call === true
      ? "in-call"
      : item.call_status_unconfirmed === true
        ? "call-unconfirmed"
        : item.is_online === true
          ? "online"
          : "offline";
  const presenceText = (item: Record<string, unknown>) => {
    const key = presenceKey(item);
    if (key === "in-call") return "In a call";
    if (key === "call-unconfirmed") return "Call not verified";
    if (item.incoming_call === true) return "Incoming call";
    if (key === "online") return "Online";
    return item.last_seen_at ? `Active ${relativeTime(String(item.last_seen_at))}` : "Not seen yet";
  };
  const presenceCell = (item: Record<string, unknown>) => {
    const key = presenceKey(item);
    const text = presenceText(item);
    if (key === "offline" && item.incoming_call !== true) return <span className="muted">{text}</span>;
    const tone = key === "in-call" ? "info" : key === "online" ? "success" : "warning";
    return <span className={`pill pill--${tone} pill--soft`}>{text}</span>;
  };
  const presenceTableFilter: Filter = {
    key: "presence",
    label: "Any presence",
    options: [
      { value: "online", label: "Online now" },
      { value: "offline", label: "Offline" },
      { value: "in-call", label: "In a call" },
      { value: "call-unconfirmed", label: "Call not verified" },
    ],
    match: (item, value) => presenceKey(item) === value,
  };
  const personName = (item: Record<string, unknown>) =>
    String(profile(item).display_name || item.display_name || item.phone || "Unknown");
  const personPhone = (item: Record<string, unknown>) => String(item.phone || profile(item).phone || "");
  const personPhoto = (item: Record<string, unknown>) => {
    const application =
      item.application_profile && typeof item.application_profile === "object"
        ? (item.application_profile as Record<string, unknown>)
        : {};
    return application.photo_preview_url || application.photo || profile(item).avatar_url || item.avatar_url;
  };
  const personCell = (item: Record<string, unknown>, badges?: ReactNode) => (
    <span className="data-table__person">
      <span className="record-row__avatar">
        <Avatar name={personName(item)} src={personPhoto(item)} size={34} />
        {item.is_online === true && <span className="presence-dot" />}
      </span>
      <span>
        <strong>{personName(item)}</strong>
        <small>{personPhone(item)}</small>
        {badges}
      </span>
    </span>
  );
  const duplicateBadge = (item: Record<string, unknown>) =>
    duplicatesOf(item).length > 0 ? (
      <span
        className="pill pill--warning pill--soft"
        title={duplicatesOf(item).map((match) => `${match.name || match.phone} · ${match.reasons.join(", ")}`).join("\n")}
      >
        Possible duplicate
      </span>
    ) : null;
  const rowActions = (item: Record<string, unknown>) => (
    <div className="record-control-stack">
      {controls(item)}
      {extraControls(item)}
    </div>
  );
  const daysUntil = (value: unknown) => {
    const time = typeof value === "string" ? Date.parse(value) : NaN;
    return Number.isNaN(time) ? null : Math.ceil((time - Date.now()) / 86400000);
  };
  const staleTicket = (item: Record<string, unknown>) =>
    String(item.status) !== "resolved" &&
    Date.now() - Date.parse(String(item.updated_at || item.created_at || "")) > 86400000;
  const nameSort = (item: Record<string, unknown>) => personName(item).toLowerCase();
  const nameColumns = (label: string, badges: (item: Record<string, unknown>) => ReactNode): Column[] => [
    {
      key: "name", label, primary: true,
      render: (item) => personCell(item, badges(item)),
      sortValue: nameSort,
      exportValue: personName,
    },
    { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: personPhone },
  ];
  const statusTableFilter = (value: (item: Record<string, unknown>) => string, label: (status: string) => string): Filter => ({
    key: "status",
    label: "All statuses",
    options: optionsFrom(items, value, label),
    match: (item, chosen) => value(item) === chosen,
  });

  let tableView: ReactNode = null;
  if (section === "Payments")
    tableView = <PaymentsTable items={items} statusOf={paymentStatus} onOpen={setSelected} initialSearch={query} />;
  else if (section === "Hosts") {
    const payoutState = (item: Record<string, unknown>) => {
      const account = item.bank_account && typeof item.bank_account === "object" ? (item.bank_account as Record<string, unknown>) : null;
      const status = String(account?.status || "");
      return status === "verified" ? "verified" : status === "pending_verification" ? "check" : status === "rejected" ? "rejected" : "none";
    };
    const payoutLabel = { verified: "Verified", check: "Needs checking", rejected: "Rejected", none: "Not added" } as Record<string, string>;
    const callTypes = (item: Record<string, unknown>) => {
      const application = item.application_profile && typeof item.application_profile === "object" ? (item.application_profile as Record<string, unknown>) : {};
      return [application.audio !== false ? "Audio" : "", application.video === true ? "Video" : ""].filter(Boolean).join(" · ") || "—";
    };
    const hostStatus = (item: Record<string, unknown>) => String(item.status || "");
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.phone)}
        columns={[
          ...nameColumns("Host", duplicateBadge),
          {
            key: "status", label: "Status",
            render: (item) => <StatusPill status={hostStatus(item) === "new" ? "new" : hostStatus(item)} label={personStatusLabel(item)} />,
            sortValue: personStatusLabel,
            exportValue: personStatusLabel,
          },
          {
            key: "presence", label: "Presence",
            render: presenceCell,
            sortValue: (item) => isoOf(item.last_seen_at),
            sortFirst: "desc",
            exportValue: presenceText,
          },
          { key: "calls", label: "Calls", hideBelow: "lg", render: callTypes, exportValue: callTypes },
          {
            key: "payout", label: "Payout details", hideBelow: "lg",
            render: (item) => {
              const state = payoutState(item);
              return state === "none" ? <span className="muted">Not added</span> : <StatusPill status={state === "check" ? "pending" : state} label={payoutLabel[state]} />;
            },
            sortValue: (item) => payoutLabel[payoutState(item)],
            exportValue: (item) => payoutLabel[payoutState(item)],
          },
          {
            key: "city", label: "City", hideBelow: "lg",
            render: (item) => String(profile(item).city || "—"),
            sortValue: (item) => String(profile(item).city || "").toLowerCase(),
            exportValue: (item) => String(profile(item).city || ""),
          },
          {
            key: "joined", label: "Joined", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) => when(profile(item).created_at || item.submitted_at),
            sortValue: (item) => isoOf(profile(item).created_at || item.submitted_at),
            exportValue: (item) => when(profile(item).created_at || item.submitted_at),
          },
        ]}
        filters={[
          statusTableFilter(hostStatus, (status) => (status === "new" ? "Not a Host yet" : words(status))),
          presenceTableFilter,
          {
            key: "payout", label: "Any payout details",
            options: Object.entries(payoutLabel).map(([value, label]) => ({ value, label })),
            match: (item, value) => payoutState(item) === value,
          },
        ]}
        dateFilter={{ label: "Joined any time", value: (item) => profile(item).created_at || item.submitted_at }}
        searchText={(item) => [personName(item), personPhone(item), profile(item).username, profile(item).city, item.status].join(" ")}
        searchPlaceholder="Search name, phone, username or city"
        initialSearch={query}
        defaultSort={{ key: "joined", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        selection={{ selected: bulk, onChange: setBulk }}
        noun={["person", "people"]}
        exportName="hosts"
        summary={(rows) => {
          const toCheck = rows.filter((item) => payoutState(item) === "check").length;
          const waiting = rows.filter((item) => hostStatus(item) === "pending").length;
          return [
            { label: "Approved Hosts", value: count(rows.filter((item) => hostStatus(item) === "approved").length), note: `${count(rows.length)} people shown` },
            { label: "Online now", value: count(rows.filter((item) => item.is_online === true).length), tone: "success" },
            { label: "In a call", value: count(rows.filter((item) => item.is_in_call === true).length) },
            { label: "Waiting for review", value: count(waiting), tone: waiting ? "warning" : undefined },
            { label: "Not a Host yet", value: count(rows.filter((item) => hostStatus(item) === "new").length), note: "Signed up as women" },
            { label: "Payout details to check", value: count(toCheck), tone: toCheck ? "warning" : undefined },
          ];
        }}
      />
    );
  } else if (section === "Users") {
    const accountStatus = (item: Record<string, unknown>) => String(item.account_status || "active");
    const memberType = (item: Record<string, unknown>) => (item.is_host === true ? "Host" : "Member");
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.phone)}
        columns={[
          ...nameColumns("Member", (item) => (
            <>
              {typeof item.original_phone === "string" && item.original_phone && <small>Was {item.original_phone}</small>}
              {item.is_host === true && <span className="pill pill--info pill--soft">Host</span>}
              {duplicateBadge(item)}
            </>
          )),
          {
            key: "status", label: "Status",
            render: (item) => <StatusPill status={accountStatus(item)} label={personStatusLabel(item)} />,
            sortValue: personStatusLabel,
            exportValue: personStatusLabel,
          },
          {
            key: "presence", label: "Presence",
            render: presenceCell,
            sortValue: (item) => isoOf(item.last_seen_at),
            sortFirst: "desc",
            exportValue: presenceText,
          },
          {
            key: "type", label: "Type", hideBelow: "md",
            render: (item) => `${memberType(item)}${item.gender ? ` · ${String(item.gender)}` : ""}`,
            sortValue: memberType,
            exportValue: (item) => `${memberType(item)}${item.gender ? ` · ${String(item.gender)}` : ""}`,
          },
          {
            key: "city", label: "City", hideBelow: "lg",
            render: (item) => String(item.city || "—"),
            sortValue: (item) => String(item.city || "").toLowerCase(),
            exportValue: (item) => String(item.city || ""),
          },
          {
            key: "joined", label: "Joined", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) => when(item.created_at),
            sortValue: (item) => isoOf(item.created_at),
            exportValue: (item) => when(item.created_at),
          },
        ]}
        filters={[
          statusTableFilter(accountStatus, (status) => (status === "archived" ? "Deleted" : words(status))),
          {
            key: "type", label: "All members",
            options: [
              { value: "hosts", label: "Hosts" },
              { value: "members", label: "Members (not Hosts)" },
              { value: "male", label: "Male" },
              { value: "female", label: "Female" },
            ],
            match: (item, value) =>
              value === "hosts" ? item.is_host === true
                : value === "members" ? item.is_host !== true
                  : value === "male" ? item.gender === "Male"
                    : item.gender === "Female",
          },
          presenceTableFilter,
          {
            key: "duplicates", label: "Duplicates: any",
            options: [{ value: "yes", label: "Possible duplicates only" }],
            match: (item) => duplicatesOf(item).length > 0,
          },
        ]}
        dateFilter={{ label: "Joined any time", value: (item) => item.created_at }}
        searchText={(item) => [personName(item), personPhone(item), item.original_phone, item.username, item.city].join(" ")}
        searchPlaceholder="Search name, phone, username or city"
        initialSearch={query}
        defaultSort={{ key: "joined", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        selection={{ selected: bulk, onChange: setBulk }}
        noun={["member", "members"]}
        exportName="users"
        summary={(rows) => {
          const duplicates = rows.filter((item) => duplicatesOf(item).length > 0).length;
          return [
            { label: "Members", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Online now", value: count(rows.filter((item) => item.is_online === true).length), tone: "success" },
            { label: "In a call", value: count(rows.filter((item) => item.is_in_call === true).length) },
            { label: "Hosts", value: count(rows.filter((item) => item.is_host === true).length) },
            { label: "Inactive or deleted", value: count(rows.filter((item) => accountStatus(item) !== "active").length) },
            { label: "Possible duplicates", value: count(duplicates), tone: duplicates ? "warning" : undefined },
          ];
        }}
      />
    );
  } else if (section === "Support") {
    const ticketStatus = (item: Record<string, unknown>) => String(item.status || "");
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.id)}
        columns={[
          {
            key: "subject", label: "Request", primary: true,
            render: (item) => (
              <span className="data-table__stack">
                <strong>{String(item.subject || "No subject")}</strong>
                <small>{words(String(item.category || "other"))}</small>
              </span>
            ),
            sortValue: (item) => String(item.subject || "").toLowerCase(),
            exportValue: (item) => String(item.subject || ""),
          },
          {
            key: "member", label: "From",
            render: (item) => (
              <span className="data-table__stack">
                <span>{personName(item)}</span>
                <small>{personPhone(item)}</small>
              </span>
            ),
            sortValue: nameSort,
            exportValue: personName,
          },
          { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: personPhone },
          {
            key: "category", label: "Category", exportOnly: true,
            render: (item) => words(String(item.category || "other")),
            exportValue: (item) => words(String(item.category || "other")),
          },
          {
            key: "status", label: "Status",
            render: (item) => (
              <span className="data-table__stack">
                <StatusPill status={ticketStatus(item)} />
                {staleTicket(item) && <small className="text-warning">No update for over a day</small>}
              </span>
            ),
            sortValue: ticketStatus,
            exportValue: (item) => words(ticketStatus(item)),
          },
          {
            key: "opened", label: "Opened", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) => when(item.created_at),
            sortValue: (item) => isoOf(item.created_at),
            exportValue: (item) => when(item.created_at),
          },
          {
            key: "updated", label: "Last update", nowrap: true, sortFirst: "desc",
            render: (item) => (
              <span className="data-table__stack">
                <span>{relativeTime(item.updated_at || item.created_at) || "—"}</span>
                <small>{when(item.updated_at || item.created_at)}</small>
              </span>
            ),
            sortValue: (item) => isoOf(item.updated_at || item.created_at),
            exportValue: (item) => when(item.updated_at || item.created_at),
          },
          {
            key: "resolved", label: "Resolved", nowrap: true, hideBelow: "lg", sortFirst: "desc",
            render: (item) => when(item.resolved_at) || <span className="muted">—</span>,
            sortValue: (item) => isoOf(item.resolved_at),
            exportValue: (item) => when(item.resolved_at),
          },
        ]}
        filters={[
          statusTableFilter(ticketStatus, words),
          {
            key: "category", label: "All categories",
            options: optionsFrom(items, (item) => String(item.category || "other"), words),
            match: (item, value) => String(item.category || "other") === value,
          },
        ]}
        dateFilter={{ label: "Opened any time", value: (item) => item.created_at }}
        searchText={(item) => [item.subject, item.category, personName(item), personPhone(item)].join(" ")}
        searchPlaceholder="Search subject, name or phone"
        initialSearch={query}
        defaultSort={{ key: "updated", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        noun={["request", "requests"]}
        exportName="support"
        rowClassName={(item) => (staleTicket(item) ? "is-attention" : undefined)}
        summary={(rows) => {
          const stale = rows.filter(staleTicket).length;
          return [
            { label: "Requests", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Open", value: count(rows.filter((item) => ticketStatus(item) === "open").length), tone: rows.some((item) => ticketStatus(item) === "open") ? "warning" : undefined },
            { label: "In review", value: count(rows.filter((item) => ticketStatus(item) === "in_review").length) },
            { label: "Resolved", value: count(rows.filter((item) => ticketStatus(item) === "resolved").length), tone: "success" },
            { label: "No update for over a day", value: count(stale), tone: stale ? "danger" : undefined },
          ];
        }}
      />
    );
  } else if (section === "Account deletions") {
    const requestStatus = (item: Record<string, unknown>) => String(item.status || "pending");
    const open = (item: Record<string, unknown>) => ["pending", "processing"].includes(requestStatus(item));
    const dueSoon = (item: Record<string, unknown>) => {
      const days = daysUntil(item.scheduled_for);
      return open(item) && days !== null && days <= 3;
    };
    const deletionLabel = (status: string) => (status === "processing" ? "In review" : words(status));
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.phone) + String(item.requested_at)}
        columns={[
          {
            key: "name", label: "Member", primary: true,
            render: (item) =>
              personCell(
                item,
                item.original_phone && item.original_phone !== item.phone ? <small>Was {String(item.original_phone)}</small> : null,
              ),
            sortValue: nameSort,
            exportValue: personName,
          },
          { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: personPhone },
          {
            key: "reason", label: "Reason",
            render: (item) => (
              <span className="data-table__stack data-table__clip" title={String(item.details || "")}>
                <span>{words(String(item.reason || "Not given"))}</span>
                {item.details ? <small>{String(item.details)}</small> : null}
              </span>
            ),
            sortValue: (item) => String(item.reason || ""),
            exportValue: (item) => [item.reason, item.details].filter(Boolean).join(" — "),
          },
          {
            key: "status", label: "Status",
            render: (item) => <StatusPill status={requestStatus(item)} label={deletionLabel(requestStatus(item))} />,
            sortValue: requestStatus,
            exportValue: (item) => deletionLabel(requestStatus(item)),
          },
          {
            key: "requested", label: "Requested", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) => when(item.requested_at),
            sortValue: (item) => isoOf(item.requested_at),
            exportValue: (item) => when(item.requested_at),
          },
          {
            key: "scheduled", label: "Deletes on", nowrap: true,
            render: (item) => {
              const days = daysUntil(item.scheduled_for);
              return (
                <span className="data-table__stack">
                  <span>{when(item.scheduled_for) || "—"}</span>
                  {open(item) && days !== null && (
                    <small className={days <= 3 ? "text-warning" : undefined}>
                      {days <= 0 ? "Due now" : days === 1 ? "Tomorrow" : `In ${days} days`}
                    </small>
                  )}
                </span>
              );
            },
            sortValue: (item) => isoOf(item.scheduled_for),
            exportValue: (item) => when(item.scheduled_for),
          },
          {
            key: "reviewed", label: "Reviewed", hideBelow: "lg", sortFirst: "desc",
            render: (item) =>
              item.reviewed_at ? (
                <span className="data-table__stack data-table__clip" title={String(item.review_note || "")}>
                  <span>{when(item.reviewed_at)}</span>
                  {item.review_note ? <small>{String(item.review_note)}</small> : null}
                </span>
              ) : (
                <span className="muted">—</span>
              ),
            sortValue: (item) => isoOf(item.reviewed_at),
            exportValue: (item) => [when(item.reviewed_at), item.review_note].filter(Boolean).join(" — "),
          },
        ]}
        filters={[
          statusTableFilter(requestStatus, deletionLabel),
          {
            key: "reason", label: "All reasons",
            options: optionsFrom(items, (item) => String(item.reason || ""), words),
            match: (item, value) => String(item.reason || "") === value,
          },
        ]}
        dateFilter={{ label: "Requested any time", value: (item) => item.requested_at }}
        searchText={(item) => [personName(item), personPhone(item), item.original_phone, item.reason, item.details].join(" ")}
        searchPlaceholder="Search name, phone or reason"
        initialSearch={query}
        defaultSort={{ key: "requested", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        noun={["request", "requests"]}
        exportName="account-deletions"
        rowClassName={(item) => (dueSoon(item) ? "is-attention" : undefined)}
        summary={(rows) => {
          const soon = rows.filter(dueSoon).length;
          return [
            { label: "Requests", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Pending", value: count(rows.filter((item) => requestStatus(item) === "pending").length) },
            { label: "In review", value: count(rows.filter((item) => requestStatus(item) === "processing").length) },
            { label: "Due in 3 days", value: count(soon), tone: soon ? "danger" : undefined },
            { label: "Completed", value: count(rows.filter((item) => requestStatus(item) === "completed").length), tone: "success" },
            { label: "Cancelled", value: count(rows.filter((item) => requestStatus(item) === "cancelled").length) },
          ];
        }}
      />
    );
  }
  if (!tableView && section === "Payouts") {
    const payoutStatus = (item: Record<string, unknown>) => String(item.status || "");
    const payoutOpen = (item: Record<string, unknown>) => ["pending", "in_review", "processing"].includes(payoutStatus(item));
    const destination = (item: Record<string, unknown>) => {
      const snapshot = item.account_snapshot && typeof item.account_snapshot === "object" ? (item.account_snapshot as Record<string, unknown>) : null;
      const account = snapshot || (item.bank_account && typeof item.bank_account === "object" ? (item.bank_account as Record<string, unknown>) : {});
      const method = String(account.payout_method || (account.upi_id ? "upi" : "bank"));
      if (method === "upi") return { method: "UPI", text: String(account.upi_id || "UPI ID not recorded") };
      const number = String(account.account_number || "").replace(/\s/g, "");
      return {
        method: "Bank",
        text: `${number ? `A/c ••${number.slice(-4)}` : "Account not recorded"}${account.ifsc_code ? ` · ${String(account.ifsc_code)}` : ""}`,
      };
    };
    // Open requests first, earliest review deadline first; then closed ones, newest first.
    const priority = (item: Record<string, unknown>) =>
      payoutOpen(item)
        ? `0-${isoOf(item.review_due_at || item.created_at)}`
        : `1-${String(9999999999999 - (Date.parse(String(item.created_at || "")) || 0)).padStart(13, "0")}`;
    const dueText = (item: Record<string, unknown>) => {
      if (!payoutOpen(item) || !item.review_due_at) return "";
      const hours = Math.round((Date.parse(String(item.review_due_at)) - Date.now()) / 3600000);
      if (hours <= 0) return "Overdue";
      return hours < 24 ? `Due in ${hours} h` : `Due in ${Math.round(hours / 24)} days`;
    };
    const paise = (rows: Record<string, unknown>[]) => rupees(rows.reduce((sum, item) => sum + Number(item.amount_paise || 0), 0));
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.id)}
        columns={[
          {
            key: "host", label: "Host", primary: true,
            render: (item) => personCell({ ...item, phone: item.host_phone }),
            sortValue: nameSort,
            exportValue: personName,
          },
          { key: "phone", label: "Phone", exportOnly: true, render: () => null, exportValue: (item) => String(item.host_phone || "") },
          {
            key: "amount", label: "Amount", align: "right", nowrap: true, sortFirst: "desc",
            render: (item) => <strong>{rupees(item.amount_paise)}</strong>,
            sortValue: (item) => Number(item.amount_paise || 0),
            exportValue: (item) => Number(item.amount_paise || 0) / 100,
          },
          {
            key: "status", label: "Status",
            render: (item) => (
              <span className="data-table__stack">
                <StatusPill status={overduePayout(item) ? "overdue" : payoutStatus(item)} label={overduePayout(item) ? `Overdue · ${statusLabel(payoutStatus(item))}` : statusLabel(payoutStatus(item))} />
                {item.payout_reference ? <small>Ref {String(item.payout_reference)}</small> : null}
                {item.review_note && !payoutOpen(item) ? <small className="data-table__clip" title={String(item.review_note)}>{String(item.review_note)}</small> : null}
              </span>
            ),
            sortValue: (item) => statusLabel(payoutStatus(item)),
            exportValue: (item) => statusLabel(payoutStatus(item)),
          },
          {
            key: "review", label: "Review by", nowrap: true,
            render: (item) => (
              <span className="data-table__stack">
                <span>{payoutOpen(item) ? when(item.review_due_at) || "—" : <span className="muted">Closed</span>}</span>
                {dueText(item) && <small className={overduePayout(item) ? "text-danger" : "text-warning"}>{dueText(item)}</small>}
              </span>
            ),
            sortValue: priority,
            exportValue: (item) => when(item.review_due_at),
          },
          {
            key: "requested", label: "Requested", nowrap: true, hideBelow: "lg", sortFirst: "desc",
            render: (item) => when(item.created_at),
            sortValue: (item) => isoOf(item.created_at),
            exportValue: (item) => when(item.created_at),
          },
          {
            key: "destination", label: "Pay to", hideBelow: "lg", nowrap: true,
            render: (item) => (
              <span className="data-table__stack">
                <span>{destination(item).method}</span>
                <small>{destination(item).text}</small>
              </span>
            ),
            sortValue: (item) => destination(item).method,
            exportValue: (item) => `${destination(item).method} ${destination(item).text}`,
          },
          {
            key: "balance", label: "Host balance", align: "right", hideBelow: "lg", nowrap: true, sortFirst: "desc",
            render: (item) => (
              <span className="data-table__stack data-table__stack--end">
                <span>{rupees(item.available_earnings_paise)} available</span>
                <small>{rupees(item.total_withdrawn_paise)} paid so far</small>
              </span>
            ),
            sortValue: (item) => Number(item.available_earnings_paise || 0),
            exportValue: (item) => Number(item.available_earnings_paise || 0) / 100,
          },
          {
            key: "reference", label: "Payment reference", exportOnly: true,
            render: () => null,
            exportValue: (item) => String(item.payout_reference || ""),
          },
        ]}
        filters={[
          statusTableFilter(payoutStatus, statusLabel),
          {
            key: "method", label: "UPI and bank",
            options: [{ value: "UPI", label: "UPI" }, { value: "Bank", label: "Bank account" }],
            match: (item, value) => destination(item).method === value,
          },
          {
            key: "due", label: "Any deadline",
            options: [{ value: "overdue", label: "Overdue only" }, { value: "open", label: "Open requests" }],
            match: (item, value) => (value === "overdue" ? overduePayout(item) : payoutOpen(item)),
          },
        ]}
        dateFilter={{ label: "Requested any time", value: (item) => item.created_at }}
        searchText={(item) => [personName(item), item.host_phone, item.payout_reference, destination(item).text, Number(item.amount_paise || 0) / 100].join(" ")}
        searchPlaceholder="Search name, phone, UPI ID or payment reference"
        initialSearch={query}
        defaultSort={{ key: "review", dir: "asc" }}
        onOpen={setSelected}
        actions={rowActions}
        noun={["payout request", "payout requests"]}
        exportName="payouts"
        rowClassName={(item) => (overduePayout(item) ? "is-danger" : undefined)}
        summary={(rows) => {
          const open = rows.filter(payoutOpen);
          const overdue = rows.filter(overduePayout);
          const paid = rows.filter((item) => payoutStatus(item) === "completed");
          return [
            { label: "Requests", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Open", value: count(open.length), note: `${paise(open)} to pay`, tone: open.length ? "warning" : undefined },
            { label: "Overdue", value: count(overdue.length), note: overdue.length ? paise(overdue) : "None", tone: overdue.length ? "danger" : undefined },
            { label: "Paid", value: count(paid.length), note: paise(paid), tone: "success" },
            { label: "Rejected or failed", value: count(rows.filter((item) => ["rejected", "failed"].includes(payoutStatus(item))).length), note: "Earnings returned" },
          ];
        }}
      />
    );
  }
  if (!tableView && section === "Reports") {
    const reportStatus = (item: Record<string, unknown>) => String(item.status || "Open");
    const reportOpen = (item: Record<string, unknown>) => ["Open", "Under review"].includes(reportStatus(item));
    const reportStale = (item: Record<string, unknown>) =>
      reportOpen(item) && Date.now() - Date.parse(String(item.created_at || "")) > 86400000;
    const notesOf = (item: Record<string, unknown>) => (Array.isArray(item.moderation_notes) ? item.moderation_notes.length : 0);
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.id)}
        columns={[
          {
            key: "reported", label: "Reported member", primary: true,
            render: (item) => (
              <span className="data-table__person">
                <Avatar name={String(item.reported_user_name || "Member")} size={34} />
                <span>
                  <strong>{String(item.reported_user_name || "Unknown member")}</strong>
                  <small>{String(item.reported_user_id || "")}</small>
                </span>
              </span>
            ),
            sortValue: (item) => String(item.reported_user_name || "").toLowerCase(),
            exportValue: (item) => String(item.reported_user_name || ""),
          },
          { key: "reported_id", label: "Reported member ID", exportOnly: true, render: () => null, exportValue: (item) => String(item.reported_user_id || "") },
          {
            key: "reporter", label: "Reported by", hideBelow: "md",
            render: (item) => (
              <span className="data-table__stack">
                <span>{String(item.reporter_name || "Unknown")}</span>
                <small>{String(item.reporter_phone || "")}</small>
              </span>
            ),
            sortValue: (item) => String(item.reporter_name || "").toLowerCase(),
            exportValue: (item) => `${String(item.reporter_name || "")} ${String(item.reporter_phone || "")}`.trim(),
          },
          {
            key: "reason", label: "Reason",
            render: (item) => (
              <span className="data-table__stack data-table__clip" title={String(item.details || "")}>
                <span>{String(item.reason || "Not given")}</span>
                {item.details ? <small>{String(item.details)}</small> : null}
              </span>
            ),
            sortValue: (item) => String(item.reason || ""),
            exportValue: (item) => [item.reason, item.details].filter(Boolean).join(" — "),
          },
          {
            key: "status", label: "Status",
            render: (item) => (
              <span className="data-table__stack">
                <StatusPill status={reportStatus(item)} />
                {reportStale(item) && <small className="text-warning">Open for over a day</small>}
              </span>
            ),
            sortValue: reportStatus,
            exportValue: reportStatus,
          },
          {
            key: "created", label: "Reported", nowrap: true, sortFirst: "desc",
            render: (item) => (
              <span className="data-table__stack">
                <span>{relativeTime(item.created_at) || "—"}</span>
                <small>{when(item.created_at)}</small>
              </span>
            ),
            sortValue: (item) => isoOf(item.created_at),
            exportValue: (item) => when(item.created_at),
          },
          {
            key: "notes", label: "Decision and notes", hideBelow: "lg",
            render: (item) => (
              <span className="data-table__stack data-table__clip" title={String(item.resolution_note || "")}>
                <span>{item.resolution_note ? String(item.resolution_note) : <span className="muted">No decision yet</span>}</span>
                {notesOf(item) > 0 && <small>{notesOf(item)} internal {notesOf(item) === 1 ? "note" : "notes"}</small>}
              </span>
            ),
            exportValue: (item) => String(item.resolution_note || ""),
          },
        ]}
        filters={[
          statusTableFilter(reportStatus, (status) => status),
          {
            key: "reason", label: "All reasons",
            options: optionsFrom(items, (item) => String(item.reason || ""), (value) => value),
            match: (item, value) => String(item.reason || "") === value,
          },
        ]}
        dateFilter={{ label: "Reported any time", value: (item) => item.created_at }}
        searchText={(item) => [item.reported_user_name, item.reported_user_id, item.reporter_name, item.reporter_phone, item.reason, item.details].join(" ")}
        searchPlaceholder="Search names, phone, reason or details"
        initialSearch={query}
        defaultSort={{ key: "created", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        noun={["report", "reports"]}
        exportName="reports"
        rowClassName={(item) => (reportStale(item) ? "is-attention" : undefined)}
        summary={(rows) => {
          const stale = rows.filter(reportStale).length;
          return [
            { label: "Reports", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Open", value: count(rows.filter((item) => reportStatus(item) === "Open").length), tone: rows.some((item) => reportStatus(item) === "Open") ? "warning" : undefined },
            { label: "Under review", value: count(rows.filter((item) => reportStatus(item) === "Under review").length) },
            { label: "Resolved", value: count(rows.filter((item) => reportStatus(item) === "Resolved").length), tone: "success" },
            { label: "Rejected", value: count(rows.filter((item) => reportStatus(item) === "Rejected").length) },
            { label: "Open for over a day", value: count(stale), tone: stale ? "danger" : undefined },
          ];
        }}
      />
    );
  }
  if (!tableView && section === "Call history") {
    const callStatus = (item: Record<string, unknown>) => String(item.status || "unknown");
    const callStart = (item: Record<string, unknown>) => item.started_at || item.created_at;
    const callType = (item: Record<string, unknown>) => (String(item.call_type || "audio") === "video" ? "Video" : "Audio");
    const refunded = (item: Record<string, unknown>) => Number(item.refunded_coins) || 0;
    const sum = (rows: Record<string, unknown>[], key: string) => rows.reduce((total, item) => total + (Number(item[key]) || 0), 0);
    const party = (name: unknown, number: unknown, fallback: string) => (
      <span className="data-table__stack">
        <strong>{String(name || number || fallback)}</strong>
        <small>{String(number || "")}</small>
      </span>
    );
    tableView = (
      <DataTable
        rows={items}
        rowKey={(item) => String(item.id)}
        columns={[
          {
            key: "call", label: "Caller → Host", primary: true,
            render: (item) => (
              <span className="data-table__call">
                {party(item.caller_name, item.caller_phone, "Unknown caller")}
                <span className="data-table__arrow" aria-label="called">→</span>
                {party(item.host_name, item.host_phone, "Unknown Host")}
              </span>
            ),
            sortValue: (item) => String(item.caller_name || item.caller_phone || "").toLowerCase(),
            exportValue: (item) => String(item.caller_name || ""),
          },
          { key: "caller_phone", label: "Caller phone", exportOnly: true, render: () => null, exportValue: (item) => String(item.caller_phone || "") },
          { key: "host", label: "Host", exportOnly: true, render: () => null, exportValue: (item) => String(item.host_name || "") },
          { key: "host_phone", label: "Host phone", exportOnly: true, render: () => null, exportValue: (item) => String(item.host_phone || "") },
          {
            key: "type", label: "Type",
            render: (item) => <span className={`pill pill--${callType(item) === "Video" ? "info" : "pending"} pill--soft`}>{callType(item)}</span>,
            sortValue: callType,
            exportValue: callType,
          },
          {
            key: "status", label: "Status",
            render: (item) => (
              <span className="data-table__stack">
                <StatusPill status={callStatus(item)} label={statusLabel(callStatus(item))} />
              </span>
            ),
            sortValue: (item) => statusLabel(callStatus(item)),
            exportValue: (item) => statusLabel(callStatus(item)),
          },
          {
            key: "started", label: "Started", nowrap: true, sortFirst: "desc",
            render: (item) => when(callStart(item)),
            sortValue: (item) => isoOf(callStart(item)),
            exportValue: (item) => when(callStart(item)),
          },
          {
            key: "duration", label: "Duration", align: "right", nowrap: true, sortFirst: "desc",
            render: (item) =>
              callStatus(item) === "connected" ? (
                <span className="pill pill--info pill--soft">Live</span>
              ) : Number(item.duration_seconds || 0) > 0 ? (
                clockDuration(item.duration_seconds)
              ) : (
                <span className="muted">—</span>
              ),
            sortValue: (item) => Number(item.duration_seconds || 0),
            exportValue: (item) => Number(item.duration_seconds || 0),
          },
          {
            key: "coins", label: "Coins spent", align: "right", sortFirst: "desc",
            render: (item) => count(item.coins_spent),
            sortValue: (item) => Number(item.coins_spent || 0),
            exportValue: (item) => Number(item.coins_spent || 0),
          },
          {
            key: "earnings", label: "Host earnings", align: "right", nowrap: true, hideBelow: "md", sortFirst: "desc",
            render: (item) => rupees(item.host_earnings_paise),
            sortValue: (item) => Number(item.host_earnings_paise || 0),
            exportValue: (item) => Number(item.host_earnings_paise || 0) / 100,
          },
          {
            key: "ended", label: "Ended", nowrap: true, hideBelow: "lg", sortFirst: "desc",
            render: (item) => when(item.ended_at) || <span className="muted">—</span>,
            sortValue: (item) => isoOf(item.ended_at),
            exportValue: (item) => when(item.ended_at),
          },
          { key: "refunded", label: "Refunded coins", exportOnly: true, render: () => null, exportValue: refunded },
        ]}
        filters={[
          statusTableFilter(callStatus, statusLabel),
          {
            key: "type", label: "Audio and video",
            options: [{ value: "Audio", label: "Audio calls" }, { value: "Video", label: "Video calls" }],
            match: (item, value) => callType(item) === value,
          },
          {
            key: "billing", label: "Any billing",
            options: [
              { value: "charged", label: "Coins spent" },
              { value: "free", label: "No coins spent" },
              { value: "refunded", label: "Refunded" },
            ],
            match: (item, value) =>
              value === "refunded" ? refunded(item) > 0 : value === "charged" ? Number(item.coins_spent || 0) > 0 : Number(item.coins_spent || 0) === 0,
          },
        ]}
        dateFilter={{ label: "Any date", value: callStart }}
        searchText={(item) => [item.caller_name, item.caller_phone, item.host_name, item.host_phone, item.id].join(" ")}
        searchPlaceholder="Search caller, Host or phone"
        initialSearch={query}
        defaultSort={{ key: "started", dir: "desc" }}
        onOpen={setSelected}
        actions={rowActions}
        noun={["call", "calls"]}
        exportName="call-history"
        summary={(rows) => {
          const talked = rows.filter((item) => Number(item.duration_seconds || 0) > 0);
          const refundedRows = rows.filter((item) => refunded(item) > 0);
          return [
            { label: "Calls", value: count(rows.length), note: `of ${count(items.length)} loaded` },
            { label: "Connected", value: count(talked.length), note: `${count(rows.filter((item) => callType(item) === "Video").length)} video · ${count(rows.filter((item) => callType(item) === "Audio").length)} audio` },
            { label: "Talk time", value: formatTalkDuration(sum(rows, "duration_seconds")), note: talked.length ? `Average ${clockDuration(sum(talked, "duration_seconds") / talked.length)}` : "No connected calls" },
            { label: "Coins spent", value: count(sum(rows, "coins_spent")) },
            { label: "Host earnings", value: rupees(sum(rows, "host_earnings_paise")), tone: "success" },
            { label: "Refunded", value: count(refundedRows.length), note: refundedRows.length ? `${count(refundedRows.reduce((total, item) => total + refunded(item), 0))} coins` : "None" },
          ];
        }}
        footer={
          callHistoryHasMore ? (
            <button className="btn btn--ghost btn--sm" onClick={() => void load(false, true)} disabled={refreshing}>
              {refreshing ? "Loading…" : "Load older calls"}
            </button>
          ) : (
            <small className="muted">All calls are loaded.</small>
          )
        }
      />
    );
  }
  const exportRows = (only?: Record<string, unknown>[]) => {
    const values = (only ?? filteredRows).map((item) => ({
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
        ).then((saved) => {
          if (!saved) return;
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
        ).then((saved) => {
          if (!saved) return;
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
    ).then((saved) => {
      if (saved) setPayoutAction(null);
    });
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
            try {
              await adminRequest(session, "assist_host_onboarding", payload);
              setHostAssistTarget(null);
              await load();
              toast.success(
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
      {phoneMoveTarget && (
        <PhoneMoveModal
          item={phoneMoveTarget}
          saving={saving === String(phoneMoveTarget.phone || "")}
          onClose={() => setPhoneMoveTarget(null)}
          onSave={async (newPhone, reason) => {
            setSaving(String(phoneMoveTarget.phone || ""));
            try {
              const result = await adminRequest(session, "move_account_phone", {
                phone: phoneMoveTarget.phone,
                new_phone: newPhone,
                reason,
              });
              setPhoneMoveTarget(null);
              setSelected(null);
              await load();
              toast.success(`Account moved to ${String(result.new_phone || newPhone)}. They can now sign in with the new number.`);
            } finally {
              setSaving(null);
            }
          }}
        />
      )}
      {refundTarget && (
        <RefundModal
          item={refundTarget}
          saving={saving === String(refundTarget.id || "")}
          onClose={() => setRefundTarget(null)}
          onSave={async (coins, reason) => {
            setSaving(String(refundTarget.id || ""));
            try {
              const result = await adminRequest(session, "refund_call", { call_id: refundTarget.id, coins, reason });
              setRefundTarget(null);
              setSelected(null);
              await load();
              toast.success(`Refunded ${coins} coins. The member's new balance is ${Number(result.new_balance) || 0} coins.`);
            } finally {
              setSaving(null);
            }
          }}
        />
      )}
      {memberEditTarget && (
        <MemberEditModal
          item={memberEditTarget}
          saving={saving === String(memberEditTarget.phone || "")}
          onClose={() => setMemberEditTarget(null)}
          onSave={async (payload) => {
            setSaving(String(memberEditTarget.phone || ""));
            try {
              const result = await adminRequest(session, "update_member_details", payload);
              setMemberEditTarget(null);
              setSelected(null);
              await load();
              toast.success(
                result.gender_changed === true
                  ? "Member details updated. They will see the change the next time they open the app."
                  : "Member details updated.",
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
            try {
              const result = await adminMultipartRequest(session, "update_host_details", submission);
              setHostEditTarget(null);
              await load();
              toast.success(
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
            try {
              const result = await adminMultipartRequest(session, "create_instagram_host", submission);
              await load();
              const saveMessage =
                submission.payload.approve === true
                  ? "Instagram Host profile created and approved."
                  : "Instagram Host profile created for review.";
              toast.success(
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
        <div className="workspace-heading">
          <p className="workspace-heading__text">
            {section === "Payouts"
              ? overdueCount
                ? <><b className="text-danger">{overdueCount} overdue</b> · open requests are listed oldest first.</>
                : "Open requests are listed oldest first so none miss the review target."
              : section === "Call history"
                ? "Coins and Host earnings come from the billing ledgers. Load older calls to search further back."
                : section === "Users" || section === "Hosts"
                  ? "Online status refreshes every 30 seconds. A call shows as live only when both people sent a heartbeat in the last 5 minutes."
                  : section === "Payments"
                    ? "Captured means Cashfree confirmed the payment. Wallet credit is tracked separately; only captured payments can be credited here."
                    : "Live records from the Aasai Talk database."}
          </p>
          <div className="workspace-heading-actions">
            <small aria-live="polite" className="updated-at">
              {refreshing
                ? "Refreshing…"
                : lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
                  : ""}
            </small>
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => void load()}
              disabled={loading || refreshing}
              aria-label="Refresh"
            >
              <Icon name="refresh" size={15} />
              <span className="hide-sm">Refresh</span>
            </button>
            {!tableSection && (
            <button
              className="btn btn--ghost btn--sm"
              onClick={() => exportRows()}
              disabled={loading || !filteredRows.length}
            >
              <Icon name="download" size={15} />
              <span className="hide-sm">{section === "Call history" ? "Export loaded" : "Export CSV"}</span>
            </button>
            )}
            {section === "Hosts" && canCreateHost && (
              <button
                className="btn btn--primary btn--sm"
                onClick={() => setCreatingInstagramHost(true)}
                disabled={saving !== null}
              >
                <Icon name="plus" size={15} /> New Instagram Host
              </button>
            )}
          </div>
        </div>
        {!tableSection && (
        <div className="workspace-tools">
          <label className="tool-search">
            <Icon name="search" size={16} />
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
              <option value="all">Any presence</option>
              <option value="online">Online now</option>
              <option value="offline">Offline</option>
              <option value="in-call">In a call</option>
              <option value="call-unconfirmed">Call not verified</option>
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
            aria-label="Filter by status"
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
            aria-label="Sort order"
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as "newest" | "oldest")
            }
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
          <small className="record-count">
            {section === "Call history"
              ? `${count(items.length)} calls loaded`
              : `${count(filteredRows.length)} ${filteredRows.length === 1 ? "record" : "records"}`}
          </small>
        </div>
        )}
        {error && (
          <p className="inline-alert" role="alert">
            <Icon name="alert" size={16} /> {error}
            <button className="btn btn--ghost btn--sm" onClick={() => void load()}>
              Try again
            </button>
          </p>
        )}
        {noteTarget && (
          <section className="case-composer">
            <div className="case-composer__head">
              <strong>
                {section === "Support"
                  ? supportResolve
                    ? "Reply and resolve"
                    : "Reply to member"
                  : "Add internal note"}
              </strong>
              <span>{title(noteTarget)}</span>
            </div>
            <textarea
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder={
                section === "Support"
                  ? "Write your reply. The member sees it in the app."
                  : "Write a clear internal note for the moderation timeline…"
              }
              maxLength={2000}
              autoFocus
            />
            <div className="case-composer__actions">
              <button
                className="btn btn--ghost"
                onClick={() => {
                  setNoteTarget(null);
                  setNoteDraft("");
                }}
                disabled={saving !== null}
              >
                Cancel
              </button>
              <button
                className="btn btn--primary"
                onClick={saveNote}
                disabled={!noteDraft.trim() || saving !== null}
              >
                {saving
                  ? "Saving…"
                  : section === "Support"
                    ? supportResolve
                      ? "Send and resolve"
                      : "Send reply"
                    : "Save note"}
              </button>
            </div>
          </section>
        )}
        {loading ? (
          <PortalLoader label={`Loading ${section.toLowerCase()}`} />
        ) : (
          <>
          {(section === "Hosts" || section === "Users") && bulk.size > 0 && (() => {
            const chosen = items.filter((item) => bulk.has(String(item.phone || "")));
            const approved = chosen.filter((item) => item.status === "approved");
            const inactive = chosen.filter((item) => item.status === "inactive");
            const activeUsers = chosen.filter((item) => String(item.account_status || "active") === "active" && !item.is_host);
            const inactiveUsers = chosen.filter((item) => item.account_status === "inactive");
            const noun = section === "Hosts" ? "Host" : "user";
            const runBulk = async (label: string, targets: Record<string, unknown>[], status: string) => {
              const answer = await confirm({
                title: `${label} ${targets.length} ${noun}${targets.length === 1 ? "" : "s"}?`,
                message: section === "Users"
                  ? status === "inactive"
                    ? "They are signed out of the app and cannot use it until you activate them again."
                    : "They can sign in and use the app again."
                  : status === "inactive"
                    ? "They are hidden from members and cannot receive calls until you activate them again."
                    : "They can be seen by members and receive calls again.",
                confirmLabel: label,
                tone: status === "inactive" ? "danger" : undefined,
              });
              if (!answer.confirmed) return;
              setBulkBusy(true);
              let failed = 0;
              for (const target of targets) {
                try {
                  if (section === "Users") await adminRequest(session, "set_user_status", { phone: target.phone, status });
                  else await adminRequest(session, "review_host", { id: String(target.id || target.phone || ""), status });
                } catch {
                  failed += 1;
                }
              }
              setBulkBusy(false);
              setBulk(new Set());
              await load();
              if (failed) toast.error(`${targets.length - failed} done, ${failed} could not be changed.`);
              else toast.success(`${targets.length} ${noun}${targets.length === 1 ? "" : "s"} updated.`);
            };
            return (
              <div className="bulk-bar" role="region" aria-label="Bulk actions">
                <strong>{bulk.size} selected</strong>
                {section === "Hosts" && approved.length > 0 && (
                  <button disabled={bulkBusy} onClick={() => void runBulk("Make inactive", approved, "inactive")}>
                    Make {approved.length} inactive
                  </button>
                )}
                {section === "Hosts" && inactive.length > 0 && (
                  <button disabled={bulkBusy} onClick={() => void runBulk("Activate", inactive, "approved")}>
                    Activate {inactive.length}
                  </button>
                )}
                {section === "Users" && activeUsers.length > 0 && (
                  <button disabled={bulkBusy} onClick={() => void runBulk("Make inactive", activeUsers, "inactive")}>
                    Make {activeUsers.length} inactive
                  </button>
                )}
                {section === "Users" && inactiveUsers.length > 0 && (
                  <button disabled={bulkBusy} onClick={() => void runBulk("Activate", inactiveUsers, "active")}>
                    Activate {inactiveUsers.length}
                  </button>
                )}
                <button disabled={bulkBusy} onClick={() => exportRows(chosen)}>Export selected</button>
                <button disabled={bulkBusy} className="btn--ghost" onClick={() => setBulk(new Set())}>Clear</button>
              </div>
            );
          })()}
          {tableView ? (
            tableView
          ) : (
          <div className="live-list">
            {rows.map((item) => {
              const rowStatus = String(item.status || item.account_status || "active");
              const overdue = overduePayout(item);
              const showPeople = section === "Hosts" || section === "Users";
              const avatarSrc =
                profile(item).avatar_url ||
                item.avatar_url ||
                (item.application_profile && typeof item.application_profile === "object"
                  ? (item.application_profile as Record<string, unknown>).photo_preview_url
                  : "");
              return (
                <article
                  key={String(item.id || item.phone)}
                  className={[
                    "record-row",
                    section === "Hosts" && item.status === "archived" ? "is-deleted" : "",
                    section === "Hosts" && item.status === "inactive" ? "is-inactive" : "",
                    overdue ? "is-overdue" : "",
                    bulk.has(String(item.phone || "")) ? "is-selected" : "",
                  ].join(" ")}
                >
                  {(section === "Hosts" || section === "Users") && item.phone ? (
                    <input
                      type="checkbox"
                      className="record-row__check"
                      aria-label={`Select ${title(item)}`}
                      checked={bulk.has(String(item.phone))}
                      onChange={(event) =>
                        setBulk((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(String(item.phone));
                          else next.delete(String(item.phone));
                          return next;
                        })
                      }
                    />
                  ) : null}
                  <button
                    className="record-row__main"
                    onClick={() => setSelected(item)}
                    aria-label={`Open details for ${title(item)}`}
                  >
                    {section !== "Audit log" && (
                      <span className="record-row__avatar">
                        <Avatar name={title(item)} src={avatarSrc} size={40} />
                        {showPeople && item.is_online === true && <span className="presence-dot" />}
                      </span>
                    )}
                    <span className="record-row__body">
                      <span className="member-title-line">
                        <strong>{title(item)}</strong>
                        <StatusPill
                          status={overdue ? "overdue" : rowStatus}
                          label={
                            overdue
                              ? "Overdue"
                              : section === "Users" && rowStatus === "archived"
                                ? "Deleted"
                                : section === "Hosts" && rowStatus === "new"
                                  ? item.is_new ? "New today" : "Not a Host yet"
                                  : statusLabel(rowStatus)
                          }
                        />
                        {(section === "Hosts" || section === "Users") && duplicatesOf(item).length > 0 && (
                          <span
                            className="pill pill--warning pill--soft"
                            title={duplicatesOf(item).map((match) => `${match.name || match.phone} · ${match.reasons.join(", ")}`).join("\n")}
                          >
                            Possible duplicate
                          </span>
                        )}
                        {showPeople && item.is_online === true && (
                          <span className="pill pill--success pill--soft">Online</span>
                        )}
                        {showPeople &&
                          (item.is_in_call === true ||
                            item.call_status_unconfirmed === true ||
                            item.incoming_call === true) && (
                            <span
                              className={`pill ${item.is_in_call === true ? "pill--info" : "pill--warning"} pill--soft`}
                            >
                              {item.is_in_call === true
                                ? "In call"
                                : item.call_status_unconfirmed === true
                                  ? "Call not verified"
                                  : "Incoming call"}
                            </span>
                          )}
                      </span>
                      <span className="record-row__meta">
                        {section === "Call history" ||
                        section === "Support"
                          ? detail(item)
                          : section === "Payouts"
                            ? `${rupees(item.amount_paise)} · available ${rupees(item.available_earnings_paise)}`
                            : String(
                                profile(item).phone ||
                                  item.phone ||
                                  item.host_phone ||
                                  item.entity_type ||
                                  "",
                              )}
                      </span>
                      <small>
                        {showPeople && typeof item.last_seen_at === "string"
                          ? `Active ${relativeTime(item.last_seen_at)} · `
                          : ""}
                        {date(item)}
                      </small>
                    </span>
                    <Icon name="chevron" size={16} />
                  </button>
                  <div className="record-control-stack">
                    {controls(item)}
                    {extraControls(item)}
                  </div>
                </article>
              );
            })}
            {!rows.length && (
              <div className="admin-empty">
                <Icon name="search" size={22} />
                <strong>No records found</strong>
                <span>
                  {allQuery || statusFilter !== "all" || dateFrom || dateTo
                    ? "Try a different search or clear the filters."
                    : "New records will appear here."}
                </span>
              </div>
            )}
          </div>
          )}
          </>
        )}
        {!loading && !tableSection &&
          (pages > 1 || (section === "Call history" && callHistoryHasMore)) && (
          <div className="list-pagination">
            <button
              className="btn btn--ghost btn--sm"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {pages}
            </span>
            <button
              className="btn btn--ghost btn--sm"
              disabled={page === pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </button>
            {section === "Call history" &&
              callHistoryHasMore && (
                <button
                  className="btn btn--ghost btn--sm"
                  onClick={() => void load(false, true)}
                  disabled={refreshing}
                >
                  {refreshing ? "Loading…" : "Load older calls"}
                </button>
              )}
          </div>
        )}
      </div>
      {selected && (
        <div className="drawer-backdrop" onMouseDown={() => setSelected(null)}>
          <aside
            className="record-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`Details for ${title(selected)}`}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header>
              <div className="drawer-title">
                {section !== "Audit log" && (
                  <Avatar
                    name={title(selected)}
                    src={profile(selected).avatar_url || selected.avatar_url}
                    size={48}
                  />
                )}
                <div>
                  <p className="eyebrow">{section}</p>
                  <h2>{title(selected)}</h2>
                  <StatusPill
                    status={String(selected.status || selected.account_status || "active")}
                    label={statusLabel(String(selected.status || selected.account_status || "active"))}
                  />
                </div>
              </div>
              <button
                className="drawer-close"
                onClick={() => setSelected(null)}
                aria-label="Close details"
              >
                <Icon name="close" />
              </button>
            </header>
            {(section === "Hosts" || section === "Users") && duplicatesOf(selected).length > 0 && (
              <section className="member-activity duplicate-hosts">
                <h3 className="detail-group">Possible duplicate accounts</h3>
                <p className="inline-alert inline-alert--warning">
                  These accounts look like the same person. Compare them before you restore one or delete one permanently.
                </p>
                <ul className="duplicate-list">
                  {duplicatesOf(selected).map((match) => {
                    const other = items.find((entry) => String(entry.phone) === match.phone);
                    const label =
                      match.status === "archived"
                        ? "Deleted"
                        : match.status === "new"
                          ? "Not a Host yet"
                          : match.status === "member"
                            ? "Member"
                            : statusLabel(match.status);
                    return (
                      <li key={match.phone}>
                        <div>
                          <strong>{match.name || "No name"}</strong>
                          <span>{match.phone}</span>
                          <span className="duplicate-reasons">{match.reasons.join(" · ")}</span>
                        </div>
                        <StatusPill status={match.status} label={label} />
                        {other && (
                          <button type="button" onClick={() => setSelected(other)}>
                            Open
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            <RecordDetails section={section} item={selected} open />
            {(section === "Users" || section === "Hosts") &&
              /^\+\d{8,15}$/.test(String(selected.phone || "")) && (
                <MemberActivity session={session} phone={String(selected.phone)} />
              )}
            {(() => {
              // Use the freshest copy of the record so actions reflect its status.
              const latest =
                items.find(
                  (item) =>
                    String(item.id || item.phone) ===
                    String(selected.id || selected.phone),
                ) || selected;
              const main = controls(latest);
              const extra = extraControls(latest);
              const documents =
                section === "Hosts" &&
                (hasDocument(latest, "aadhaar") || hasDocument(latest, "pan"));
              if (!main && !extra && !documents) return null;
              return (
                <footer className="drawer-actions">
                  {documents && (
                    <div className="record-actions">
                      <button
                        onClick={() => void viewDocument(latest, "aadhaar")}
                        disabled={saving === String(latest.id) || !hasDocument(latest, "aadhaar")}
                      >
                        <Icon name="doc" size={15} /> Aadhaar
                      </button>
                      <button
                        onClick={() => void viewDocument(latest, "pan")}
                        disabled={saving === String(latest.id) || !hasDocument(latest, "pan")}
                      >
                        <Icon name="doc" size={15} /> PAN
                      </button>
                    </div>
                  )}
                  {main}
                  {extra}
                </footer>
              );
            })()}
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
  // Each rule matches the server. The first unmet one is shown under the
  // form, so it is always clear why Save is not available.
  const problems = [
    name.trim().length < 2 || name.trim().length > 50 ? "Enter a display name between 2 and 50 characters." : "",
    !/^[A-Za-z0-9_]{3,20}$/.test(username.trim()) ? "Use a 3–20 character username with letters, numbers, or underscores." : "",
    !isAdultHostDateOfBirth(dateOfBirth) ? "Enter a valid date of birth. The Host must be 18 or older." : "",
    city.trim().length < 2 || city.trim().length > 80 ? "Enter a city between 2 and 80 characters." : "",
    bio.trim().length > 500 ? "Keep the bio to 500 characters or fewer." : "",
    languages.length < 1 || languages.length > 4 ? "Choose 1 to 4 languages." : "",
    interests.length < 1 || interests.length > 6 ? "Choose 1 to 6 interests." : "",
    !audio && !video ? "Enable audio calls, video calls, or both." : "",
    (acceptingAudioCalls && !audio) || (acceptingVideoCalls && !video) ? "A Host can only accept call types that are enabled." : "",
    !profile.avatar_url && !photo ? "Add a profile photo." : "",
    photo && !isValidHostUpload(photo, hostPhotoTypes, 5 * 1024 * 1024) ? "Choose a JPG, PNG, or WEBP photo smaller than 5 MB." : "",
    photo && !photoAttested ? "Confirm you reviewed the new photo." : "",
    aadhaarFile && !isValidHostUpload(aadhaarFile, hostDocumentTypes, 10 * 1024 * 1024) ? "Choose an Aadhaar image or PDF smaller than 10 MB." : "",
    panFile && !isValidHostUpload(panFile, hostDocumentTypes, 10 * 1024 * 1024) ? "Choose a PAN image or PDF smaller than 10 MB." : "",
    (pan || panFile) && !(/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan) && !!panFile) ? "To replace the PAN, enter a valid PAN number and choose its document." : "",
    (aadhaar || aadhaarFile) && !(/^\d{12}$/.test(aadhaar) && !!aadhaarFile) ? "To replace the Aadhaar, enter the 12-digit number and choose its document." : "",
    identityReviewRequired && !identityAttested ? "Confirm you reviewed the identity details and documents." : "",
    !payoutValid ? "Check the payout details: method, account holder name, and a valid UPI ID or bank account and IFSC." : "",
    newPhone.trim() && !/^\+91\d{10}$/.test(newPhone.trim()) ? "Enter the new phone number as +91 followed by 10 digits." : "",
  ].filter(Boolean);
  const ready = problems.length === 0;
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
            <label className="auth-field"><span>Bio</span><textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={3} maxLength={500} /></label>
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
          {!saveError && problems.length > 0 && <p className="login-message" role="status">{problems[0]}</p>}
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

function PhoneMoveModal({
  item,
  saving,
  onClose,
  onSave,
}: {
  item: Record<string, unknown>;
  saving: boolean;
  onClose: () => void;
  onSave: (newPhone: string, reason: string) => Promise<void>;
}) {
  const [newPhone, setNewPhone] = useState("");
  const [reason, setReason] = useState("");
  const [checked, setChecked] = useState(false);
  const [saveError, setSaveError] = useState("");
  const digits = newPhone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const current = String(item.phone || "");
  const problems = [
    !/^[6-9]\d{9}$/.test(digits) ? "Enter the new 10-digit mobile number." : "",
    `+91${digits}` === current ? "The new number is the same as the current number." : "",
    reason.trim().length < 5 ? "Write how you checked this person (at least 5 characters)." : "",
    !checked ? "Confirm that you checked this person." : "",
  ].filter(Boolean);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (problems.length || saving) return;
    setSaveError("");
    try {
      await onSave(`+91${digits}`, reason.trim());
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Unable to move this account.");
    }
  };
  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={() => { if (!saving) onClose(); }}>
      <section
        className="record-drawer instagram-host-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Change phone number"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">CHANGE PHONE NUMBER</p>
            <h2>{String(item.display_name || current || "Account")}</h2>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="Close" disabled={saving}>×</button>
        </header>
        <form className="detail-card assisted-host-onboarding" onSubmit={(event) => void submit(event)}>
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>
              Use this when someone has a new number and cannot sign in with the old one ({current}).
              Their coins, earnings, calls, chats and profile move to the new number. Every phone signed in
              with the old number is signed out. Only do this after you have checked it is really them, for example
              their name, date of birth and a recent recharge or call. This is recorded in the audit log.
            </p>
          </div>
          <section className="host-onboarding-section">
            <div className="host-onboarding-grid">
              <label className="auth-field">
                <span>New mobile number</span>
                <input inputMode="numeric" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} placeholder="10-digit number" maxLength={14} required />
              </label>
              <label className="auth-field">
                <span>How you checked this person</span>
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} rows={3} placeholder="For example: support ticket, confirmed name, date of birth and last recharge of 200 coins" required />
              </label>
              <label className="payout-confirm-check"><input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />I have checked that this person owns this account.</label>
            </div>
          </section>
          {(saveError || problems.length > 0) && <p className="inline-alert">{saveError || problems[0]}</p>}
          <div className="record-actions">
            <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="host-action host-action--primary" disabled={saving || problems.length > 0}>
              {saving ? "Moving…" : "Move account"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function RefundModal({
  item,
  saving,
  onClose,
  onSave,
}: {
  item: Record<string, unknown>;
  saving: boolean;
  onClose: () => void;
  onSave: (coins: number, reason: string) => Promise<void>;
}) {
  const spent = Number(item.coins_spent) || 0;
  const [coins, setCoins] = useState(String(spent));
  const [reason, setReason] = useState("");
  const [saveError, setSaveError] = useState("");
  const amount = Number(coins);
  const problems = [
    !Number.isInteger(amount) || amount < 1 ? "Enter a whole number of coins." : "",
    amount > spent ? `You can refund at most ${spent} coins for this call.` : "",
    reason.trim().length < 5 ? "Give a reason for the refund (at least 5 characters)." : "",
  ].filter(Boolean);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (problems.length || saving) return;
    setSaveError("");
    try {
      await onSave(amount, reason.trim());
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Unable to refund this call.");
    }
  };
  const minutes = Math.ceil((Number(item.duration_seconds) || 0) / 60);
  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={() => { if (!saving) onClose(); }}>
      <section
        className="record-drawer instagram-host-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Refund coins"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">REFUND COINS</p>
            <h2>{String(item.caller_name || item.caller_phone || "Member")}</h2>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="Close" disabled={saving}>×</button>
        </header>
        <form className="detail-card assisted-host-onboarding" onSubmit={(event) => void submit(event)}>
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>
              {String(item.call_type || "audio") === "video" ? "Video" : "Audio"} call with {String(item.host_name || item.host_phone || "a Host")}
              {minutes ? ` · ${minutes} min` : ""} · {spent} coins spent. The coins go back to the member's wallet straight away.
              The Host's earnings are not changed. A call can be refunded only once, and the refund is recorded in the audit log.
            </p>
          </div>
          <section className="host-onboarding-section">
            <div className="host-onboarding-grid">
              <label className="auth-field">
                <span>Coins to refund (max {spent})</span>
                <input type="number" min={1} max={spent} step={1} value={coins} onChange={(event) => setCoins(event.target.value)} required />
              </label>
              <label className="auth-field">
                <span>Reason</span>
                <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={3} placeholder="For example: call dropped after 10 seconds" required />
              </label>
            </div>
          </section>
          {(saveError || problems.length > 0) && <p className="inline-alert">{saveError || problems[0]}</p>}
          <div className="record-actions">
            <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="host-action host-action--primary" disabled={saving || problems.length > 0}>
              {saving ? "Refunding…" : `Refund ${Number.isInteger(amount) && amount > 0 ? amount : ""} coins`}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function MemberEditModal({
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
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
  const originalGender = item.gender === "Female" ? "Female" : item.gender === "Male" ? "Male" : "";
  const [name, setName] = useState(String(item.display_name || ""));
  const [username, setUsername] = useState(String(item.username || ""));
  const [gender, setGender] = useState(originalGender);
  const [dateOfBirth, setDateOfBirth] = useState(String(item.date_of_birth || ""));
  const [city, setCity] = useState(String(item.city || ""));
  const [bio, setBio] = useState(String(item.bio || ""));
  const [languages, setLanguages] = useState(list(item.languages));
  const [interests, setInterests] = useState(list(item.interests));
  const [genderConfirmed, setGenderConfirmed] = useState(false);
  const [saveError, setSaveError] = useState("");
  const genderChanged = !!originalGender && gender !== originalGender;
  const problems = [
    name.trim().length < 2 || name.trim().length > 50 ? "Enter a name between 2 and 50 characters." : "",
    !/^[A-Za-z0-9_]{3,20}$/.test(username.trim()) ? "Use a 3–20 character username with letters, numbers, or underscores." : "",
    gender !== "Male" && gender !== "Female" ? "Choose Male or Female." : "",
    !isAdultHostDateOfBirth(dateOfBirth) ? "Choose a valid date of birth. The member must be 18 or older." : "",
    city.trim().length < 2 || city.trim().length > 80 ? "Enter a city between 2 and 80 characters." : "",
    bio.trim().length > 500 ? "Keep the bio to 500 characters or fewer." : "",
    languages.length < 1 || languages.length > 4 ? "Choose 1 to 4 languages." : "",
    interests.length < 1 || interests.length > 6 ? "Choose 1 to 6 interests." : "",
    genderChanged && !genderConfirmed ? "Confirm the gender change." : "",
  ].filter(Boolean);
  const toggle = (current: string[], value: string, setValue: (next: string[]) => void, maximum: number) =>
    setValue(
      current.includes(value)
        ? current.filter((entry) => entry !== value)
        : current.length < maximum
          ? [...current, value]
          : current,
    );
  const languageOptions = [...new Set([...instagramHostLanguages, ...languages])];
  const interestOptions = [...new Set([...instagramHostInterests, ...interests])];
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (problems.length || saving) return;
    setSaveError("");
    try {
      await onSave({
        phone: item.phone,
        display_name: name.trim(),
        username: username.trim(),
        gender,
        date_of_birth: dateOfBirth,
        city: city.trim(),
        bio: bio.trim(),
        languages,
        interests,
      });
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Unable to update the member.");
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
        aria-label="Edit member details"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <p className="eyebrow">EDIT MEMBER</p>
            <h2>{String(item.display_name || item.phone || "Member")}</h2>
          </div>
          <button className="drawer-close" onClick={onClose} aria-label="Close" disabled={saving}>×</button>
        </header>
        <form className="detail-card assisted-host-onboarding" onSubmit={(event) => void submit(event)}>
          <div className="host-onboarding-notice">
            <span aria-hidden="true">◈</span>
            <p>Use this to correct details the member entered by mistake. Changes are saved straight away and recorded in the audit log. The login phone number {String(item.phone || "")} cannot be changed here.</p>
          </div>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">01 · ACCOUNT</p>
              <h3>Basic details</h3>
            </div>
            <div className="host-onboarding-grid">
              <label className="auth-field"><span>Name</span><input value={name} onChange={(event) => setName(event.target.value)} maxLength={50} required /></label>
              <label className="auth-field"><span>Username</span><input value={username} onChange={(event) => setUsername(event.target.value)} maxLength={20} required /></label>
              <label className="auth-field">
                <span>Gender</span>
                <select value={gender} onChange={(event) => { setGender(event.target.value); setGenderConfirmed(false); }} required>
                  <option value="" disabled>Choose gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </label>
              <label className="auth-field"><span>Date of birth</span><input type="date" value={dateOfBirth} max={maximumHostDateOfBirth()} onChange={(event) => setDateOfBirth(event.target.value)} required /></label>
              <label className="auth-field"><span>City</span><input value={city} onChange={(event) => setCity(event.target.value)} maxLength={80} required /></label>
            </div>
            {genderChanged && (
              <div className="host-onboarding-notice">
                <span aria-hidden="true">!</span>
                <p>
                  {gender === "Male"
                    ? "As a male member they can call Hosts and pay for calls with coins."
                    : "As a female member they will no longer pay for calls, and they can apply to become a Host from the app."}{" "}
                  This cannot be done while they are in a call.
                </p>
              </div>
            )}
            {genderChanged && (
              <label className="payout-confirm-check"><input type="checkbox" checked={genderConfirmed} onChange={(event) => setGenderConfirmed(event.target.checked)} />I confirmed with the member that their gender was entered by mistake.</label>
            )}
            <label className="auth-field"><span>Bio (optional)</span><textarea value={bio} onChange={(event) => setBio(event.target.value)} rows={3} maxLength={500} /></label>
          </section>
          <section className="host-onboarding-section">
            <div className="host-onboarding-section-heading">
              <p className="eyebrow">02 · PREFERENCES</p>
              <h3>Languages and interests</h3>
            </div>
            <div>
              <p className="host-choice-label">Languages · choose 1–4</p>
              <div className="host-choice-grid">
                {languageOptions.map((value) => (
                  <label className="host-choice" key={value}><input type="checkbox" checked={languages.includes(value)} onChange={() => toggle(languages, value, setLanguages, 4)} />{value}</label>
                ))}
              </div>
            </div>
            <div>
              <p className="host-choice-label">Interests · choose 1–6</p>
              <div className="host-choice-grid">
                {interestOptions.map((value) => (
                  <label className="host-choice" key={value}><input type="checkbox" checked={interests.includes(value)} onChange={() => toggle(interests, value, setInterests, 6)} />{value}</label>
                ))}
              </div>
            </div>
          </section>
          {(saveError || problems.length > 0) && (
            <p className="inline-alert">{saveError || problems[0]}</p>
          )}
          <div className="record-actions">
            <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="host-action host-action--primary" disabled={saving || problems.length > 0}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
