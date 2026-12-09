import { useCallback, useEffect, useState } from "react";

async function api(path, opt = {}) {
  const r = await fetch("/api" + path, {
    ...opt,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + (localStorage.getItem("cc_t") || "") },
    body: opt.body && JSON.stringify(opt.body),
  });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== "/login") { localStorage.clear(); location.reload(); }
  if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Please check the values and try again");
  return d;
}
const COL = { Low: "var(--low)", Moderate: "var(--mod)", Busy: "var(--busy)" };
const level = (s) => (s < 60 ? "Low" : s < 100 ? "Moderate" : "Busy");
const ago = (t) => { if (!t) return "never"; const m = Math.round((Date.now() - new Date(t)) / 6e4); return m < 1 ? "just now" : m + " min ago"; };
const Ring = ({ s, c }) => <div className="ring" style={{ "--p": Math.min(s ?? 0, 100), "--c": c }}><b>{s ?? "–"}</b></div>;

function Login({ onIn }) {
  const [err, setErr] = useState("");
  const go = async (e) => {
    e.preventDefault();
    try {
      const d = await api("/login", { method: "POST", body: Object.fromEntries(new FormData(e.target)) });
      localStorage.setItem("cc_t", d.token); localStorage.setItem("cc_u", JSON.stringify(d)); onIn(d);
    } catch (x) { setErr(x.message); }
  };
  return (
    <main className="login">
      <form className="card glow" onSubmit={go}>
        <div className="brand">◎ CrowdCompass</div>
        <h1>Know where the crowd is heading.</h1>
        <p className="mute">Sign in to watch queues, share updates and steer people to quieter areas.</p>
        <input name="username" placeholder="Username" autoComplete="username" required />
        <input name="password" type="password" placeholder="Password" autoComplete="current-password" required />
        {err && <div className="err" role="alert">{err}</div>}
        <button>Sign in</button>
      </form>
    </main>
  );
}

function AreaCard({ a, i }) {
  const c = COL[a.status] || "var(--idle)";
  return (
    <article className={"card area" + (a.status === "Busy" ? " busy" : "")} style={{ "--i": i }}>
      <div className="row"><div><h3>{a.name}</h3><small className="mute">{a.kind}</small></div><span className="pill" style={{ "--c": c }}>{a.status}</span></div>
      <div className="row gap"><Ring s={a.score} c={c} />
        <div className="stats">
          <span>Queue <b>{a.last_q ?? "–"}</b> of {a.q_thr}</span>
          <span>In area <b>{a.last_occ ?? "–"}</b> of {a.cap}</span>
          <small className="mute">Updated {ago(a.last_ts)}</small>
        </div>
      </div>
      {a.status === "Busy" && (
        <div className="alt">{a.alt.length ? <>Send people to {a.alt.map((x) => <b key={x.id}>{x.name} <em>({x.queue} waiting)</em></b>)}</> : "No quieter area has reported yet."}</div>
      )}
    </article>
  );
}

function Dashboard({ areas, alerts }) {
  const n = (s) => areas.filter((a) => a.status === s).length;
  if (!areas.length) return <p className="card empty">No areas yet. Add venue areas in Setup to start tracking crowds.</p>;
  return (
    <>
      <div className="chips"><span style={{ "--c": COL.Busy }}>{n("Busy")} busy</span><span style={{ "--c": COL.Moderate }}>{n("Moderate")} moderate</span><span style={{ "--c": COL.Low }}>{n("Low")} low</span></div>
      <div className="grid">{areas.map((a, i) => <AreaCard key={a.id} a={a} i={i} />)}</div>
      <section className="card log"><h2>Alert history</h2>
        {alerts.length ? alerts.map((x) => <div key={x.sk}><small className="mute">{new Date(x.sk.split("#")[1]).toLocaleTimeString()}</small><span>{x.msg}</span></div>) : <p className="mute">No alerts yet. Volunteers are notified when an area passes its threshold.</p>}
      </section>
    </>
  );
}

function Update({ areas, eid, flash, refresh }) {
  const send = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try {
      const r = await api(`/areas/${b.area}/updates`, { method: "POST", body: { event_id: eid, queue: +b.queue, occupancy: +b.occupancy, note: b.note } });
      flash(`${r.name} is now ${r.status}`); refresh();
    } catch (x) { flash(x.message); }
  };
  return (
    <form className="card form" onSubmit={send}>
      <h2>Send a crowd update</h2>
      <select name="area" required>{areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <label>People in the queue<input name="queue" type="number" min="0" defaultValue="0" required /></label>
      <label>People in the area<input name="occupancy" type="number" min="0" defaultValue="0" required /></label>
      <input name="note" placeholder="Note for organizers (optional)" maxLength="200" />
      <button>Send update</button>
    </form>
  );
}

function Setup({ eid, setEid, reload, flash }) {
  const post = (path, done) => async (e) => {
    e.preventDefault(); const f = e.target;
    try { const r = await api(path, { method: "POST", body: Object.fromEntries(new FormData(f)) }); f.reset(); done(r); } catch (x) { flash(x.message); }
  };
  return (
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
  );
}

function Report({ eid, flash }) {
  const [r, setR] = useState(null);
  useEffect(() => { if (eid) api(`/events/${eid}/report`).then(setR).catch((x) => flash(x.message)); }, [eid]);
  const save = async () => { try { const d = await api(`/events/${eid}/report?save=true`); flash("Report saved to S3"); window.open(d.url, "_blank", "noopener"); } catch (x) { flash(x.message); } };
  if (!r) return <p className="mute">Loading report…</p>;
  const hi = Math.max(100, ...r.hourly.map((h) => h.score));
  return (
    <section className="card">
      <div className="row"><h2>Event summary</h2><button onClick={save}>Save to S3 and open</button></div>
      <p className="mute">{r.alerts} alerts and {r.areas.reduce((n, a) => n + a.reports, 0)} reports. Peak score per hour (UTC):</p>
      {r.hourly.length ? <div className="bars">{r.hourly.map((h, i) => <div key={h.hour} style={{ "--h": (h.score / hi) * 100 + "%", "--i": i, "--c": COL[level(h.score)] }}><span>{h.score}</span><i /><small>{h.hour.slice(11)}h</small></div>)}</div> : <p className="empty">No reports yet.</p>}
      <table><thead><tr><th>Area</th><th>Reports</th><th>Peak score</th><th>Average queue</th></tr></thead>
        <tbody>{r.areas.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.reports}</td><td>{a.peak}</td><td>{a.avg_queue}</td></tr>)}</tbody></table>
      <p className="mute fine">Score = 100 x the larger of (queue / queue limit) and (people / capacity). It is a coordination metric, not a safety certification.</p>
    </section>
  );
}

export default function App() {
  const [u, setU] = useState(() => JSON.parse(localStorage.getItem("cc_u") || "null"));
  const [tab, setTab] = useState("dash");
  const [events, setEvents] = useState([]);
  const [eid, setEid] = useState("");
  const [areas, setAreas] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [msg, setMsg] = useState("");
  const org = u && u.role !== "volunteer";
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3500); };
  const reload = useCallback(() => api("/events").then((e) => { setEvents(e); setEid((c) => c || e[0]?.id || ""); }).catch(() => {}), []);
  const refresh = useCallback(() => {
    if (!eid) return;
    api(`/events/${eid}/status`).then(setAreas).catch(() => {});
    api(`/events/${eid}/alerts`).then(setAlerts).catch(() => {});
  }, [eid]);
  useEffect(() => { if (u) reload(); }, [u, reload]);
  useEffect(() => { refresh(); const t = setInterval(refresh, 10000); return () => clearInterval(t); }, [refresh]);
  if (!u) return <Login onIn={setU} />;
  const tabs = [["dash", "Dashboard"], ["update", "Send update"], ...(org ? [["setup", "Setup"], ["report", "Reports"]] : [])];
  return (
    <>
      <header className="top">
        <div className="brand">◎ CrowdCompass</div>
        <nav>{tabs.map(([k, l]) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</nav>
        <select value={eid} onChange={(e) => setEid(e.target.value)} aria-label="Event">{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <button className="ghost" onClick={() => { localStorage.clear(); setU(null); }}>Sign out</button>
      </header>
      <main key={tab} className="page">
        {!eid && tab !== "setup" ? <p className="card empty">{org ? "Create your first event in Setup." : "No events yet. Ask an organizer to create one."}</p>
          : tab === "dash" ? <Dashboard areas={areas} alerts={alerts} />
          : tab === "update" ? <Update areas={areas} eid={eid} flash={flash} refresh={refresh} />
          : tab === "setup" ? <Setup eid={eid} setEid={setEid} reload={() => { reload(); refresh(); }} flash={flash} />
          : <Report eid={eid} flash={flash} />}
      </main>
      {msg && <div className="toast" role="status">{msg}</div>}
    </>
  );
}
