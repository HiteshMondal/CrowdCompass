import { useCallback, useEffect, useRef, useState } from "react";

async function api(path, opt = {}) {
  const r = await fetch("/api" + path, {
    ...opt,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (localStorage.getItem("cc_t") || "") },
    body: opt.body && JSON.stringify(opt.body),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && !["/login", "/signup"].includes(path)) { localStorage.clear(); location.reload(); }
  if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Please check the values and try again");
  return d;
}
const COL = { Low: "var(--low)", Moderate: "var(--mod)", Busy: "var(--busy)" };
const level = (s) => (s < 60 ? "Low" : s < 100 ? "Moderate" : "Busy");
const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - new Date(t)) / 6e4); return m < 1 ? "just now" : m + " min ago"; };
const Ring = ({ s, c }) => <div className="ring" style={{ "--p": Math.min(s ?? 0, 100), "--c": c }}><b>{s ?? "–"}</b></div>;
const ROLES = [
  { id: "volunteer", icon: "🙋", name: "Volunteer", hint: "Send updates from the field" },
  { id: "organizer", icon: "🧭", name: "Organizer", hint: "Run events, areas and reports" },
  { id: "admin", icon: "🛡️", name: "Admin", hint: "Full control and team codes" },
];

// Works on plain http:// too, where navigator.clipboard is unavailable
const copyText = (v, flash) => {
  const t = document.createElement("textarea");
  t.value = v; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch { /* ignore */ }
  t.remove(); flash(ok ? "Copied" : "Select the code and press Ctrl+C");
};

function Num({ v }) {
  const [n, setN] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const a = from.current, t0 = performance.now();
    let raf;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 700);
      setN(Math.round(a + (v - a) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step); else from.current = v;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [v]);
  return <>{n}</>;
}

const Meter = ({ label, v, max, c }) => (
  <div className="meter" style={{ "--c": c, "--w": Math.min(100, ((v ?? 0) / max) * 100) + "%" }}>
    <span>{label} <b>{v ?? "–"}</b> / {max}</span><i />
  </div>
);

function Spark({ pts, c }) {
  if (pts.length < 2) return <p className="mute">Not enough reports yet for a trend.</p>;
  const w = 300, h = 90, hi = Math.max(100, ...pts);
  const y = (p) => h - (p / hi) * (h - 8) - 4;
  const d = pts.map((p, i) => (i ? "L" : "M") + ((i / (pts.length - 1)) * w).toFixed(1) + " " + y(p).toFixed(1)).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Score trend">
      <defs><linearGradient id="sg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" style={{ stopColor: c, stopOpacity: 0.45 }} /><stop offset="1" style={{ stopColor: c, stopOpacity: 0 }} /></linearGradient></defs>
      <line x1="0" x2={w} y1={y(100)} y2={y(100)} stroke="rgba(255,255,255,.3)" strokeDasharray="4 5" />
      <path d={`${d} L${w} ${h} L0 ${h} Z`} fill="url(#sg)" />
      <path d={d} fill="none" style={{ stroke: c }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function Auth({ onIn }) {
  const [up, setUp] = useState(false);
  const [role, setRole] = useState("volunteer");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    const b = Object.fromEntries(new FormData(e.target));
    b.username = b.username.trim(); b.role = role;
    try {
      const d = await api(up ? "/signup" : "/login", { method: "POST", body: b });
      localStorage.setItem("cc_t", d.token); localStorage.setItem("cc_u", JSON.stringify(d)); onIn(d);
    } catch (x) { setErr(x.message); setBusy(false); }
  };
  const mode = (v) => () => { setUp(v); setErr(""); };
  return (
    <main className="auth">
      <section className="hero">
        <div className="compass"><b>🧭</b></div>
        <div className="brand">CrowdCompass</div>
        <h1 className="grad">Know where the crowd is heading.</h1>
        <p className="mute lead">Live queue tracking for fests, concerts and conferences, with instant alerts and smart re-routing.</p>
        <ul className="feat">
          <li><span>⚡</span><div><b>Real-time status</b><small>Low, moderate or busy, refreshed every 10 seconds.</small></div></li>
          <li><span>🔔</span><div><b>Instant alerts</b><small>Staff are told the moment an area passes its limit.</small></div></li>
          <li><span>🧭</span><div><b>Smart re-routing</b><small>See the quietest nearby area to send people to.</small></div></li>
        </ul>
      </section>
      <form className="card glow authcard" onSubmit={go}>
        <div className={"seg" + (up ? " up" : "")} role="tablist">
          <button type="button" role="tab" aria-selected={!up} className={!up ? "on" : ""} onClick={mode(false)}>Sign in</button>
          <button type="button" role="tab" aria-selected={up} className={up ? "on" : ""} onClick={mode(true)}>Sign up</button>
        </div>
        <h2>{up ? "Create your account" : "Welcome back"}</h2>
        <div className="roles" role="radiogroup" aria-label="Account type">
          {ROLES.map((r) => (
            <button type="button" key={r.id} role="radio" aria-checked={role === r.id} className={"role" + (role === r.id ? " on" : "")} onClick={() => setRole(r.id)}>
              <span>{r.icon}</span>{r.name}<small>{r.hint}</small>
            </button>
          ))}
        </div>
        <input name="username" placeholder="Username" autoComplete="username" required minLength={up ? 3 : 1} maxLength="30" pattern={up ? "[A-Za-z0-9_.\\-]+" : undefined} title={up ? "Letters, numbers, dot, dash and underscore" : undefined} />
        <input name="password" type="password" placeholder={up ? "Password (8+ characters)" : "Password"} autoComplete={up ? "new-password" : "current-password"} required minLength={up ? 8 : 1} />
        {up && role !== "volunteer" && (
          <label className="reveal">Access code for {role}s
            <input name="code" placeholder="XXXX-XXXX-XXXX" autoComplete="off" required />
            <small>Ask an admin. They find it in the Team tab.</small>
          </label>
        )}
        {!up && role === "admin" && <small className="mute reveal">First admin? The username is <b>admin</b> and the password was printed by run.sh.</small>}
        {err && <div className="err" role="alert">{err}</div>}
        <button disabled={busy}>{busy ? "Please wait…" : up ? "Create account" : "Sign in"}</button>
      </form>
    </main>
  );
}

function AreaCard({ a, i, open }) {
  const c = COL[a.status] || "var(--idle)";
  const move = (e) => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--rx", ((0.5 - y) * 8).toFixed(1) + "deg");
    el.style.setProperty("--ry", ((x - 0.5) * 8).toFixed(1) + "deg");
    el.style.setProperty("--mx", x * 100 + "%"); el.style.setProperty("--my", y * 100 + "%");
  };
  const leave = (e) => { e.currentTarget.style.setProperty("--rx", "0deg"); e.currentTarget.style.setProperty("--ry", "0deg"); };
  return (
    <article className={"card area" + (a.status === "Busy" ? " busy" : "")} style={{ "--i": i }} tabIndex={0} role="button"
      aria-label={`${a.name}, ${a.status}. Open details`} onClick={() => open(a.id)} onKeyDown={(e) => e.key === "Enter" && open(a.id)} onMouseMove={move} onMouseLeave={leave}>
      <div className="row"><div><h3>{a.name}</h3><small className="mute">{a.kind}</small></div><span className="pill" style={{ "--c": c }}>{a.status}</span></div>
      <div className="row gap"><Ring s={a.score} c={c} />
        <div className="stats">
          <Meter label="Queue" v={a.last_q} max={a.q_thr} c={c} />
          <Meter label="In area" v={a.last_occ} max={a.cap} c={c} />
          <small className="mute">Updated {ago(a.last_ts)}</small>
        </div>
      </div>
      {a.status === "Busy" && (
        <div className="alt">{a.alt.length ? <>Send people to {a.alt.map((x) => <b key={x.id}>{x.name} <em>({x.queue} waiting)</em></b>)}</> : "No quieter area has reported yet."}</div>
      )}
    </article>
  );
}

function Dashboard({ areas, alerts, open, org }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState("load");
  const n = (s) => areas.filter((a) => a.status === s).length;
  if (!areas.length) return <p className="card empty">{org ? "No areas yet. Add venue areas in Setup to start tracking crowds." : "No areas yet. Ask an organizer to add venue areas."}</p>;
  const fresh = areas.filter((a) => !a.stale && a.score != null);
  const waiting = fresh.reduce((s, a) => s + Number(a.last_q || 0), 0);
  const avg = fresh.length ? Math.round(fresh.reduce((s, a) => s + Math.min(a.score, 100), 0) / fresh.length) : 0;
  const kpis = [["📍", "Areas tracked", areas.length, ""], ["🔥", "Busy right now", n("Busy"), ""], ["🚶", "People waiting", waiting, ""], ["📊", "Average load", avg, "%"]];
  const list = areas
    .filter((a) => (kind === "all" || a.kind === kind) && a.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => sort === "name" ? a.name.localeCompare(b.name) : sort === "queue" ? Number(b.last_q ?? -1) - Number(a.last_q ?? -1) : (b.score ?? -1) - (a.score ?? -1));
  return (
    <>
      <div className="kpis">{kpis.map(([ic, l, v, suf], i) => <div key={l} className="card kpi" style={{ "--i": i }}><span className="ico">{ic}</span><small className="mute">{l}</small><b><Num v={v} />{suf}</b></div>)}</div>
      <div className="chips"><span style={{ "--c": COL.Busy }}>{n("Busy")} busy</span><span style={{ "--c": COL.Moderate }}>{n("Moderate")} moderate</span><span style={{ "--c": COL.Low }}>{n("Low")} low</span><span style={{ "--c": "var(--idle)" }}>{n("Stale") + n("No data")} stale or no data</span></div>
      <div className="tools">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search areas…" aria-label="Search areas" />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Filter by type">{["all", ...new Set(areas.map((a) => a.kind))].map((k) => <option key={k} value={k}>{k === "all" ? "All types" : k}</option>)}</select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort"><option value="load">Busiest first</option><option value="queue">Longest queue</option><option value="name">A to Z</option></select>
      </div>
      {list.length ? <div className="grid">{list.map((a, i) => <AreaCard key={a.id} a={a} i={i} open={open} />)}</div> : <p className="card empty">No area matches your filter.</p>}
      <section className="card log"><h2>Alert history</h2>
        {alerts.length ? alerts.map((x) => <div key={x.sk}><small className="mute">{new Date(x.sk.split("#")[1]).toLocaleTimeString()}</small><span>{x.msg}</span></div>) : <p className="mute">No alerts yet. Staff are notified when an area passes its threshold.</p>}
      </section>
    </>
  );
}

function Detail({ a, onClose, onUpdate }) {
  const [h, setH] = useState(null);
  const c = COL[a.status] || "var(--idle)";
  useEffect(() => { api(`/areas/${a.id}/history`).then(setH).catch(() => setH([])); }, [a.id, a.last_ts]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [onClose]);
  const pts = (h || []).map((x) => Math.round(100 * Math.max(x.q / a.q_thr, x.occ / a.cap)));
  const notes = (h || []).filter((x) => x.note).slice(-5).reverse();
  return (
    <div className="scrim" onClick={onClose}>
      <section className="card sheet" role="dialog" aria-modal="true" aria-label={a.name} onClick={(e) => e.stopPropagation()}>
        <div className="row"><div><h2>{a.name}</h2><small className="mute">{a.kind} · updated {ago(a.last_ts)}</small></div><button className="ghost sm" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="row gap"><Ring s={a.score} c={c} />
          <div className="stats"><span className="pill" style={{ "--c": c }}>{a.status}</span>
            <Meter label="Queue" v={a.last_q} max={a.q_thr} c={c} /><Meter label="In area" v={a.last_occ} max={a.cap} c={c} /></div>
        </div>
        <h3>Trend{pts.length > 1 ? ` · last ${pts.length} reports · peak ${Math.max(...pts)}` : ""}</h3>
        {h === null ? <p className="mute">Loading…</p> : <Spark pts={pts} c={c} />}
        {notes.length > 0 && <div className="log"><h3>Recent notes</h3>{notes.map((x) => <div key={x.sk}><small className="mute">{new Date(x.sk.split("#")[1]).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small><span>{x.note} <small className="mute">· {x.by}</small></span></div>)}</div>}
        <button onClick={onUpdate}>Send an update for this area</button>
      </section>
    </div>
  );
}

function Stepper({ label, value, set }) {
  return (
    <div className="lab">{label}
      <div className="step">
        <button type="button" className="ghost sm" onClick={() => set(Math.max(0, value - 5))} aria-label={label + " minus 5"}>−5</button>
        <input type="number" min="0" value={value} onChange={(e) => set(Math.max(0, +e.target.value || 0))} aria-label={label} required />
        <button type="button" className="ghost sm" onClick={() => set(value + 5)} aria-label={label + " plus 5"}>+5</button>
      </div>
    </div>
  );
}

function Update({ areas, eid, flash, refresh, pick }) {
  const [aid, setAid] = useState(pick || "");
  const [q, setQ] = useState(0);
  const [occ, setOcc] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cur = areas.find((a) => a.id === aid);
  useEffect(() => { if (!cur && areas[0]) setAid(areas[0].id); }, [areas, cur]);
  useEffect(() => { if (cur) { setQ(Number(cur.last_q) || 0); setOcc(Number(cur.last_occ) || 0); } }, [cur?.id]); // eslint-disable-line
  const send = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api(`/areas/${aid}/updates`, { method: "POST", body: { event_id: eid, queue: q, occupancy: occ, note } });
      flash(`${r.name} is now ${r.status}`); setNote(""); refresh();
    } catch (x) { flash(x.message); } finally { setBusy(false); }
  };
  return (
    <form className="card form" onSubmit={send}>
      <h2>Send a crowd update</h2>
      <select value={aid} onChange={(e) => setAid(e.target.value)} required aria-label="Area">{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      {cur && <small className="mute">Right now: <b style={{ color: COL[cur.status] || "var(--idle)" }}>{cur.status}</b>{cur.score != null && <> · score {cur.score}</>} · updated {ago(cur.last_ts)}</small>}
      <Stepper label="People in the queue" value={q} set={setQ} />
      <Stepper label="People in the area" value={occ} set={setOcc} />
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for organizers (optional)" maxLength="200" />
      <button disabled={busy || !aid}>{busy ? "Sending…" : "Send update"}</button>
    </form>
  );
}

function Setup({ eid, setEid, reload, flash, areas }) {
  const post = (path, done) => async (e) => {
    e.preventDefault(); const f = e.target;
    try { const r = await api(path, { method: "POST", body: Object.fromEntries(new FormData(f)) }); f.reset(); done(r); } catch (x) { flash(x.message); }
  };
  const del = async (a) => {
    if (!confirm(`Remove ${a.name}?`)) return;
    try { await api(`/events/${eid}/areas/${a.id}`, { method: "DELETE" }); reload(); flash("Area removed"); } catch (x) { flash(x.message); }
  };
  return (
    <>
      <div className="two">
        <form className="card form" onSubmit={post("/events", (r) => { reload(); setEid(r.id); flash("Event created"); })}>
          <h2>Create an event</h2>
          <input name="name" placeholder="Event name" required minLength="2" />
          <input name="venue" placeholder="Venue" />
          <label className="check"><input type="checkbox" name="sample" /> Load sample campus venue (gates, food counters, help desk)</label>
          <button>Create event</button>
        </form>
        <form className="card form" onSubmit={post(`/events/${eid}/areas`, () => { reload(); flash("Area added"); })}>
          <h2>Add a venue area</h2>
          <input name="name" placeholder="Area name, e.g. Food Counter 3" required />
          <select name="kind" defaultValue="other">{["gate", "food", "help", "restroom", "stage", "other"].map((k) => <option key={k}>{k}</option>)}</select>
          <label>Capacity (people)<input name="cap" type="number" min="1" defaultValue="100" required /></label>
          <label>Busy when queue reaches<input name="q_thr" type="number" min="1" defaultValue="25" required /></label>
          <button disabled={!eid}>Add area</button>
        </form>
      </div>
      {areas.length > 0 && (
        <section className="card"><h2>Areas in this event</h2>
          <div className="tw"><table><thead><tr><th>Name</th><th>Type</th><th>Capacity</th><th>Queue limit</th><th /></tr></thead>
            <tbody>{areas.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.kind}</td><td>{a.cap}</td><td>{a.q_thr}</td><td><button className="ghost sm" onClick={() => del(a)}>Remove</button></td></tr>)}</tbody></table></div>
        </section>
      )}
    </>
  );
}

function Report({ eid, flash }) {
  const [r, setR] = useState(null);
  const [url, setUrl] = useState("");
  useEffect(() => { setR(null); setUrl(""); if (eid) api(`/events/${eid}/report`).then(setR).catch((x) => flash(x.message)); }, [eid]); // eslint-disable-line
  const save = async () => { try { const d = await api(`/events/${eid}/report?save=true`); setUrl(d.url); flash("Report saved to S3"); } catch (x) { flash(x.message); } };
  const csv = () => {
    const safe = (v) => { v = String(v); return '"' + (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; };
    const rows = [["Area", "Reports", "Peak score", "Average queue"], ...r.areas.map((a) => [a.name, a.reports, a.peak, a.avg_queue])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rows.map((x) => x.map(safe).join(",")).join("\n")], { type: "text/csv" }));
    link.download = `crowdcompass-${eid}.csv`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  if (!r) return <p className="mute">Loading report…</p>;
  const hi = Math.max(100, ...r.hourly.map((h) => h.score));
  return (
    <section className="card">
      <div className="row"><h2>Event summary</h2>
        <div className="row"><button className="ghost" onClick={csv}>Download CSV</button><button onClick={save}>Save to S3</button></div></div>
      {url && <p className="alt">Saved. <a href={url} target="_blank" rel="noopener noreferrer"><b>Open the report</b></a> (link valid for 1 hour)</p>}
      <p className="mute">{r.alerts} alerts and {r.areas.reduce((n, a) => n + a.reports, 0)} reports. Peak score per hour (UTC):</p>
      {r.hourly.length ? <div className="bars">{r.hourly.map((h, i) => <div key={h.hour} style={{ "--h": (h.score / hi) * 100 + "%", "--i": i, "--c": COL[level(h.score)] }}><span>{h.score}</span><i /><small>{h.hour.slice(11)}h</small></div>)}</div> : <p className="empty">No reports yet.</p>}
      <div className="tw"><table><thead><tr><th>Area</th><th>Reports</th><th>Peak score</th><th>Average queue</th></tr></thead>
        <tbody>{r.areas.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.reports}</td><td>{a.peak}</td><td>{a.avg_queue}</td></tr>)}</tbody></table></div>
      <p className="mute fine">Score = 100 x the larger of (queue / queue limit) and (people / capacity). It is a coordination metric, not a safety certification.</p>
    </section>
  );
}

function Team({ flash }) {
  const [t, setT] = useState(null);
  useEffect(() => { api("/team").then(setT).catch((x) => flash(x.message)); }, []); // eslint-disable-line
  const rotate = async (role) => {
    if (!confirm(`Make a new ${role} code? The old one stops working.`)) return;
    try { setT(await api(`/team/codes/${role}`, { method: "POST" })); flash("New code created"); } catch (x) { flash(x.message); }
  };
  if (!t) return <p className="mute">Loading team…</p>;
  return (
    <>
      <div className="two">
        {["organizer", "admin"].map((r) => (
          <section key={r} className="card form">
            <h2>{r === "admin" ? "🛡️ Admin" : "🧭 Organizer"} sign-up code</h2>
            <p className="mute">Give this only to people who should get {r} access. They enter it on the Sign up page.</p>
            <div className="code">{t.codes[r]}</div>
            <div className="row" style={{ justifyContent: "flex-start" }}>
              <button type="button" onClick={() => copyText(t.codes[r], flash)}>Copy</button>
              <button type="button" className="ghost" onClick={() => rotate(r)}>Make a new code</button>
            </div>
          </section>
        ))}
      </div>
      <section className="card"><h2>People ({t.users.length})</h2>
        <div className="tw"><table><thead><tr><th>Username</th><th>Role</th></tr></thead>
          <tbody>{t.users.map((x) => <tr key={x.username}><td>{x.username}</td><td><em className={"badge " + x.role}>{x.role}</em></td></tr>)}</tbody></table></div>
      </section>
    </>
  );
}

export default function App() {
  const [u, setU] = useState(() => { try { return JSON.parse(localStorage.getItem("cc_u") || "null"); } catch { return null; } });
  const [tab, setTab] = useState("dash");
  const [events, setEvents] = useState([]);
  const [eid, setEid] = useState("");
  const [areas, setAreas] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [msg, setMsg] = useState("");
  const [sel, setSel] = useState("");
  const [pick, setPick] = useState("");
  const seen = useRef({});
  const timer = useRef(0);
  const org = u && u.role !== "volunteer";
  const flash = useCallback((m) => { clearTimeout(timer.current); setMsg(m); timer.current = setTimeout(() => setMsg(""), 3500); }, []);
  const reload = useCallback(() => api("/events").then((e) => { setEvents(e); setEid((c) => c || e[0]?.id || ""); }).catch(() => {}), []);
  const refresh = useCallback(() => {
    if (!eid || !u) return;
    api(`/events/${eid}/status`).then((rows) => {
      rows.forEach((a) => { if (a.status === "Busy" && seen.current[a.id] && seen.current[a.id] !== "Busy") flash(`⚠ ${a.name} just became Busy`); });
      seen.current = Object.fromEntries(rows.map((a) => [a.id, a.status]));
      setAreas(rows);
    }).catch(() => {});
    api(`/events/${eid}/alerts`).then(setAlerts).catch(() => {});
  }, [eid, u, flash]);
  useEffect(() => { if (u) reload(); }, [u, reload]);
  useEffect(() => { seen.current = {}; setAreas([]); setAlerts([]); }, [eid]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 10000); return () => clearInterval(t); }, [refresh]);
  useEffect(() => {
    const n = areas.filter((a) => a.status === "Busy").length;
    document.title = (n ? `(${n}) ` : "") + "CrowdCompass";
  }, [areas]);
  if (!u) return <Auth onIn={setU} />;
  const tabs = [["dash", "Dashboard"], ["update", "Send update"], ...(org ? [["setup", "Setup"], ["report", "Reports"]] : []), ...(u.role === "admin" ? [["team", "Team"]] : [])];
  const view = tabs.some(([k]) => k === tab) ? tab : "dash";
  const cur = areas.find((a) => a.id === sel);
  const signOut = () => { localStorage.clear(); setU(null); setTab("dash"); setEid(""); setEvents([]); setSel(""); setPick(""); };
  return (
    <>
      <header className="top">
        <div className="brand"><span className="spin">◎</span> CrowdCompass</div>
        <nav>{tabs.map(([k, l]) => <button key={k} className={view === k ? "on" : ""} onClick={() => { setPick(""); setTab(k); }}>{l}</button>)}</nav>
        <span className="live" title="Refreshes every 10 seconds"><i />Live</span>
        <select value={eid} onChange={(e) => setEid(e.target.value)} aria-label="Event">{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <span className="who"><i>{(u.username[0] || "?").toUpperCase()}</i>{u.username}<em className={"badge " + u.role}>{u.role}</em></span>
        <button className="ghost" onClick={signOut}>Sign out</button>
      </header>
      <main key={view} className="page">
        {!eid && view !== "setup" && view !== "team" ? <p className="card empty">{org ? "Create your first event in Setup." : "No events yet. Ask an organizer to create one."}</p>
          : view === "dash" ? <Dashboard areas={areas} alerts={alerts} open={setSel} org={org} />
          : view === "update" ? <Update areas={areas} eid={eid} flash={flash} refresh={refresh} pick={pick} />
          : view === "setup" ? <Setup eid={eid} setEid={setEid} areas={areas} reload={() => { reload(); refresh(); }} flash={flash} />
          : view === "team" ? <Team flash={flash} />
          : <Report eid={eid} flash={flash} />}
      </main>
      {cur && <Detail a={cur} onClose={() => setSel("")} onUpdate={() => { setPick(cur.id); setSel(""); setTab("update"); }} />}
      {msg && <div className="toast" role="status">{msg}</div>}
    </>
  );
}
