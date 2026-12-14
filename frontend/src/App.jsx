import { useCallback, useEffect, useRef, useState } from "react";

/* ---------- helpers ---------- */

const errText = (d) =>
  typeof d.detail === "string"
    ? d.detail
    : Array.isArray(d.detail) && d.detail[0]
    ? `${String(d.detail[0].loc?.slice(-1)[0] ?? "Value")}: ${d.detail[0].msg}`
    : "Please check the values and try again";

async function api(path, opt = {}) {
  const r = await fetch("/api" + path, {
    ...opt,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (localStorage.getItem("cc_t") || "") },
    body: opt.body && JSON.stringify(opt.body),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/login") { localStorage.clear(); location.reload(); }
  if (!r.ok) throw new Error(errText(d));
  return d;
}

const COL = { Low: "var(--low)", Moderate: "var(--mod)", Busy: "var(--busy)" };
const level = (s) => (s < 60 ? "Low" : s < 100 ? "Moderate" : "Busy");
const ago = (t) => {
  if (!t) return "never";
  const m = Math.round((Date.now() - new Date(t)) / 6e4);
  return m < 1 ? "just now" : m + " min ago";
};
const Ring = ({ s, c }) => (
  <div className="ring" style={{ "--p": Math.min(s ?? 0, 100), "--c": c }}><b>{s ?? "–"}</b></div>
);

/* ---------- sign in / create account ---------- */

const ROLES = [["volunteer", "Volunteer"], ["organizer", "Organizer"], ["admin", "Admin"]];

function Help({ up, role }) {
  if (!up)
    return (
      <div className="help" data-k="in">
        <b>First time as admin:</b> the username is <code>admin</code>. The password was printed when you ran{" "}
        <code>run.sh</code> and is saved in <code>~/.crowdcompass/</code>.<br />
        <b>Everyone else:</b> use the username and password you chose when you created your account.
        No account yet? Tap <b>Create account</b>.
      </div>
    );
  if (role === "volunteer")
    return (
      <div className="help" data-k="volunteer">
        <b>No code needed.</b> Pick any username (3 to 30 letters, numbers, . _ -) and a password of at least 8
        characters. Remember them, because that is how you sign in next time.
      </div>
    );
  return (
    <div className="help" data-k={role}>
      <b>Access code needed.</b> Ask an admin to sign in, open the <b>Team</b> tab and copy the {role} code.
      Then choose your own username and a password (8+ characters) below.
    </div>
  );
}

function Login({ onIn }) {
  const [mode, setMode] = useState("in");
  const [role, setRole] = useState("volunteer");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const up = mode === "up";

  const go = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const f = Object.fromEntries(new FormData(e.target));
      const d = await api(up ? "/signup" : "/login", { method: "POST", body: up ? { ...f, role } : f });
      localStorage.setItem("cc_t", d.token);
      localStorage.setItem("cc_u", JSON.stringify(d));
      onIn(d);
    } catch (x) {
      setErr(x.message);
    }
    setBusy(false);
  };
  const swap = (m) => { setMode(m); setErr(""); };

  return (
    <main className="login">
      <form className="card glow" onSubmit={go} key={mode}>
        <div className="brand">◎ CrowdCompass</div>
        <h1>Know where the crowd is heading.</h1>
        <div className="seg" role="tablist">
          <button type="button" className={!up ? "on" : ""} onClick={() => swap("in")}>Sign in</button>
          <button type="button" className={up ? "on" : ""} onClick={() => swap("up")}>Create account</button>
        </div>
        {up && (
          <div className="seg" aria-label="Account type">
            {ROLES.map(([k, l]) => (
              <button type="button" key={k} className={role === k ? "on" : ""} onClick={() => setRole(k)}>{l}</button>
            ))}
          </div>
        )}
        <Help up={up} role={role} />
        <input name="username" placeholder="Username" autoComplete="username" required minLength={up ? 3 : undefined} maxLength="30" />
        <input
          name="password" type="password" required minLength={up ? 8 : undefined}
          placeholder={up ? "Password (8+ characters)" : "Password"}
          autoComplete={up ? "new-password" : "current-password"}
        />
        {up && role !== "volunteer" && (
          <input name="code" className="code" placeholder="Access code, e.g. A1B2-C3D4-E5F6" autoComplete="off" required />
        )}
        {err && <div className="err" role="alert">{err}</div>}
        <button disabled={busy}>{busy ? "Please wait…" : up ? "Create account" : "Sign in"}</button>
        <p className="mute fine">
          {up ? (
            <>Already have an account? <button type="button" className="swap" onClick={() => swap("in")}>Sign in</button></>
          ) : (
            <>New here? <button type="button" className="swap" onClick={() => swap("up")}>Create an account</button></>
          )}
        </p>
      </form>
    </main>
  );
}

/* ---------- dashboard ---------- */

function Trend({ a }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    api(`/areas/${a.id}/history`).then(setRows).catch(() => setRows([]));
  }, [a.id, a.last_ts]);
  if (!rows) return <p className="mute fine">Loading…</p>;
  if (!rows.length) return <p className="mute fine">No reports yet.</p>;
  const hi = Math.max(1, a.q_thr, ...rows.map((r) => r.q));
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 40 }} role="img" aria-label="Recent queue sizes">
        {rows.map((r) => (
          <i
            key={r.sk}
            title={`${r.q} waiting`}
            style={{ flex: 1, height: Math.max(6, (r.q / hi) * 100) + "%", borderRadius: 3, background: r.q >= a.q_thr ? COL.Busy : COL.Low, opacity: 0.85 }}
          />
        ))}
      </div>
      <small className="mute">Last {rows.length} reports, queue size. Red means at or over the limit of {a.q_thr}.</small>
    </div>
  );
}

function AreaCard({ a, i }) {
  const [open, setOpen] = useState(false);
  const c = COL[a.status] || "var(--idle)";
  return (
    <article className={"card area" + (a.status === "Busy" ? " busy" : "")} style={{ "--i": i }}>
      <div className="row">
        <div><h3>{a.name}</h3><small className="mute">{a.kind}</small></div>
        <span className="pill" style={{ "--c": c }}>{a.status}</span>
      </div>
      <div className="row gap">
        <Ring s={a.score} c={c} />
        <div className="stats">
          <span>Queue <b>{a.last_q ?? "–"}</b> of {a.q_thr}</span>
          <span>In area <b>{a.last_occ ?? "–"}</b> of {a.cap}</span>
          <small className="mute">Updated {ago(a.last_ts)}</small>
        </div>
      </div>
      {a.status === "Busy" && (
        <div className="alt">
          {a.alt?.length ? (
            <>Send people to {a.alt.map((x) => <b key={x.id}>{x.name} <em>({x.queue} waiting)</em></b>)}</>
          ) : (
            "No quieter area has reported yet."
          )}
        </div>
      )}
      <button className="ghost" style={{ marginTop: 14, padding: "6px 12px", fontSize: 13 }} onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide trend" : "Show trend"}
      </button>
      {open && <Trend a={a} />}
    </article>
  );
}

function Dashboard({ areas, alerts }) {
  const n = (...s) => areas.filter((a) => s.includes(a.status)).length;
  if (!areas.length) return <p className="card empty">No areas yet. Add venue areas in Setup to start tracking crowds.</p>;
  return (
    <>
      <div className="chips">
        <span style={{ "--c": COL.Busy }}>{n("Busy")} busy</span>
        <span style={{ "--c": COL.Moderate }}>{n("Moderate")} moderate</span>
        <span style={{ "--c": COL.Low }}>{n("Low")} low</span>
        {n("Stale", "No data") > 0 && <span style={{ "--c": "var(--idle)" }}>{n("Stale", "No data")} waiting for a report</span>}
      </div>
      <div className="grid">{areas.map((a, i) => <AreaCard key={a.id} a={a} i={i} />)}</div>
      <section className="card log">
        <h2>Alert history</h2>
        {alerts.length ? (
          alerts.map((x) => (
            <div key={x.sk}>
              <small className="mute">{new Date(x.sk.split("#")[1]).toLocaleTimeString()}</small>
              <span>{x.msg}</span>
            </div>
          ))
        ) : (
          <p className="mute">No alerts yet. Staff are notified when an area passes its threshold.</p>
        )}
      </section>
    </>
  );
}

/* ---------- send an update ---------- */

function Update({ areas, eid, flash, refresh }) {
  if (!areas.length) return <p className="card empty">No areas yet. An organizer can add them in Setup.</p>;
  const send = async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = Object.fromEntries(new FormData(f));
    try {
      const r = await api(`/areas/${b.area}/updates`, {
        method: "POST",
        body: { event_id: eid, queue: +b.queue, occupancy: +b.occupancy, note: b.note || "" },
      });
      flash(`${r.name} is now ${r.status}`);
      refresh();
    } catch (x) {
      flash(x.message);
    }
  };
  return (
    <form className="card form" onSubmit={send}>
      <h2>Send a crowd update</h2>
      <select name="area" required aria-label="Area">{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <label>People in the queue<input name="queue" type="number" min="0" defaultValue="0" required /></label>
      <label>People in the area<input name="occupancy" type="number" min="0" defaultValue="0" required /></label>
      <input name="note" placeholder="Note for organizers (optional)" maxLength="200" />
      <button>Send update</button>
    </form>
  );
}

/* ---------- setup (organizers and admins) ---------- */

function Setup({ eid, setEid, areas, reload, flash }) {
  const submit = (make, done) => async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await make(Object.fromEntries(new FormData(f)));
      f.reset();
      done(r);
    } catch (x) {
      flash(x.message);
    }
  };
  const remove = async (a) => {
    if (!confirm(`Remove "${a.name}"? Its past reports stay in the event summary.`)) return;
    try {
      await api(`/events/${eid}/areas/${a.id}`, { method: "DELETE" });
      flash("Area removed");
      reload();
    } catch (x) {
      flash(x.message);
    }
  };
  return (
    <>
      <div className="two">
        <form
          className="card form"
          onSubmit={submit(
            (b) => api("/events", { method: "POST", body: { name: b.name, venue: b.venue || "", sample: !!b.sample } }),
            (r) => { reload(); setEid(r.id); flash("Event created"); }
          )}
        >
          <h2>Create an event</h2>
          <input name="name" placeholder="Event name" required minLength="2" maxLength="80" />
          <input name="venue" placeholder="Venue" maxLength="120" />
          <label className="check"><input type="checkbox" name="sample" /> Load sample campus venue (gates, food counters, help desk)</label>
          <button>Create event</button>
        </form>
        <form
          className="card form"
          onSubmit={submit(
            (b) => api(`/events/${eid}/areas`, { method: "POST", body: { name: b.name, kind: b.kind, cap: +b.cap, q_thr: +b.q_thr } }),
            () => { reload(); flash("Area added"); }
          )}
        >
          <h2>Add a venue area</h2>
          <input name="name" placeholder="Area name, e.g. Food Counter 3" required maxLength="60" />
          <select name="kind" defaultValue="other" aria-label="Kind of area">
            {["gate", "food", "help", "restroom", "stage", "other"].map((k) => <option key={k}>{k}</option>)}
          </select>
          <label>Capacity (people)<input name="cap" type="number" min="1" defaultValue="100" required /></label>
          <label>Busy when queue reaches<input name="q_thr" type="number" min="1" defaultValue="25" required /></label>
          <button disabled={!eid}>Add area</button>
          {!eid && <small className="mute">Create an event first.</small>}
        </form>
      </div>
      {areas.length > 0 && (
        <section className="card log">
          <h2>Areas in this event</h2>
          {areas.map((a) => (
            <div key={a.id} style={{ justifyContent: "space-between", alignItems: "center" }}>
              <span>{a.name} <span className="mute">{a.kind}, capacity {a.cap}, busy at queue {a.q_thr}</span></span>
              <button className="ghost" style={{ padding: "6px 12px", fontSize: 13 }} onClick={() => remove(a)}>Remove</button>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

/* ---------- team (admins) ---------- */

function Team({ flash }) {
  const [t, setT] = useState(null);
  const load = useCallback(() => api("/team").then(setT).catch((x) => flash(x.message)), [flash]);
  useEffect(() => { load(); }, [load]);

  const copy = async (code) => {
    try { await navigator.clipboard.writeText(code); flash("Code copied"); } catch { flash(code); }
  };
  const rotate = async (role) => {
    if (!confirm(`Make a new ${role} code? The old one stops working right away.`)) return;
    try { setT(await api(`/team/codes/${role}`, { method: "POST" })); flash(`New ${role} code ready`); } catch (x) { flash(x.message); }
  };
  const add = async (e) => {
    e.preventDefault();
    const f = e.target;
    const b = Object.fromEntries(new FormData(f));
    try {
      await api("/users", { method: "POST", body: { username: b.username, password: b.password, role: b.role } });
      f.reset();
      flash(`${b.username.toLowerCase()} added`);
      load();
    } catch (x) { flash(x.message); }
  };

  if (!t) return <p className="mute">Loading team…</p>;
  return (
    <>
      <div className="two">
        <section className="card">
          <h2>Access codes</h2>
          <p className="mute">
            Give a code to a person so they can choose <b>Create account</b>, then <b>Organizer</b> or <b>Admin</b>, on the
            sign-in page. Volunteers need no code. Make a new code to stop the old one working.
          </p>
          {["organizer", "admin"].map((r) => (
            <div className="row" key={r} style={{ marginTop: 16, flexWrap: "wrap" }}>
              <div>
                <div className="mute" style={{ fontSize: 13 }}>{r} code</div>
                <code style={{ fontFamily: "ui-monospace, Menlo, Consolas, monospace", fontSize: 20, letterSpacing: ".08em" }}>{t.codes[r]}</code>
              </div>
              <div className="row">
                <button className="ghost" onClick={() => copy(t.codes[r])}>Copy</button>
                <button className="ghost" onClick={() => rotate(r)}>New code</button>
              </div>
            </div>
          ))}
        </section>
        <form className="card form" onSubmit={add}>
          <h2>Add a person directly</h2>
          <p className="mute">Skip the code: create the account yourself, then tell them the username and password.</p>
          <input name="username" placeholder="Username (3 to 30 characters)" required minLength="3" maxLength="30" autoComplete="off" />
          <input name="password" type="text" placeholder="Password (8+ characters)" required minLength="8" autoComplete="off" />
          <select name="role" defaultValue="volunteer" aria-label="Role">
            {ROLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button>Add person</button>
        </form>
      </div>
      <section className="card">
        <h2>People ({t.users.length})</h2>
        <table>
          <thead><tr><th>Username</th><th>Role</th></tr></thead>
          <tbody>{t.users.map((x) => <tr key={x.username}><td>{x.username}</td><td>{x.role}</td></tr>)}</tbody>
        </table>
      </section>
    </>
  );
}

/* ---------- reports (organizers and admins) ---------- */

function Report({ eid, flash }) {
  const [r, setR] = useState(null);
  useEffect(() => {
    setR(null);
    if (eid) api(`/events/${eid}/report`).then(setR).catch((x) => flash(x.message));
  }, [eid, flash]);
  const save = async () => {
    try {
      const d = await api(`/events/${eid}/report?save=true`);
      flash("Report saved to S3");
      window.open(d.url, "_blank", "noopener");
    } catch (x) { flash(x.message); }
  };
  if (!r) return <p className="mute">Loading report…</p>;
  const hi = Math.max(100, ...r.hourly.map((h) => h.score));
  return (
    <section className="card">
      <div className="row"><h2>Event summary</h2><button onClick={save}>Save to S3 and open</button></div>
      <p className="mute">{r.alerts} alerts and {r.areas.reduce((n, a) => n + a.reports, 0)} reports. Peak score per hour (UTC):</p>
      {r.hourly.length ? (
        <div className="bars">
          {r.hourly.map((h, i) => (
            <div key={h.hour} style={{ "--h": (h.score / hi) * 100 + "%", "--i": i, "--c": COL[level(h.score)] }}>
              <span>{h.score}</span><i /><small>{h.hour.slice(11)}h</small>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty">No reports yet.</p>
      )}
      <table>
        <thead><tr><th>Area</th><th>Reports</th><th>Peak score</th><th>Average queue</th></tr></thead>
        <tbody>{r.areas.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.reports}</td><td>{a.peak}</td><td>{a.avg_queue}</td></tr>)}</tbody>
      </table>
      <p className="mute fine">Score = 100 x the larger of (queue / queue limit) and (people / capacity). It is a coordination metric, not a safety certification.</p>
    </section>
  );
}

/* ---------- app shell ---------- */

export default function App() {
  const [u, setU] = useState(() => {
    try { return JSON.parse(localStorage.getItem("cc_u") || "null"); } catch { return null; }
  });
  const [tab, setTab] = useState("dash");
  const [events, setEvents] = useState([]);
  const [eid, setEid] = useState("");
  const [areas, setAreas] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [msg, setMsg] = useState("");
  const timer = useRef();
  const org = !!u && u.role !== "volunteer";
  const admin = !!u && u.role === "admin";

  const flash = useCallback((m) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(""), 3500);
  }, []);

  const reload = useCallback(
    () => api("/events").then((e) => { setEvents(e); setEid((c) => c || e[0]?.id || ""); }).catch(() => {}),
    []
  );
  const refresh = useCallback(() => {
    if (!eid) return;
    api(`/events/${eid}/status`).then(setAreas).catch(() => {});
    api(`/events/${eid}/alerts`).then(setAlerts).catch(() => {});
  }, [eid]);

  useEffect(() => { if (u) reload(); }, [u, reload]);
  useEffect(() => {
    if (!u) return;
    setAreas([]);
    setAlerts([]);
    refresh();
    const t = setInterval(refresh, 10000);
    return () => clearInterval(t);
  }, [u, eid, refresh]);

  const signOut = () => {
    localStorage.clear();
    setU(null); setTab("dash"); setEvents([]); setEid(""); setAreas([]); setAlerts([]);
  };

  if (!u) return <Login onIn={setU} />;

  const tabs = [
    ["dash", "Dashboard"],
    ["update", "Send update"],
    ...(org ? [["setup", "Setup"], ["report", "Reports"]] : []),
    ...(admin ? [["team", "Team"]] : []),
  ];
  const needsEvent = !["setup", "team"].includes(tab);

  return (
    <>
      <header className="top">
        <div className="brand">◎ CrowdCompass</div>
        <nav>
          {tabs.map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>
        <select value={eid} onChange={(e) => setEid(e.target.value)} aria-label="Event">
          {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <small className="mute">{u.username} ({u.role})</small>
        <button className="ghost" onClick={signOut}>Sign out</button>
      </header>
      <main key={tab} className="page">
        {!eid && needsEvent ? (
          <p className="card empty">{org ? "Create your first event in Setup." : "No events yet. Ask an organizer to create one."}</p>
        ) : tab === "dash" ? (
          <Dashboard areas={areas} alerts={alerts} />
        ) : tab === "update" ? (
          <Update areas={areas} eid={eid} flash={flash} refresh={refresh} />
        ) : tab === "setup" && org ? (
          <Setup eid={eid} setEid={setEid} areas={areas} reload={() => { reload(); refresh(); }} flash={flash} />
        ) : tab === "team" && admin ? (
          <Team flash={flash} />
        ) : tab === "report" && org ? (
          <Report eid={eid} flash={flash} />
        ) : null}
      </main>
      {msg && <div className="toast" role="status">{msg}</div>}
    </>
  );
}