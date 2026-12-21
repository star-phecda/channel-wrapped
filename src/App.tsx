import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, BarChart3, Bell, CalendarDays, Check,
  CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, CloudDownload,
  Command, Download, ExternalLink, FileJson, Flame, Heart, Home, Info, Instagram,
  LayoutDashboard, LoaderCircle, LockKeyhole, Moon, MoreHorizontal, Music2,
  Pause, Play, Plus, Radio, RefreshCw, RotateCcw, Settings2, ShieldCheck,
  Share2, Sparkles, Sun, SunMoon, TrendingUp, Upload, Wifi, X, Zap
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { api } from "./api";
import type { AnalyticsSummary, ChannelInfo, CollectionStatus, CustomStatEntry, CustomStatRule, HealthState, MainTab, ThemeMode } from "./types";

const NAV: Array<{ id: MainTab; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "wrapped", label: "Wrapped", icon: Sparkles },
  { id: "settings", label: "Settings", icon: Settings2 }
];

const EMPTY_SUMMARY: AnalyticsSummary = {
  totalPosts: null, totalReactions: null, averageReactions: null,
  medianReactions: null, topEmoji: null, lastCollectedAt: null, monthlyPosts: [],
  reactionCoverage: { knownPosts: 0, unknownPosts: 0 }, averageHoursBetweenPosts: null,
  reactionDistribution: [], topPosts: [], quietestPost: null, longestPostingStreakDays: null,
  longestGapBetweenPosts: null, mostActiveWeekday: null, mostActiveHour: null, mostActiveMonth: null
};

function formatNumber(value: number | null | undefined) {
  return value == null ? "—" : new Intl.NumberFormat().format(value);
}
function formatTimestamp(value?: number | null) {
  if (value == null) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value * 1000));
}

function xmlEscape(value: string) {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character] || character);
}

function wrappedCardSvg(input: { channel: string; kicker: string; metric: string; label: string; copy: string; number: string }) {
  const split = (value: string, limit: number) => {
    const words = value.replace(/\s+/g, " ").trim().split(" ");
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      const candidate = line ? line + " " + word : word;
      if (candidate.length > limit && line) { lines.push(line); line = word; }
      else line = candidate;
    }
    if (line) lines.push(line);
    return lines.slice(0, 5);
  };
  const copy = split(input.copy, 44).map((line, index) => `<tspan x="92" dy="${index ? 42 : 0}">${xmlEscape(line)}</tspan>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#211c29"/><stop offset=".58" stop-color="#49384f"/><stop offset="1" stop-color="#72536b"/></linearGradient><radialGradient id="glow"><stop stop-color="#d5b48c" stop-opacity=".42"/><stop offset="1" stop-color="#d5b48c" stop-opacity="0"/></radialGradient></defs>
    <rect width="1080" height="1350" fill="url(#bg)"/><circle cx="900" cy="200" r="400" fill="url(#glow)"/><circle cx="920" cy="280" r="250" fill="none" stroke="#e0c9a7" stroke-opacity=".25" stroke-width="2"/><circle cx="920" cy="280" r="185" fill="none" stroke="#e0c9a7" stroke-opacity=".16" stroke-dasharray="8 14" stroke-width="2"/>
    <text x="92" y="105" fill="#dbc6a6" font-family="Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="6">CHANNEL WRAPPED</text>
    <text x="92" y="158" fill="#f2eade" fill-opacity=".65" font-family="Arial,sans-serif" font-size="21" letter-spacing="4">${xmlEscape(input.channel.toUpperCase().slice(0, 42))}</text>
    <text x="92" y="330" fill="#d9bc98" font-family="Arial,sans-serif" font-size="25" font-weight="700" letter-spacing="5">${xmlEscape(input.number)} / THE LAST LIGHT</text>
    <text x="92" y="415" fill="#f5eee4" font-family="Georgia,serif" font-size="54" font-style="italic">${xmlEscape(input.kicker.slice(0, 36))}</text>
    <text x="92" y="740" fill="#f5eee4" font-family="Arial,sans-serif" font-size="160" font-weight="700" letter-spacing="-7">${xmlEscape(input.metric.slice(0, 15))}</text>
    <text x="96" y="805" fill="#d8bd9c" font-family="Arial,sans-serif" font-size="27" font-weight="700" letter-spacing="4">${xmlEscape(input.label.slice(0, 48).toUpperCase())}</text>
    <text x="92" y="925" fill="#f5eee4" fill-opacity=".78" font-family="Arial,sans-serif" font-size="34">${copy}</text>
    <path d="M92 1160 H988" stroke="#d7bf9d" stroke-opacity=".45"/>
    <text x="92" y="1220" fill="#e8d8c4" font-family="Arial,sans-serif" font-size="22" letter-spacing="3">DECEMBER 21, 2025 — DECEMBER 21, 2026</text>
    <text x="92" y="1280" fill="#e8d8c4" fill-opacity=".65" font-family="Arial,sans-serif" font-size="19" letter-spacing="4">THE FIRST ANNIVERSARY</text>
  </svg>`;
}

async function createWrappedCardPng(input: { channel: string; kicker: string; metric: string; label: string; copy: string; number: string }): Promise<File> {
  const svgBlob = new Blob([wrappedCardSvg(input)], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = objectUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("Could not render this Wrapped card."));
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image export is not available in this browser.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Could not create the image file.")), "image/png"));
    return new File([blob], `channel-wrapped-${input.number}.png`, { type: "image/png" });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function saveBrowserFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatDate(value?: string | null) {
  if (!value) return "Not collected yet";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function statusLabel(status: CollectionStatus | undefined) {
  const labels: Record<CollectionStatus, string> = {
    not_started: "Not started", connecting: "Connecting", collecting: "Collecting",
    paused: "Paused", completed: "Completed", interrupted: "Interrupted", failed: "Failed"
  };
  return status ? labels[status] : "Checking status";
}
function App() {
  const [tab, setTab] = useState<MainTab>("home");
  const [collectorOpen, setCollectorOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => (localStorage.getItem("cw-theme") as ThemeMode) || "system");
  const [health, setHealth] = useState<HealthState | null>(null);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [authenticationRequired, setAuthenticationRequired] = useState(false);
  const [qrAvailable, setQrAvailable] = useState(false);
  const [channel, setChannel] = useState<ChannelInfo | null>(null);
  const [summary, setSummary] = useState<AnalyticsSummary>(EMPTY_SUMMARY);
  const [collection, setCollection] = useState<{status: CollectionStatus; scanned: number; saved: number; checkpointAt: string | null}>({
    status: "not_started", scanned: 0, saved: 0, checkpointAt: null
  });
  const [connected, setConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState("disconnected");
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("cw-theme", theme);
  }, [theme]);

  const refresh = useCallback(async () => {
    try {
      const [h, w, a, c] = await Promise.all([
        api.health(), api.status(), api.analytics(), api.collection()
      ]);
      setHealth(h);
      setConnected(w.connected);
      setConnectionStatus(w.connection || "disconnected");
      setConnectionError(w.lastError || null);
      setQrAvailable(w.qrAvailable);
      setSummary(a.summary || EMPTY_SUMMARY);
      setChannel(a.channel || null);
      setCollection(c);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.session().then(session => {
      if (!active) return;
      setAuthenticationRequired(session.authenticationRequired);
      setAuthenticated(session.authenticated);
    }).catch(() => { if (active) { setAuthenticated(true); void refresh(); } });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => { if (authenticated) void refresh(); }, [authenticated, refresh]);

  useEffect(() => {
    if (!collectorOpen || !authenticated) return;
    const interval = window.setInterval(() => { void refresh(); }, 2500);
    return () => window.clearInterval(interval);
  }, [collectorOpen, authenticated, refresh]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3200);
  };

  const onCollectionChanged = async () => {
    await refresh();
  };

  if (authenticated === null) return <div className="auth-loading"><div className="brand-mark"><Command size={22} /></div><span>Preparing your private workspace…</span></div>;
  if (authenticationRequired && !authenticated) return <LoginScreen onLogin={async password => { await api.login(password); setAuthenticated(true); }} />;

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar">
        <Brand />
        <div className="sidebar-caption">WORKSPACE</div>
        <nav className="side-nav">
          {NAV.map(item => <NavButton key={item.id} item={item} active={tab === item.id} onClick={() => { setTab(item.id); setCollectorOpen(false); }} />)}
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-foot">
          <div className="privacy-note"><ShieldCheck size={17} /><span>Your data stays yours.</span></div>
          <div className="version-label">CHANNEL WRAPPED · 0.1.0</div>
        </div>
      </aside>

      <main className="main-shell">
        <header className="topbar">
          <div className="mobile-brand"><Brand /></div>
          <div className="breadcrumb"><span>Workspace</span><ChevronRight size={14} /><strong>{collectorOpen ? "Collection Studio" : NAV.find(n => n.id === tab)?.label}</strong></div>
          <div className="top-actions">
            <div className="connection-pill"><span className={connected ? "status-dot online" : "status-dot"} />{connected ? "WhatsApp connected" : "Not connected"}</div>
            <button className="icon-button" aria-label="Refresh data" onClick={() => void refresh()}><RefreshCw size={18} /></button>
            <div className="profile-chip">CW</div>
          </div>
        </header>

        <div className="page-content">
          {collectorOpen ? (
            <CollectionStudio connected={connected} connectionStatus={connectionStatus} connectionError={connectionError} qrAvailable={qrAvailable} collection={collection} channel={channel} onClose={() => setCollectorOpen(false)} onChanged={onCollectionChanged} notify={notify} />
          ) : (
            <>
              {tab === "home" && <HomeScreen channel={channel} summary={summary} health={health} collection={collection} loading={loading} onOpenCollector={() => setCollectorOpen(true)} onNavigate={setTab} />}
              {tab === "analytics" && <AnalyticsScreen summary={summary} channel={channel} />}
              {tab === "wrapped" && <WrappedScreen summary={summary} channel={channel} />}
              {tab === "settings" && <SettingsScreen theme={theme} setTheme={setTheme} health={health} connected={connected} notify={notify} />}
            </>
          )}
        </div>
        <footer className="mobile-nav">
          {NAV.map(item => <NavButton key={item.id} item={item} active={!collectorOpen && tab === item.id} onClick={() => { setTab(item.id); setCollectorOpen(false); }} compact />)}
        </footer>
      </main>
      {toast && <div className="toast"><CheckCircle2 size={18} />{toast}</div>}
    </div>
  );
}

function LoginScreen({ onLogin }: { onLogin: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setWorking(true); setError("");
    try { await onLogin(password); } catch (reason) { setError(reason instanceof Error ? reason.message : "Sign-in failed"); }
    finally { setWorking(false); }
  };
  return <div className="login-shell"><div className="login-card"><Brand /><div className="eyebrow">PRIVATE WORKSPACE</div><h1>Your channel,<br />your archive.</h1><p>This Channel Wrapped workspace is protected. Enter its access password to continue.</p><form onSubmit={event => void submit(event)}><label htmlFor="workspace-password">Access password</label><input id="workspace-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="Enter workspace password" required /><button className="button button-dark full-width" type="submit" disabled={working || !password}>{working ? "Signing in…" : "Continue"}<ArrowRight size={16} /></button></form>{error && <div className="error-banner"><Info size={16} />{error}</div>}<div className="privacy-callout"><ShieldCheck size={17} /><span>Your WhatsApp session and historical archive stay on the server.</span></div></div></div>;
}

function Brand() {
  return <div className="brand-lockup"><div className="brand-mark"><Command size={21} strokeWidth={2.5} /></div><div><div className="brand-name">channel<span>wrapped</span></div><div className="brand-subtitle">THE LAST LIGHT / 2026</div></div></div>;
}
function NavButton({ item, active, onClick, compact = false }: { item: typeof NAV[number]; active: boolean; onClick: () => void; compact?: boolean }) {
  const Icon = item.icon;
  return <button className={`nav-button ${active ? "active" : ""} ${compact ? "compact" : ""}`} onClick={onClick} aria-current={active ? "page" : undefined}>
    <span className="nav-icon"><Icon size={20} strokeWidth={active ? 2.4 : 1.9} /></span><span>{item.label}</span>
  </button>;
}
function PageHeading({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>{action && <div className="heading-action">{action}</div>}</div>;
}
function StatCard({ label, value, note, icon: Icon, tone = "plum" }: { label: string; value: string; note: string; icon: typeof Heart; tone?: string }) {
  return <article className={`stat-card tone-${tone}`}><div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={18} /></span></div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></article>;
}
function EmptyChart({ title, description, icon: Icon = Activity }: { title: string; description: string; icon?: typeof Activity }) {
  return <div className="empty-chart"><div className="empty-icon"><Icon size={22} /></div><strong>{title}</strong><p>{description}</p></div>;
}
function HomeScreen({ channel, summary, health, collection, loading, onOpenCollector, onNavigate }: {
  channel: ChannelInfo | null; summary: AnalyticsSummary; health: HealthState | null;
  collection: {status: CollectionStatus; scanned: number; saved: number; checkpointAt: string | null};
  loading: boolean; onOpenCollector: () => void; onNavigate: (tab: MainTab) => void;
}) {
  return <div className="screen-stack">
    <PageHeading eyebrow="YOUR CHANNEL, DECODED" title="A year leaves its light behind." subtitle="A living archive of the posts, reactions and small moments that made this year yours." action={<button className="button button-tonal" onClick={onOpenCollector}><Zap size={17} />Collection Studio</button>} />
    <section className="channel-hero">
      <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-spark sparkle-one">✳</div><div className="hero-spark sparkle-two">✦</div>
      <div className="hero-content">
        <div className="hero-label"><span className="hero-dot" /> CHANNEL OVERVIEW</div>
        <h2>{channel?.name || "Your channel's story starts here."}</h2>
        <p>{channel?.description || "Connect your WhatsApp account and choose a channel. We’ll take it from there, one verified post at a time."}</p>
        <div className="hero-meta"><span><CalendarDays size={15} />Dec 21, 2025 – Dec 21, 2026</span><span><LockKeyhole size={14} />Private workspace</span></div>
        <button className="button button-light" onClick={onOpenCollector}>{channel ? "Manage collection" : "Connect your channel"}<ArrowRight size={17} /></button>
      </div>
      <div className="hero-art"><div className="art-card art-card-back"><span>✳</span><span>one year</span></div><div className="art-card art-card-front"><div className="art-ring"><span>↗</span></div><b>YOUR</b><b>STORY</b><small>IN EVERY REACTION</small></div></div>
    </section>

    <div className="section-row"><div><div className="eyebrow">THE BIG PICTURE</div><h2 className="section-title">Your channel at a glance</h2></div><button className="text-button" onClick={() => onNavigate("analytics")}>View analytics <ArrowRight size={15} /></button></div>
    <section className="stats-grid">
      <StatCard label="Published posts" value={loading ? "…" : formatNumber(summary.totalPosts)} note="Across your selected period" icon={Radio} tone="plum" />
      <StatCard label="Total reactions" value={loading ? "…" : formatNumber(summary.totalReactions)} note="Aggregates only when available" icon={Heart} tone="rose" />
      <StatCard label="Average reactions" value={loading ? "…" : formatNumber(summary.averageReactions)} note="Per post with known reaction data" icon={TrendingUp} tone="olive" />
      <StatCard label="Favourite emoji" value={loading ? "…" : (summary.topEmoji || "—")} note="Based on collected reaction totals" icon={Sparkles} tone="peach" />
    </section>

    <section className="home-lower-grid">
      <article className="surface-card activity-card">
        <div className="card-heading"><div><div className="eyebrow">COLLECTION HEALTH</div><h3>Studio status</h3></div><span className={`status-tag ${collection.status === "completed" ? "success" : ""}`}>{statusLabel(collection.status)}</span></div>
        <div className="progress-track"><div className="progress-fill" style={{ width: collection.status === "completed" ? "100%" : "0%" }} /></div>
        <div className="activity-metrics"><div><strong>{formatNumber(collection.scanned)}</strong><span>Posts scanned</span></div><div><strong>{formatNumber(collection.saved)}</strong><span>Records saved</span></div><div><strong>{health?.persistence === "firestore" ? "Firestore" : health?.persistence === "local" ? "Local" : "—"}</strong><span>Storage</span></div></div>
        <div className="card-divider" /><div className="last-sync"><span>Last checkpoint</span><strong>{formatDate(collection.checkpointAt)}</strong></div>
        <button className="button button-outline full-width" onClick={onOpenCollector}>Open collection studio <ArrowRight size={16} /></button>
      </article>
      <article className="surface-card anniversary-card">
        <div className="anniversary-decoration">✳</div><div className="eyebrow">THE FIRST ANNIVERSARY</div><h3>One year.<br /><em>All the little moments.</em></h3><p>Your archive becomes a story worth keeping.</p><button className="button button-dark" onClick={() => onNavigate("wrapped")}>Preview Wrapped <ArrowRight size={16} /></button>
      </article>
    </section>
    <div className="footnote"><ShieldCheck size={15} />Analytics are generated from records actually collected. Missing source data stays missing, never guessed.</div>
  </div>;
}

function AnalyticsScreen({ summary, channel }: { summary: AnalyticsSummary; channel: ChannelInfo | null }) {
  const monthly = summary.monthlyPosts || [];
  const reactionMonths = monthly.filter(item => item.reactions !== null);
  const emojiData = (summary.reactionDistribution || []).slice(0, 7).map(item => ({ name: item.code, value: item.count }));
  const hasPosts = typeof summary.totalPosts === "number";
  const hasReactionData = summary.reactionDistribution.length > 0;

  return <div className="screen-stack">
    <PageHeading eyebrow="CHANNEL ANALYTICS" title="Patterns, not guesswork." subtitle={channel ? "Insights for " + channel.name : "Connect a channel and collect its history to unlock your analytics."} />
    <section className="analytics-summary-grid">
      <StatCard label="Total posts" value={formatNumber(summary.totalPosts)} note="Unique messages in the selected period" icon={Radio} tone="plum" />
      <StatCard label="Total reactions" value={formatNumber(summary.totalReactions)} note={summary.totalReactions == null ? (summary.reactionCoverage?.unknownPosts ?? 0) + " posts lack reaction totals" : "Complete aggregate coverage"} icon={Heart} tone="rose" />
      <StatCard label="Average reactions" value={formatNumber(summary.averageReactions)} note="Across posts with known totals" icon={TrendingUp} tone="olive" />
      <StatCard label="Longest streak" value={summary.longestPostingStreakDays == null ? "—" : summary.longestPostingStreakDays + " days"} note="Consecutive days with a post" icon={Flame} tone="peach" />
    </section>

    <section className="chart-grid">
      <article className="surface-card chart-card chart-wide">
        <div className="card-heading"><div><div className="eyebrow">PUBLISHING RHYTHM</div><h3>Posts through the year</h3></div><span className="chart-legend"><i />Posts</span></div>
        {monthly.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 10, right: 8, left: -22, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--outline-soft)" strokeDasharray="4 5" /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "var(--text-muted)", fontSize: 10 }} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--text-muted)", fontSize: 11 }} /><Tooltip cursor={{ fill: "var(--surface-container)" }} contentStyle={{ borderRadius: 16, border: "1px solid var(--outline-soft)", background: "var(--surface)" }} /><Bar dataKey="posts" name="Posts" fill="var(--plum)" radius={[8, 8, 3, 3]} maxBarSize={34} /></BarChart></ResponsiveContainer></div> : <EmptyChart title="Your posting rhythm will appear here" description="Monthly activity is calculated after the collector saves actual post timestamps." />}
      </article>

      <article className="surface-card chart-card">
        <div className="card-heading"><div><div className="eyebrow">REACTION MIX</div><h3>Emoji universe</h3></div><span className="mini-icon"><Sparkles size={17} /></span></div>
        {hasReactionData ? <>
          <div className="chart-wrap pie-chart-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={emojiData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={3} stroke="none">{emojiData.map((item, index) => <Cell key={item.name} fill={["var(--plum)", "var(--rose)", "var(--gold)", "var(--olive)", "var(--peach)", "var(--violet)", "var(--blue)"][index % 7]} />)}</Pie><Tooltip contentStyle={{ borderRadius: 14, border: "1px solid var(--outline-soft)", background: "var(--surface)" }} /></PieChart></ResponsiveContainer></div>
          <div className="emoji-breakdown">{summary.reactionDistribution.slice(0, 5).map(item => <div key={item.code}><span>{item.code}</span><strong>{formatNumber(item.count)}</strong><small>{item.percentage.toFixed(1)}%</small></div>)}</div>
        </> : <EmptyChart title="No reaction totals yet" description="The mix appears when per-post aggregate reaction counts are available." icon={Heart} />}
      </article>

      <article className="surface-card chart-card">
        <div className="card-heading"><div><div className="eyebrow">ENGAGEMENT</div><h3>Monthly reactions</h3></div><span className="mini-icon"><TrendingUp size={17} /></span></div>
        {reactionMonths.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={reactionMonths} margin={{ top: 12, right: 8, left: -22, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--outline-soft)" strokeDasharray="4 5" /><XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "var(--text-muted)", fontSize: 10 }} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--text-muted)", fontSize: 10 }} /><Tooltip contentStyle={{ borderRadius: 14, border: "1px solid var(--outline-soft)", background: "var(--surface)" }} /><Area type="monotone" dataKey="reactions" name="Reactions" stroke="var(--rose)" strokeWidth={2.5} fill="var(--rose-soft)" /></AreaChart></ResponsiveContainer></div> : <EmptyChart title="Waiting for complete monthly totals" description="Months with missing reaction coverage are not drawn as zero." />}
      </article>

      <article className="surface-card chart-card">
        <div className="card-heading"><div><div className="eyebrow">CHANNEL HABITS</div><h3>Your rhythm</h3></div><span className="mini-icon"><CalendarDays size={17} /></span></div>
        <div className="rhythm-list">
          <div><span>Most active month</span><strong>{summary.mostActiveMonth || "—"}</strong></div>
          <div><span>Most active weekday</span><strong>{summary.mostActiveWeekday || "—"}</strong></div>
          <div><span>Most active hour</span><strong>{summary.mostActiveHour == null ? "—" : String(summary.mostActiveHour).padStart(2, "0") + ":00"}</strong></div>
          <div><span>Average time between posts</span><strong>{summary.averageHoursBetweenPosts == null ? "—" : summary.averageHoursBetweenPosts.toLocaleString() + " h"}</strong></div>
          <div><span>Longest quiet period</span><strong>{summary.longestGapBetweenPosts == null ? "—" : (summary.longestGapBetweenPosts.hours / 24).toFixed(1) + " days"}</strong></div>
        </div>
        {summary.longestGapBetweenPosts && <p className="muted-caption">From {formatTimestamp(summary.longestGapBetweenPosts.from)} to {formatTimestamp(summary.longestGapBetweenPosts.to)}.</p>}
      </article>

      <article className="surface-card chart-card chart-wide">
        <div className="card-heading"><div><div className="eyebrow">TOP PERFORMERS</div><h3>Posts people reacted to</h3></div><span className="mini-icon"><Flame size={17} /></span></div>
        {summary.topPosts.length ? <div className="post-leaderboard">{summary.topPosts.map((post, index) => <div className="post-rank-row" key={post.id}><span className="post-rank">0{index + 1}</span><div className="post-rank-copy"><strong>{post.text?.trim() || "Media post"}</strong><small>{formatTimestamp(post.timestamp)} · {post.id.slice(-10)}</small></div><b>{formatNumber(post.reactions)} <small>reactions</small></b></div>)}</div> : <EmptyChart title="Your leaderboard is waiting" description="Posts are ranked only when their aggregate reaction counts are known." />}
      </article>

      <article className="surface-card chart-card chart-wide">
        <div className="card-heading"><div><div className="eyebrow">THE QUIET FRAME</div><h3>Least-reacted post</h3></div><span className="mini-icon"><Heart size={17} /></span></div>
        {summary.quietestPost ? <div className="quiet-post"><div className="quiet-post-count">{formatNumber(summary.quietestPost.reactions)}<small>reactions</small></div><div><strong>{summary.quietestPost.text?.trim() || "Media post"}</strong><p>{formatTimestamp(summary.quietestPost.timestamp)}</p></div></div> : <EmptyChart title="No comparable post yet" description="This appears when at least one post has a known aggregate reaction count." />}
      </article>
    </section>

    <CustomStatisticsPanel />

    {!hasPosts && <div className="inline-notice"><Info size={17} /><span>Nothing has been collected yet. These are empty analytics states, not zero-valued results.</span></div>}
    {summary.totalReactions == null && hasPosts && <div className="inline-notice"><Info size={17} /><span>Reaction coverage: {summary.reactionCoverage?.knownPosts ?? 0} posts known, {summary.reactionCoverage?.unknownPosts ?? 0} posts unavailable. The complete total remains unknown until coverage is complete.</span></div>}
  </div>;
}

const EMPTY_STAT_DRAFT = {
  title: "", person: "", phrase: "", caseSensitive: false, wholeWord: true,
  dateStart: "", dateEnd: "", description: ""
};

function CustomStatisticsPanel() {
  const [entries, setEntries] = useState<CustomStatEntry[]>([]);
  const [draft, setDraft] = useState({ ...EMPTY_STAT_DRAFT });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reload = useCallback(async () => {
    try {
      const result = await api.customStats();
      setEntries(result.entries);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load custom statistics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const updateDraft = (key: keyof typeof EMPTY_STAT_DRAFT, value: string | boolean) => {
    setDraft(current => ({ ...current, [key]: value }));
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.saveCustomStat({
        ...(editingId ? { id: editingId } : {}),
        title: draft.title.trim(),
        person: draft.person.trim() || null,
        phrase: draft.phrase.trim(),
        caseSensitive: draft.caseSensitive,
        wholeWord: draft.wholeWord,
        dateStart: draft.dateStart || null,
        dateEnd: draft.dateEnd || null,
        description: draft.description.trim()
      });
      setDraft({ ...EMPTY_STAT_DRAFT });
      setEditingId(null);
      setNotice("Statistic saved and recalculated from the archive.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this statistic.");
    } finally {
      setSaving(false);
    }
  };

  const edit = (rule: CustomStatRule) => {
    setEditingId(rule.id);
    setDraft({
      title: rule.title, person: rule.person || "", phrase: rule.phrase,
      caseSensitive: rule.caseSensitive, wholeWord: rule.wholeWord,
      dateStart: rule.dateStart || "", dateEnd: rule.dateEnd || "", description: rule.description || ""
    });
  };

  const exclude = async (entry: CustomStatEntry, messageId: string) => {
    try {
      await api.excludeCustomStatMessage(entry.rule.id, messageId);
      setNotice("False match excluded. Statistic recalculated.");
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not exclude this match.");
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteCustomStat(id);
      if (editingId === id) { setEditingId(null); setDraft({ ...EMPTY_STAT_DRAFT }); }
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete this statistic.");
    }
  };

  return <section className="custom-stats-section">
    <div className="section-row"><div><div className="eyebrow">PEOPLE & INSIDE JOKES</div><h2 className="section-title">Your own little investigations</h2></div><span className="custom-stat-count">{entries.length} RULES</span></div>
    <div className="custom-stats-grid">
      <form className="surface-card custom-stat-form" onSubmit={save}>
        <div className="eyebrow">{editingId ? "EDIT YOUR RULE" : "CREATE A CUSTOM STAT"}</div>
        <h3>{editingId ? "Refine the evidence." : "Track a running joke."}</h3>
        <label>Statistic title<input value={draft.title} maxLength={80} onChange={event => updateDraft("title", event.target.value)} placeholder="Roy's favourite word" required /></label>
        <label>Person / author (optional)<input value={draft.person} maxLength={80} onChange={event => updateDraft("person", event.target.value)} placeholder="Roy" /></label>
        <label>Matching word or phrase<input value={draft.phrase} maxLength={160} onChange={event => updateDraft("phrase", event.target.value)} placeholder="gay" required /></label>
        <div className="rule-options">
          <label className="check-option"><input type="checkbox" checked={draft.wholeWord} onChange={event => updateDraft("wholeWord", event.target.checked)} />Whole-word match</label>
          <label className="check-option"><input type="checkbox" checked={draft.caseSensitive} onChange={event => updateDraft("caseSensitive", event.target.checked)} />Case-sensitive</label>
        </div>
        <div className="date-range-inputs"><label>From<input type="date" value={draft.dateStart} onChange={event => updateDraft("dateStart", event.target.value)} /></label><label>To<input type="date" value={draft.dateEnd} onChange={event => updateDraft("dateEnd", event.target.value)} /></label></div>
        <label>Notes (optional)<textarea rows={2} maxLength={240} value={draft.description} onChange={event => updateDraft("description", event.target.value)} placeholder="What makes this statistic interesting?" /></label>
        <div className="custom-stat-actions"><button className="button button-dark" type="submit" disabled={saving || !draft.title.trim() || !draft.phrase.trim()}>{saving ? "Saving…" : editingId ? "Update statistic" : "Create statistic"}<ArrowRight size={16} /></button>{editingId && <button className="button button-quiet" type="button" onClick={() => { setEditingId(null); setDraft({ ...EMPTY_STAT_DRAFT }); }}>Cancel</button>}</div>
        {error && <p className="form-error">{error}</p>}
        {notice && <p className="form-success">{notice}</p>}
      </form>

      <div className="custom-stat-results">
        <div className="custom-stat-info"><ShieldCheck size={17} /><span>Counts are calculated from saved message text. Author-specific rules only count verified author metadata. Possible matches are shown separately.</span></div>
        {loading ? <div className="surface-card custom-stat-empty">Loading your rules…</div> : entries.length ? entries.map(entry => <article className="surface-card custom-stat-result" key={entry.rule.id}>
          <div className="custom-result-head"><div><div className="eyebrow">{entry.rule.person ? "AUTHOR FILTER · " + entry.rule.person.toUpperCase() : "PHRASE MATCH"}</div><h3>{entry.rule.title}</h3><p>Matches “{entry.rule.phrase}” · {entry.rule.wholeWord ? "whole word" : "contains"} · {entry.rule.caseSensitive ? "case-sensitive" : "case-insensitive"}</p></div><div className="custom-result-menu"><button type="button" onClick={() => edit(entry.rule)}>Edit</button><button type="button" onClick={() => void remove(entry.rule.id)} aria-label="Delete statistic">Delete</button></div></div>
          <div className="custom-result-count"><strong>{entry.result.count == null ? (entry.result.status === "awaiting-attribution" ? "—" : "Partial") : formatNumber(entry.result.count)}</strong><span>{entry.result.count == null ? (entry.result.status === "awaiting-attribution" ? "AUTHOR DATA NEEDED" : "COUNT INCOMPLETE") : entry.rule.person ? "VERIFIED MATCHES" : "OCCURRENCES"}</span></div>
          {entry.rule.person && entry.result.count == null && <p className="attribution-warning">{entry.result.confirmedCount ? entry.result.confirmedCount + " verified occurrences. " : "No verified author attribution is available yet. "}{entry.result.possibleCount ? entry.result.possibleCount + " possible occurrences need author confirmation." : "The archive may not expose individual channel-admin identities."}</p>}
          {entry.rule.description && <p className="custom-result-description">{entry.rule.description}</p>}
          <div className="evidence-list">{entry.result.evidence.length ? entry.result.evidence.slice(0, 5).map(item => <div className="evidence-item" key={item.messageId}><div className="evidence-meta"><span>{formatTimestamp(item.timestamp)}</span><span className={item.authorVerified ? "evidence-verified" : "evidence-unverified"}>{item.authorVerified ? "Verified · " + item.authorName : "Author unverified"}</span></div><p>{item.text}</p><div className="evidence-foot"><small>{item.occurrences} {item.occurrences === 1 ? "match" : "matches"}</small><button type="button" onClick={() => void exclude(entry, item.messageId)}>Exclude false match</button></div></div>) : <p className="no-evidence">No matching messages in the selected archive and date range.</p>}</div>
        </article>) : <div className="surface-card custom-stat-empty"><Sparkles size={24} /><strong>No custom statistics yet</strong><p>Create a rule to count a phrase, track an inside joke, or investigate a recurring topic.</p></div>}
      </div>
    </div>
  </section>;
}


function WrappedScreen({ summary, channel }: { summary: AnalyticsSummary; channel: ChannelInfo | null }) {
  const [customEntries, setCustomEntries] = useState<CustomStatEntry[]>([]);
  useEffect(() => {
    let active = true;
    api.customStats().then(result => { if (active) setCustomEntries(result.entries); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const monthly = summary.monthlyPosts || [];
  const topPost = summary.topPosts[0] || null;
  const quietestPost = summary.quietestPost;
  const featuredCustomStat = customEntries.find(entry => entry.result.status === "ready" && entry.result.count !== null) || null;
  const peakMonth = monthly.length
    ? monthly.reduce((best, item) => item.posts > best.posts ? item : best, monthly[0])
    : null;
  const maxMonthlyPosts = Math.max(1, ...monthly.map(item => item.posts));
  const hasArchive = summary.totalPosts !== null || summary.totalReactions !== null;
  const channelName = channel?.name || "Your channel";

  const shareChapter = async (chapter: { number: string; kicker: string; metric: string; label: string; copy: string }) => {
    const card = { channel: channelName, ...chapter };
    const text = `${channelName} · ${chapter.kicker}\n${chapter.metric} — ${chapter.label}\n${chapter.copy}\nThe Last Light of the Year · Channel Wrapped`;
    try {
      const file = await createWrappedCardPng(card);
      if (navigator.canShare?.({ files: [file] }) && navigator.share) {
        await navigator.share({ title: chapter.kicker, text, files: [file] });
      } else if (navigator.share) {
        await navigator.share({ title: chapter.kicker, text });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") console.error("Wrapped share failed", error);
    }
  };
  const downloadChapter = async (chapter: { number: string; kicker: string; metric: string; label: string; copy: string }) => {
    try { saveBrowserFile(await createWrappedCardPng({ channel: channelName, ...chapter }), `channel-wrapped-${chapter.number}.png`); }
    catch (error) { window.alert(error instanceof Error ? error.message : "Could not export this card."); }
  };
  const exportArchive = async () => {
    try { saveBrowserFile(await api.exportBackup("all"), `channel-wrapped-backup-${new Date().toISOString().slice(0, 10)}.json`); }
    catch (error) { window.alert(error instanceof Error ? error.message : "Archive export failed."); }
  };
  const replay = () => document.getElementById("lastlight-cover")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const chapters = [
    {
      number: "01", kicker: "THE OPENING FRAME", variant: "night",
      title: <>The last light<br /><em>of the year.</em></>,
      copy: `${channelName} in a year of little signals, shared moments and things worth keeping.`,
      metric: "2026", label: "A YEAR, HELD IN MEMORY",
      foot: "DECEMBER 21, 2025 — DECEMBER 21, 2026"
    },
    {
      number: "02", kicker: "THE ARCHIVE", variant: "ivory",
      title: <>Every post left<br />a little light.</>,
      copy: "The number of published moments preserved in the archive for this period.",
      metric: formatNumber(summary.totalPosts), label: "PUBLISHED POSTS",
      foot: summary.totalPosts == null ? "WAITING FOR COLLECTED POST HISTORY" : "BASED ON UNIQUE COLLECTED POSTS"
    },
    {
      number: "03", kicker: "THE RESPONSE", variant: "plum",
      title: <>A thousand tiny<br /><em>replies.</em></>,
      copy: "Every reaction is a small signal that something landed. These are the aggregate reactions the source made available.",
      metric: formatNumber(summary.totalReactions), label: "TOTAL REACTIONS",
      foot: summary.totalReactions == null ? "REACTION TOTALS NOT AVAILABLE YET" : "VERIFIED AGGREGATE REACTION COUNTS"
    },
    {
      number: "04", kicker: "THE EMOJI CONSTELLATION", variant: "rose",
      title: <>A feeling, in<br />one symbol.</>,
      copy: "The most-used reaction emoji becomes a tiny portrait of the year.",
      metric: summary.topEmoji || "—", label: "TOP REACTION EMOJI",
      foot: summary.topEmoji ? "BASED ON COLLECTED REACTION TOTALS" : "AWAITING COMPLETE EMOJI TOTALS"
    },
    {
      number: "05", kicker: "THE PEAK", variant: "gold",
      title: <>One month<br /><em>stood a little taller.</em></>,
      copy: "The month with the most published posts in the collected timeline.",
      metric: peakMonth?.month || "—", label: peakMonth ? `${formatNumber(peakMonth.posts)} POSTS PUBLISHED` : "MONTHLY TIMELINE NOT AVAILABLE",
      foot: peakMonth ? "PEAK POSTING MONTH, NOT PEAK ENGAGEMENT" : "COLLECT MONTHLY HISTORY TO REVEAL THIS"
    },
    {
      number: "06", kicker: "THE YEAR IN MOTION", variant: "ink",
      title: <>Twelve months.<br />One unfolding story.</>,
      copy: "The rhythm of publishing, month by month. Empty months remain distinct from missing data.",
      metric: monthly.length ? `${monthly.length} MONTHS` : "—", label: "MONTHLY POSTING TIMELINE",
      foot: monthly.length ? "POST COUNTS FROM THE COLLECTED ARCHIVE" : "THE MONTHLY TIMELINE WILL APPEAR AFTER COLLECTION",
      visual: monthly.length ? (
        <div className="ll-month-bars" aria-label="Monthly post counts">
          {monthly.map((item, index) => (
            <div className="ll-month-bar" key={`${item.month}-${index}`} title={`${item.month}: ${item.posts} posts`}>
              <span>{formatNumber(item.posts)}</span>
              <i style={{ height: `${Math.max(5, item.posts / maxMonthlyPosts * 100)}%` }} />
              <small>{item.month.slice(0, 3)}</small>
            </div>
          ))}
        </div>
      ) : null
    },
    {
      number: "07", kicker: "THE BIG MOMENT", variant: "ivory",
      title: <>The post that<br /><em>travelled furthest.</em></>,
      copy: topPost ? (topPost.text?.trim() || "A media post took the lead in the reaction archive.") : "A top post appears when individual messages have known aggregate reaction totals.",
      metric: topPost ? formatNumber(topPost.reactions) : "—",
      label: topPost ? "REACTIONS ON THE TOP POST" : "TOP POST UNAVAILABLE",
      foot: topPost ? "PUBLISHED " + formatTimestamp(topPost.timestamp).toUpperCase() : "NO COMPARABLE POST-LEVEL REACTION DATA",
      visual: topPost ? <div className="ll-featured-post"><span>THE MOST-REACTED POST</span><p>{topPost.text?.trim() || "Media post"}</p><small>{topPost.id.slice(-12)}</small></div> : null
    },
    {
      number: "08", kicker: "THE QUIET FRAME", variant: "plum",
      title: <>Not every moment<br />needs a crowd.</>,
      copy: quietestPost ? (quietestPost.text?.trim() || "A media post held the quietest place in the archive.") : "The quietest post appears when at least one post has a known aggregate reaction count.",
      metric: quietestPost ? formatNumber(quietestPost.reactions) : "—",
      label: quietestPost ? "REACTIONS ON THE QUIETEST POST" : "QUIETEST POST UNAVAILABLE",
      foot: quietestPost ? "PUBLISHED " + formatTimestamp(quietestPost.timestamp).toUpperCase() : "MISSING REACTION DATA IS NOT TREATED AS ZERO",
      visual: quietestPost ? <div className="ll-featured-post"><span>THE LEAST-REACTED POST</span><p>{quietestPost.text?.trim() || "Media post"}</p></div> : null
    },
    {
      number: "09", kicker: "THE INSIDE LANGUAGE", variant: "rose",
      title: <>The jokes only<br /><em>this channel knows.</em></>,
      copy: featuredCustomStat ? "A saved rule found a measurable pattern in the channel archive: " + featuredCustomStat.rule.title + "." : "Create custom rules in Analytics to count recurring words and inside jokes. Author-specific claims remain unavailable unless the archive supplies verified author identities.",
      metric: featuredCustomStat ? formatNumber(featuredCustomStat.result.count) : "—",
      label: featuredCustomStat ? featuredCustomStat.rule.title.toUpperCase() : "NO VERIFIED CUSTOM STAT YET",
      foot: featuredCustomStat ? "DETERMINISTIC MATCHES FROM SAVED MESSAGE TEXT" : "AUTHOR IDENTITY IS NEVER GUESSED",
      visual: customEntries.length ? <div className="ll-custom-highlights">{customEntries.slice(0, 3).map(entry => <div key={entry.rule.id}><span>{entry.rule.title}</span><b>{entry.result.count == null ? "—" : formatNumber(entry.result.count)}</b></div>)}</div> : null
    },
    {
      number: "10", kicker: "THE FAN FAVOURITES", variant: "gold",
      title: <>Five moments<br />to revisit.</>,
      copy: summary.topPosts.length ? "These are the strongest posts in the collected archive, ranked by known aggregate reactions." : "Standout posts will appear when individual messages and their aggregate reaction totals are available.",
      metric: summary.topPosts.length ? "TOP " + String(summary.topPosts.length).padStart(2, "0") : "—",
      label: summary.topPosts.length ? "RANKED POSTS" : "FAVOURITE MOMENTS UNAVAILABLE",
      foot: summary.topPosts.length ? "RANKED BY REACTIONS, NOT AI INTERPRETATION" : "POST-LEVEL ARCHIVE REQUIRED",
      visual: summary.topPosts.length ? <div className="ll-top-posts">{summary.topPosts.slice(0, 5).map((post, index) => <div key={post.id}><span>0{index + 1}</span><p>{post.text?.trim() || "Media post"}</p><b>{formatNumber(post.reactions)}</b></div>)}</div> : null
    },
    {
      number: "11", kicker: "THE CHANNEL PORTRAIT", variant: "ink",
      title: <>A year with<br /><em>a signature.</em></>,
      copy: "A small portrait of the channel, built only from the engagement figures currently available.",
      metric: formatNumber(summary.averageReactions), label: "AVERAGE REACTIONS PER POST",
      foot: summary.medianReactions == null ? "MEDIAN REACTIONS: NOT AVAILABLE" : `MEDIAN REACTIONS: ${formatNumber(summary.medianReactions)}`
    },
    {
      number: "12", kicker: "THE LAST LIGHT", variant: "finale",
      title: <>Some moments<br /><em>become memories.</em></>,
      copy: "One archive. Countless little signals. A story that belongs to everyone who made this year what it was.",
      metric: "2026", label: "THANK YOU FOR BEING PART OF IT",
      foot: channel?.name ? channel.name.toUpperCase() : "CHANNEL WRAPPED · THE FIRST ANNIVERSARY"
    }
  ];

  return (
    <div className="screen-stack lastlight-screen">
      <div className="wrapped-actions">
        <div><span className="eyebrow">YOUR ANNIVERSARY STORY</span><strong>Keep a copy of the year.</strong></div>
        <div className="wrapped-action-buttons">
          <button className="button button-outline" onClick={replay}><RotateCcw size={16} />Replay</button>
          <button className="button button-outline" onClick={() => window.print()}><FileJson size={16} />Save as PDF</button>
          <button className="button button-dark" onClick={() => void exportArchive()}><Download size={16} />Export archive</button>
        </div>
      </div>
      <section className="lastlight-cover" id="lastlight-cover">
        <div className="ll-cover-orbit ll-orbit-a" />
        <div className="ll-cover-orbit ll-orbit-b" />
        <div className="ll-glow ll-glow-one" />
        <div className="ll-glow ll-glow-two" />
        <div className="ll-cover-top"><span>CHANNEL WRAPPED</span><span>THE FIRST ANNIVERSARY / 2026</span></div>
        <div className="ll-cover-main">
          <div className="ll-cover-kicker"><i /> A YEAR, IN RETROSPECT <i /></div>
          <h1>THE LAST LIGHT<br /><em>OF THE YEAR.</em></h1>
          <p>{hasArchive ? `${channelName} — a year of messages, reactions and moments worth remembering.` : "A year of little signals, shared moments and stories waiting to be uncovered."}</p>
          <a className="ll-scroll-cue" href="#lastlight-chapters"><span>SCROLL TO REMEMBER</span><ArrowDown size={15} /></a>
        </div>
        <div className="ll-cover-bottom"><span>DEC 21, 2025 — DEC 21, 2026</span><span>{hasArchive ? "ARCHIVE CONNECTED" : "PREVIEW / AWAITING ARCHIVE"}</span></div>
        <span className="ll-cover-star ll-star-one">✳</span>
        <span className="ll-cover-star ll-star-two">✦</span>
        <span className="ll-cover-star ll-star-three">·</span>
      </section>

      <section className="ll-introduction" id="lastlight-chapters">
        <div className="ll-intro-index">01 / THE YEAR IN REVIEW</div>
        <div>
          <h2>A year doesn't<br /><em>simply disappear.</em></h2>
          <p>It leaves traces. A post someone saved. A reaction that became a running joke. A quiet day, followed by a very loud one. This is an archive of those traces, told one chapter at a time.</p>
        </div>
        <div className="ll-intro-stamp"><span>12</span><small>CHAPTERS<br />ONE YEAR</small></div>
      </section>

      <div className="ll-story-heading">
        <div className="eyebrow">THE ARCHIVE / 2025—26</div>
        <h2>Twelve ways<br /><em>to remember.</em></h2>
        <p>Scroll slowly. Let each chapter settle over the last.</p>
      </div>

      <div className="ll-exhibit-stack">
        {chapters.map((chapter, index) => (
          <article
            className={`ll-exhibit ll-exhibit-${chapter.variant}`}
            key={chapter.number}
            id={`lastlight-chapter-${chapter.number}`}
            style={{ "--depth": index } as React.CSSProperties}
          >
            <div className="ll-exhibit-head">
              <span>{chapter.number} / 12</span>
              <span>{chapter.kicker}</span>
              <div className="ll-chapter-tools">
                <button type="button" aria-label={`Share ${chapter.kicker}`} title="Share this card" onClick={() => void shareChapter(chapter)}><Share2 size={14} /></button>
                <button type="button" aria-label={`Download ${chapter.kicker} image`} title="Download card image" onClick={() => void downloadChapter(chapter)}><Download size={14} /></button>
              </div>
            </div>
            <div className="ll-exhibit-body">
              <div className="ll-exhibit-copy">
                <h3>{chapter.title}</h3>
                <p>{chapter.copy}</p>
                {chapter.visual}
              </div>
              <div className="ll-exhibit-metric">
                <strong>{chapter.metric}</strong>
                <span>{chapter.label}</span>
              </div>
            </div>
            <div className="ll-exhibit-foot">
              <span>{chapter.foot}</span>
              <span>CHANNEL WRAPPED · 2026</span>
            </div>
            <span className="ll-exhibit-orb ll-exhibit-orb-a" />
            <span className="ll-exhibit-orb ll-exhibit-orb-b" />
          </article>
        ))}
      </div>

      <section className="ll-closing">
        <div className="ll-closing-stars">✦ &nbsp; ✳ &nbsp; ✧</div>
        <div className="eyebrow">THE YEAR MAY END. THE STORY DOESN'T.</div>
        <h2>Thank you for<br /><em>making it matter.</em></h2>
        <p>{channelName} · December 2026</p>
        <div className="ll-closing-rule" />
        <span>THE LAST LIGHT OF THE YEAR</span>
      </section>

      <div className="wrapped-note"><Info size={16} />{hasArchive ? "This experience uses the archive currently collected. Chapters requiring message-level or per-post data stay clearly marked until those records are available." : "This is the visual preview. Real counts and highlights will appear as soon as channel history is collected."}</div>
      <div className="wrapped-footer"><span>{formatNumber(summary.totalPosts)} posts currently recorded</span><span>12 CHAPTERS / ONE YEAR</span></div>
      <div className="wrapped-end-actions"><button className="button button-tonal" onClick={replay}><RotateCcw size={16} />Replay the story</button><button className="button button-outline" onClick={() => window.print()}>Print / Save PDF</button></div>
    </div>
  );
}

function CollectionStudio({ connected, connectionStatus, connectionError, qrAvailable, collection, channel, onClose, onChanged, notify }: {
  connected: boolean; connectionStatus: string; connectionError: string | null; qrAvailable: boolean; collection: {status: CollectionStatus; scanned: number; saved: number; checkpointAt: string | null};
  channel: ChannelInfo | null; onClose: () => void; onChanged: () => Promise<void>; notify: (message: string) => void;
}) {
  const [inviteUrl, setInviteUrl] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>, success: string) => {
    setWorking(true); setError("");
    try {
      await action();
      notify(success);
      // Status already refreshes every 2.5 seconds while this studio is open.
      // Do not keep the action button spinning while the dashboard refreshes.
      void onChanged();
    } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setWorking(false); }
  };
  const connect = () => run(() => api.connect(), "WhatsApp connection started");
  const getQr = async () => {
    try { const result = await api.qr(); setQr(result.qr); }
    catch (e) { setError(e instanceof Error ? e.message : "QR not available"); }
  };
  const requestPairing = () => run(async () => { const result = await api.pairingCode(phoneNumber); setPairingCode(result.code); }, "Pairing code generated");
  useEffect(() => {
    if (!qrAvailable || qr) return;
    api.qr().then(result => setQr(result.qr)).catch(e => setError(e instanceof Error ? e.message : "QR not available"));
  }, [qrAvailable, qr]);
  const resolve = () => run(async () => {
    const result = await api.resolveChannel(inviteUrl);
    notify(`Found ${result.channel.name}`);
  }, "Channel metadata loaded");
  const start = () => run(() => api.startCollection(), "Historical collection started");
  const pause = () => run(() => api.pauseCollection(), "Collection paused");
  const resume = () => run(() => api.resumeCollection(), "Collection resumed");
  const stop = () => run(() => api.stopCollection(), "Collection stopped");
  return <div className="screen-stack collector-screen">
    <div className="collector-back"><button className="icon-button" onClick={onClose}><ArrowLeft size={18} /></button><span>BACK TO HOME</span></div>
    <PageHeading eyebrow="DATA COLLECTION STUDIO" title="Bring your archive home." subtitle="Connect once. Collect in small batches. Keep every checkpoint." />
    <div className="collector-grid">
      <section className="surface-card collector-main">
        <div className="collector-step"><span>01</span><div><h3>Connect WhatsApp</h3><p>Link your account using WhatsApp's official Linked Devices flow.</p></div><span className={`status-tag ${connected ? "success" : ""}`}>{connected ? "Connected" : connectionStatus === "connecting" ? "Connecting" : connectionStatus === "qr" ? "Ready to link" : connectionStatus === "reconnecting" ? "Reconnecting" : connectionStatus === "failed" ? "Connection failed" : connectionStatus === "logged_out" ? "Link again" : "Needs connection"}</span></div>
        {!connected ? <button className="button button-dark" onClick={connect} disabled={working || ["connecting", "qr", "reconnecting"].includes(connectionStatus)}><Wifi size={17} />{working ? "Starting…" : connectionStatus === "connecting" ? "Connecting…" : connectionStatus === "qr" ? "Waiting for link…" : "Start connection"}<ArrowRight size={16} /></button> : <div className="connected-state"><CheckCircle2 size={20} />WhatsApp is linked to this private workspace.</div>}
        {(error || connectionError) && <div className="error-banner connection-error"><Info size={16} />{error || connectionError}</div>}
        {!connected && connectionStatus === "connecting" && <p className="muted-copy connection-hint">The server is opening your WhatsApp session. The linking code will appear here when WhatsApp responds.</p>}
        <div className="phone-pairing">
          <div className="collector-step"><span>OR</span><div><h3>Link with phone number</h3><p>Use WhatsApp's official phone-number linking flow instead of scanning a QR code.</p></div></div>
          <div className="input-row">
            <input type="tel" inputMode="numeric" autoComplete="tel" value={phoneNumber} onChange={e => setPhoneNumber(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Country code + phone number" aria-label="WhatsApp phone number with country code" />
            <button className="button button-tonal" onClick={requestPairing} disabled={!phoneNumber.trim() || working}>{working ? "Requesting…" : "Get pairing code"}</button>
          </div>
          {pairingCode && <div className="channel-confirm pairing-code-card"><div className="channel-avatar"><LockKeyhole size={20} /></div><div><strong>{pairingCode}</strong><span>On WhatsApp, open Linked Devices → Link a Device → Link with phone number.</span></div></div>}
        </div>
        {qrAvailable && <div className="qr-placeholder"><div className="qr-inner">{qr ? <img src={qr} alt="WhatsApp link QR code" /> : <div className="qr-art"><Command size={46} /><span>QR</span></div>}</div><div><strong>Linked device ready</strong><p>QR codes are short-lived. Request a fresh code when pairing.</p><button className="text-button" onClick={getQr}>Show pairing QR <ArrowRight size={14} /></button></div></div>}
        <div className="step-divider" />
        <div className="collector-step"><span>02</span><div><h3>Identify your channel</h3><p>Paste the invite link. We'll resolve the channel through Baileys metadata.</p></div></div>
        <div className="input-row"><input value={inviteUrl} onChange={e => setInviteUrl(e.target.value)} placeholder="https://whatsapp.com/channel/…" aria-label="WhatsApp channel invite URL" /><button className="button button-tonal" onClick={resolve} disabled={!connected || !inviteUrl.trim() || working}>Resolve</button></div>
        {channel && <div className="channel-confirm"><div className="channel-avatar"><Radio size={20} /></div><div><strong>{channel.name}</strong><span>{channel.id}</span></div><span className="verified-chip"><Check size={13} />Resolved</span></div>}
        <div className="step-divider" />
        <div className="collector-step"><span>03</span><div><h3>Collect historical posts</h3><p>Small resumable batches, durable checkpoints and duplicate-safe writes.</p></div></div>
        <div className="collector-actions">
          <button className="button button-dark" disabled={!connected || !channel || working || collection.status === "collecting"} onClick={start}><Play size={16} />Start collection</button>
          <button className="button button-outline" disabled={working || collection.status !== "collecting"} onClick={pause}><Pause size={16} />Pause</button>
          <button className="button button-outline" disabled={working || !["paused", "interrupted"].includes(collection.status)} onClick={resume}><RefreshCw size={16} />Resume</button>
          <button className="button button-quiet" disabled={working || ["not_started", "completed"].includes(collection.status)} onClick={stop}><X size={16} />Stop</button>
        </div>
        
      </section>
      <aside className="surface-card collector-aside">
        <div className="eyebrow">LIVE COLLECTION</div><h3>{statusLabel(collection.status)}</h3><div className="collector-status-icon">{collection.status === "collecting" ? <LoaderCircle className="spin" size={26} /> : <Activity size={26} />}</div>
        <div className="progress-track large"><div className="progress-fill" style={{ width: collection.status === "completed" ? "100%" : "0%" }} /></div>
        <div className="activity-metrics vertical"><div><strong>{formatNumber(collection.scanned)}</strong><span>Posts scanned</span></div><div><strong>{formatNumber(collection.saved)}</strong><span>Records saved</span></div></div>
        <div className="last-sync"><span>Last checkpoint</span><strong>{formatDate(collection.checkpointAt)}</strong></div>
        <div className="privacy-callout"><ShieldCheck size={18} /><span>Session credentials remain on the server. They are never sent to this screen.</span></div>
      </aside>
    </div>
  </div>;
}

function SettingsScreen({ theme, setTheme, health, connected, notify }: {
  theme: ThemeMode; setTheme: (theme: ThemeMode) => void; health: HealthState | null; connected: boolean; notify: (message: string) => void;
}) {
  const backupInput = useRef<HTMLInputElement>(null);
  const [restoring, setRestoring] = useState(false);
  const restoreFile = async (file?: File) => {
    if (!file) return;
    setRestoring(true);
    try {
      const data = JSON.parse(await file.text());
      const result = await api.restoreBackup(data);
      notify("Restored " + result.imported + " messages and " + (result.rulesImported || 0) + " custom rules");
    } catch (error) { notify(error instanceof Error ? error.message : "Backup could not be restored"); }
    finally { setRestoring(false); if (backupInput.current) backupInput.current.value = ""; }
  };
  return <div className="screen-stack">
    <PageHeading eyebrow="PREFERENCES & SECURITY" title="Make it feel like yours." subtitle="A small set of settings for a calm, dependable workspace." />
    <div className="settings-grid">
      <section className="surface-card settings-card"><div className="eyebrow">APPEARANCE</div><h3>Colour and atmosphere</h3><p>Choose how Channel Wrapped looks on this device.</p>
        <div className="theme-options">{(["system", "light", "dark"] as ThemeMode[]).map(mode => <button key={mode} className={theme === mode ? "theme-option selected" : "theme-option"} onClick={() => setTheme(mode)}>{mode === "system" ? <SunMoon size={19} /> : mode === "light" ? <Sun size={19} /> : <Moon size={19} />}<span>{mode[0].toUpperCase() + mode.slice(1)}</span>{theme === mode && <CheckCircle2 size={17} />}</button>)}</div>
      </section>
      <section className="surface-card settings-card"><div className="eyebrow">WHATSAPP SESSION</div><h3>Connected account</h3><p>Manage the linked device used for authorized channel collection.</p><div className="settings-row"><div className="settings-icon"><Wifi size={18} /></div><div><strong>{connected ? "WhatsApp linked" : "Not linked"}</strong><span>Server-side session storage</span></div><span className={`status-dot ${connected ? "online" : ""}`} /></div><button className="button button-outline full-width" onClick={() => notify("Open Collection Studio to manage WhatsApp pairing.")}>Manage connection</button></section>
      <section className="surface-card settings-card"><div className="eyebrow">DATA STORAGE</div><h3>Where your archive lives</h3><p>Production deployments should use private Firestore access.</p><div className="settings-row"><div className="settings-icon"><LockKeyhole size={18} /></div><div><strong>{health?.persistence === "firestore" ? "Firestore" : health?.persistence === "local" ? "Local development store" : "Storage not configured"}</strong><span>Backend persistence mode</span></div></div><div className="settings-row"><div className="settings-icon"><CloudDownload size={18} /></div><div><strong>Backup and restore</strong><span>Complete JSON archive and analytics export</span></div></div><button className="button button-tonal full-width" onClick={() => notify("Backup controls will be enabled with the storage phase.")}>Backup settings</button></section>
      <section className="surface-card settings-card"><div className="eyebrow">ABOUT</div><h3>Made for your channel.</h3><p>Channel Wrapped keeps your archive understandable, portable and private.</p><div className="about-meta"><span>Version</span><strong>0.1.0 · Frontend foundation</strong></div><div className="about-meta"><span>Reporting window</span><strong>Dec 21, 2025 – Dec 21, 2026</strong></div><div className="about-meta"><span>Reduced motion</span><strong>Respects device preference</strong></div></section>
    </div>
  </div>;
}

export default App;
