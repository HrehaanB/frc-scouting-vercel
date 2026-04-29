import React, { useEffect, useMemo, useState } from "react";
import { BarChart3, ClipboardList, Download, RefreshCw, Save, Search, Star, Trash2, Upload, Users } from "lucide-react";

const STORAGE_KEY = "frc-2026-rebuilt-scouting-v3";
const DEFAULT_SHEETS_URL = "https://script.google.com/macros/s/AKfycbxlAOhWhcr0Ig-yVkiPbOU8d2DHLDQ3UWbY2w4_NxP-VxXblbqLlmRGxpQaKf_wJ9Ce7w/exec";
const DEFAULT_SYNC_STATUS = "Local save only";

const scoringDefaults = {
  fuelActivePoint: 1,
  autoTowerLevel1: 15,
  teleTowerLevel1: 10,
  teleTowerLevel2: 20,
  teleTowerLevel3: 30,
  penaltyPoint: -5,
};

const percentOptions = ["", "25%", "50%", "75%", "100%", "110%"];
const startingPoseOptions = ["", "Left bump", "Left trench", "Center", "Right bump", "Right trench"];
const pathOptions = ["", "Bump", "Trench", "Robot doesn't move"];
const returnPathOptions = ["", "Bump", "Trench", "Doesn't return", "Unknown"];
const passTargetOptions = ["", "Partner robot", "Alliance Hub side", "Trench", "Bump", "Neutral Zone", "Other"];
const autoClimbOptions = ["", "None", "Level 1", "Failed"];
const teleClimbOptions = ["", "None", "Level 1", "Level 2", "Level 3", "Failed"];
const teleShiftNames = ["Transition shift", "Shift 1", "Shift 2", "Shift 3", "Shift 4", "Endgame"];
const actionOptions = ["Score", "Pass", "Starve", "Bulldoze", "Defense", "Collect", "Clear traffic", "Other"];

const emptyAutoCycle = {
  toNeutralZone: "",
  hopperFill: "",
  staysOnSide: false,
  crossesCenterLine: false,
  passesAuto: false,
  passTarget: "",
  returnFromNeutralZone: "",
  shotAccuracy: "",
};

const emptyTeleShift = { actions: [], hopperFill: "", actionAccuracy: "", notes: "" };

function freshForm() {
  return {
    id: "",
    reportType: "match",
    createdAt: "",
    scoutName: "",
    eventName: "",
    matchNumber: "",
    teamNumber: "",
    alliance: "",
    station: "",
    startingPose: "",
    autoCycles: [structuredClone(emptyAutoCycle), structuredClone(emptyAutoCycle), structuredClone(emptyAutoCycle)],
    autoClimbed: false,
    autoClimbLevel: "",
    autoClimbTime: "",
    wonAuto: "",
    teleopShifts: Object.fromEntries(teleShiftNames.map((n) => [n, structuredClone(emptyTeleShift)])),
    endgameClimbed: false,
    endgameClimbLevel: "",
    endgameClimbTime: "",
    driverSkill: "",
    sotm: false,
    penaltyCount: 0,
    brokeDown: false,
    tipped: false,
    yellowCard: false,
    redCard: false,
    picklistFlag: false,
    strategyNotes: "",
    issueNotes: "",
    pitNotes: "",
  };
}

const cx = (...c) => c.filter(Boolean).join(" ");
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const pct = (v) => (!v ? 0 : num(String(v).replace("%", "")) / 100);
const filled = (v) => Array.isArray(v) ? v.length > 0 : typeof v === "boolean" ? v : v !== undefined && v !== null && String(v).trim() !== "";

function getShiftStatus(wonAuto, shiftName) {
  if (shiftName === "Transition shift" || shiftName === "Endgame") return "Both active";
  if (!wonAuto || wonAuto === "Unknown") return "Set won auto";
  const wonPattern = { "Shift 1": "Inactive", "Shift 2": "Active", "Shift 3": "Inactive", "Shift 4": "Active" };
  const lostPattern = { "Shift 1": "Active", "Shift 2": "Inactive", "Shift 3": "Active", "Shift 4": "Inactive" };
  return wonAuto === "Yes" ? wonPattern[shiftName] : lostPattern[shiftName];
}

function estimateAutoFuel(row) {
  const capacity = 8;
  return (row.autoCycles || []).reduce((sum, c) => c.passesAuto ? sum : sum + capacity * pct(c.hopperFill) * pct(c.shotAccuracy), 0);
}

function estimateTeleFuel(row) {
  const capacity = 8;
  return teleShiftNames.reduce((sum, name) => {
    const s = row.teleopShifts?.[name] || emptyTeleShift;
    const status = getShiftStatus(row.wonAuto, name);
    const active = status === "Active" || status === "Both active";
    if (!active || !(s.actions || []).includes("Score")) return sum;
    return sum + capacity * pct(s.hopperFill) * pct(s.actionAccuracy);
  }, 0);
}

function estimateScore(row, scoring = scoringDefaults) {
  const autoTower = row.autoClimbed && row.autoClimbLevel === "Level 1" ? scoring.autoTowerLevel1 : 0;
  let teleTower = 0;
  if (row.endgameClimbed) {
    if (row.endgameClimbLevel === "Level 1") teleTower = scoring.teleTowerLevel1;
    if (row.endgameClimbLevel === "Level 2") teleTower = scoring.teleTowerLevel2;
    if (row.endgameClimbLevel === "Level 3") teleTower = scoring.teleTowerLevel3;
  }
  return Math.round((estimateAutoFuel(row) + estimateTeleFuel(row) + autoTower + teleTower + num(row.penaltyCount) * scoring.penaltyPoint) * 10) / 10;
}

function getTeamSummary(rows, scoring) {
  const byTeam = new Map();
  rows.filter(r => r.reportType !== "pit").forEach((r) => {
    const team = String(r.teamNumber || "Unknown");
    const cur = byTeam.get(team) || { team, matches: 0, score: 0, autoFuel: 0, teleFuel: 0, climbs: 0, driver: 0, sotm: 0, issues: 0 };
    cur.matches += 1;
    cur.score += estimateScore(r, scoring);
    cur.autoFuel += estimateAutoFuel(r);
    cur.teleFuel += estimateTeleFuel(r);
    cur.climbs += r.endgameClimbed ? 1 : 0;
    cur.driver += num(r.driverSkill);
    cur.sotm += r.sotm ? 1 : 0;
    cur.issues += r.brokeDown || r.tipped ? 1 : 0;
    byTeam.set(team, cur);
  });
  return [...byTeam.values()].map(t => ({
    ...t,
    avgScore: t.matches ? t.score / t.matches : 0,
    avgFuel: t.matches ? (t.autoFuel + t.teleFuel) / t.matches : 0,
    avgAutoFuel: t.matches ? t.autoFuel / t.matches : 0,
    avgTeleFuel: t.matches ? t.teleFuel / t.matches : 0,
    climbRate: t.matches ? Math.round((t.climbs / t.matches) * 100) : 0,
    avgDriver: t.matches ? t.driver / t.matches : 0,
  })).sort((a,b) => b.avgScore - a.avgScore);
}

function downloadFile(filename, content, mime = "text/plain") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function flatten(row, scoring) {
  const out = { ...row, autoCycles: undefined, teleopShifts: undefined, estimatedScore: estimateScore(row, scoring), estimatedAutoFuel: estimateAutoFuel(row), estimatedTeleFuel: estimateTeleFuel(row) };
  (row.autoCycles || []).forEach((c, i) => Object.entries(c).forEach(([k, v]) => out[`autoCycle${i+1}_${k}`] = Array.isArray(v) ? v.join("; ") : v));
  teleShiftNames.forEach((name) => {
    const s = row.teleopShifts?.[name] || emptyTeleShift;
    const key = name.replace(/\s/g, "");
    out[`${key}_status`] = getShiftStatus(row.wonAuto, name);
    out[`${key}_actions`] = (s.actions || []).join("; ");
    out[`${key}_hopperFill`] = s.hopperFill;
    out[`${key}_actionAccuracy`] = s.actionAccuracy;
    out[`${key}_notes`] = s.notes;
  });
  return out;
}

function toCsv(rows, scoring) {
  const flat = rows.map(r => flatten(r, scoring));
  const headers = [...new Set(flat.flatMap(r => Object.keys(r)))];
  const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  return [headers.join(","), ...flat.map(r => headers.map(h => esc(r[h])).join(","))].join("\n");
}

function Input({ value, className = "", ...props }) {
  const isFilled = filled(value);
  return <input {...props} value={value} className={cx("w-full rounded-xl border px-3 py-2 outline-none transition placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20", isFilled ? "border-blue-400 bg-blue-100 text-slate-950" : "border-slate-700 bg-slate-950 text-white", className)} />;
}
function Select({ value, className = "", children, ...props }) {
  const isFilled = filled(value);
  return <select {...props} value={value} className={cx("w-full rounded-xl border px-3 py-2 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20", isFilled ? "border-blue-400 bg-blue-100 text-slate-950" : "border-slate-700 bg-slate-950 text-white", className)}>{children}</select>;
}
function Textarea({ value, className = "", ...props }) {
  const isFilled = filled(value);
  return <textarea {...props} value={value} className={cx("w-full rounded-xl border px-3 py-2 outline-none transition placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20", isFilled ? "border-blue-400 bg-blue-100 text-slate-950" : "border-slate-700 bg-slate-950 text-white", className)} />;
}
function Field({ label, hint, children }) {
  return <label className="block"><span className="text-sm font-medium text-slate-200">{label}</span><div className="mt-1">{children}</div>{hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}</label>;
}
function SectionCard({ children, className = "" }) {
  return <div className={cx("rounded-3xl border border-slate-800 bg-slate-900 p-5 shadow-sm", className)}>{children}</div>;
}
function Toggle({ checked, onChange, label }) {
  return <button type="button" onClick={() => onChange(!checked)} className={cx("flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition", checked ? "border-blue-600 bg-blue-700 text-white" : "border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-900")}><span className="text-sm font-medium">{label}</span><span className={cx("h-5 w-9 rounded-full p-0.5 transition", checked ? "bg-white/20" : "bg-slate-700")}><span className={cx("block h-4 w-4 rounded-full bg-white shadow transition", checked ? "translate-x-4" : "translate-x-0")} /></span></button>;
}
function Counter({ label, value, onChange }) {
  const n = num(value);
  return <div className={cx("rounded-2xl border p-3", n > 0 ? "border-blue-600 bg-blue-900/35" : "border-slate-800 bg-slate-900")}><p className="text-sm font-medium text-slate-200">{label}</p><div className="mt-2 flex items-center gap-2"><button type="button" onClick={() => onChange(Math.max(0, n - 1))} className="h-10 w-10 rounded-xl border border-slate-700 bg-slate-950 text-xl font-semibold text-white hover:bg-slate-800">−</button><Input type="number" min="0" value={value} onChange={(e) => onChange(e.target.value)} className="text-center font-semibold" /><button type="button" onClick={() => onChange(n + 1)} className="h-10 w-10 rounded-xl border border-slate-700 bg-slate-950 text-xl font-semibold text-white hover:bg-slate-800">+</button></div></div>;
}
function SliderField({ label, value, onChange }) {
  const touched = filled(value);
  return <Field label={label} hint={touched ? `${value}/5` : "Not scored yet"}><input type="range" min="1" max="5" value={touched ? value : 3} onChange={(e) => onChange(e.target.value)} className={cx("w-full", touched ? "accent-blue-500" : "accent-red-600")} /></Field>;
}
function PercentSelect({ label, value, onChange, hint }) {
  return <Field label={label} hint={hint}><Select value={value} onChange={(e) => onChange(e.target.value)}>{percentOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field>;
}
function RedTile({ label, value }) {
  return <div className="rounded-2xl border border-red-700 bg-red-900/30 p-3 text-center"><p className="text-xs text-red-200">{label}</p><p className="text-2xl font-black text-white">{value}</p></div>;
}
function StatCard({ label, value, sub, icon: Icon }) {
  return <div className="rounded-2xl border border-red-700 bg-red-900/35 p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><div><p className="text-sm text-red-200">{label}</p><p className="mt-1 text-2xl font-bold text-white">{value}</p></div>{Icon && <div className="rounded-2xl bg-red-950/70 p-3"><Icon className="h-5 w-5 text-red-300" /></div>}</div>{sub && <p className="mt-2 text-xs text-red-200">{sub}</p>}</div>;
}

export default function App() {
  const [tab, setTab] = useState("Match Scout");
  const [form, setForm] = useState(freshForm());
  const [rows, setRows] = useState([]);
  const [query, setQuery] = useState("");
  const [scoring, setScoring] = useState(scoringDefaults);
  const [sheetsUrl, setSheetsUrl] = useState(DEFAULT_SHEETS_URL);
  const [syncStatus, setSyncStatus] = useState(DEFAULT_SYNC_STATUS);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      if (saved.rows) setRows(saved.rows);
      if (saved.form) setForm({ ...freshForm(), ...saved.form });
      if (saved.scoring) setScoring({ ...scoringDefaults, ...saved.scoring });
      if (saved.sheetsUrl || DEFAULT_SHEETS_URL) setSheetsUrl(saved.sheetsUrl || DEFAULT_SHEETS_URL);
    } catch {}
  }, []);

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify({ rows, form, scoring, sheetsUrl })), [rows, form, scoring, sheetsUrl]);
  useEffect(() => { if (sheetsUrl.trim()) pullFromGoogleSheets(false); }, [sheetsUrl]);

  const update = (key, value) => setForm(prev => ({ ...prev, [key]: value }));
  const updateAuto = (i, key, value) => setForm(prev => ({ ...prev, autoCycles: prev.autoCycles.map((c, idx) => idx === i ? { ...c, [key]: value } : c) }));
  const updateShift = (name, key, value) => setForm(prev => ({ ...prev, teleopShifts: { ...prev.teleopShifts, [name]: { ...prev.teleopShifts[name], [key]: value } } }));
  const toggleAction = (name, action) => {
    const current = form.teleopShifts[name]?.actions || [];
    updateShift(name, "actions", current.includes(action) ? current.filter(a => a !== action) : [...current, action]);
  };

  const postToGoogleSheets = async (saved) => {
    if (!sheetsUrl.trim()) { setSyncStatus("Saved locally · Google Sheets URL not set"); return; }
    setSyncStatus("Syncing to Google Sheets…");
    try {
      await fetch(sheetsUrl.trim(), { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(saved) });
      setSyncStatus(`Saved locally · Sent to Google Sheets at ${new Date().toLocaleTimeString()}`);
    } catch (e) { console.error(e); setSyncStatus("Saved locally · Google Sheets sync failed"); }
  };
  const pullFromGoogleSheets = async (showAlert = true) => {
    if (!sheetsUrl.trim()) { setSyncStatus("Google Sheets URL not set"); return; }
    setSyncStatus("Pulling rows from Google Sheets…");
    try {
      const res = await fetch(`${sheetsUrl.trim()}?mode=read&ts=${Date.now()}`);
      const data = await res.json();
      if (Array.isArray(data.rows)) { setRows(data.rows); setSyncStatus(`Pulled ${data.rows.length} rows from Google Sheets`); if (showAlert) alert(`Pulled ${data.rows.length} rows from Google Sheets.`); }
      else setSyncStatus("Pull failed · Apps Script did not return rows");
    } catch (e) { console.error(e); setSyncStatus("Pull failed · check Apps Script doGet/deployment"); }
  };
  const saveReport = async (type) => {
    const saved = { ...form, id: form.id || crypto.randomUUID(), reportType: type, createdAt: new Date().toISOString(), estimatedScore: type === "match" ? estimateScore(form, scoring) : "" };
    setRows(prev => [saved, ...prev.filter(r => r.id !== saved.id)]);
    await postToGoogleSheets(saved);
    setForm(prev => ({ ...freshForm(), scoutName: prev.scoutName, eventName: prev.eventName, alliance: prev.alliance, station: prev.station, matchNumber: type === "match" && prev.matchNumber ? String(num(prev.matchNumber) + 1) : "" }));
  };
  const importJson = async (file) => {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data)) setRows(data); else { if (Array.isArray(data.rows)) setRows(data.rows); if (data.scoring) setScoring({ ...scoringDefaults, ...data.scoring }); if (data.sheetsUrl) setSheetsUrl(data.sheetsUrl); }
      setSyncStatus("Imported JSON backup");
    } catch { alert("Import failed. Make sure this is a valid JSON backup."); }
  };
  const resetAll = () => { if (confirm("Delete all local scouting data on this device?")) { setRows([]); setForm(freshForm()); setScoring(scoringDefaults); setSyncStatus(DEFAULT_SYNC_STATUS); localStorage.removeItem(STORAGE_KEY); } };

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(r => !q || [r.teamNumber, r.matchNumber, r.eventName, r.scoutName, r.strategyNotes, r.issueNotes, r.pitNotes].some(v => String(v || "").toLowerCase().includes(q))).sort((a,b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  }, [rows, query]);
  const summaries = useMemo(() => getTeamSummary(rows, scoring), [rows, scoring]);
  const autoFuel = estimateAutoFuel(form), teleFuel = estimateTeleFuel(form), estimate = estimateScore(form, scoring);
  const totals = useMemo(() => ({ entries: rows.length, teams: new Set(rows.map(r => r.teamNumber).filter(Boolean)).size, avgScore: rows.filter(r => r.reportType !== "pit").length ? rows.filter(r => r.reportType !== "pit").reduce((s,r) => s + estimateScore(r, scoring), 0) / rows.filter(r => r.reportType !== "pit").length : 0, sotm: rows.filter(r => r.sotm).length }), [rows, scoring]);

  const AutoCycle = ({ index }) => {
    const c = form.autoCycles[index];
    return <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><h3 className="text-lg font-black text-white">Cycle {index + 1}</h3><div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Field label="How they go to the neutral zone"><Select value={c.toNeutralZone} onChange={e => updateAuto(index, "toNeutralZone", e.target.value)}>{pathOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field>
      <PercentSelect label="How much they collect" value={c.hopperFill} onChange={v => updateAuto(index, "hopperFill", v)} hint="Percent of hopper." />
      <Toggle checked={c.staysOnSide} onChange={v => updateAuto(index, "staysOnSide", v)} label="Stays on their side" />
      <Toggle checked={c.crossesCenterLine} onChange={v => updateAuto(index, "crossesCenterLine", v)} label="Crosses center line" />
      <Toggle checked={c.passesAuto} onChange={v => updateAuto(index, "passesAuto", v)} label="Passes during auto" />
      {c.passesAuto ? <Field label="Where do they pass to?"><Select value={c.passTarget} onChange={e => updateAuto(index, "passTarget", e.target.value)}>{passTargetOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field> : <><Field label="How they come back from neutral zone"><Select value={c.returnFromNeutralZone} onChange={e => updateAuto(index, "returnFromNeutralZone", e.target.value)}>{returnPathOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field><PercentSelect label="Shots they score" value={c.shotAccuracy} onChange={v => updateAuto(index, "shotAccuracy", v)} hint="0–100% style; 110% available for over-performing full hopper." /></>}
    </div></div>;
  };

  const Shift = ({ name }) => {
    const s = form.teleopShifts[name];
    const status = getShiftStatus(form.wonAuto, name);
    return <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"><h3 className="font-black text-white">{name}</h3><span className={cx("w-fit rounded-full px-2 py-1 text-xs font-bold", status === "Active" || status === "Both active" ? "bg-blue-900/50 text-blue-200" : status === "Inactive" ? "bg-red-900/40 text-red-200" : "bg-slate-800 text-slate-300")}>{status}</span></div><div className="mt-3 flex flex-wrap gap-2">{actionOptions.map(a => <button key={a} type="button" onClick={() => toggleAction(name, a)} className={cx("rounded-xl border px-3 py-2 text-sm font-bold transition", (s.actions || []).includes(a) ? "border-blue-600 bg-blue-700 text-white" : "border-red-700 bg-red-900/25 text-red-200 hover:bg-red-900/40")}>{a}</button>)}</div><div className="mt-4 grid gap-4 md:grid-cols-2"><PercentSelect label="Hopper fill before action" value={s.hopperFill} onChange={v => updateShift(name, "hopperFill", v)} /><PercentSelect label="Action accuracy" value={s.actionAccuracy} onChange={v => updateShift(name, "actionAccuracy", v)} /></div><div className="mt-4"><Field label="Shift notes"><Textarea value={s.notes} onChange={e => updateShift(name, "notes", e.target.value)} rows={2} placeholder="N/A details…" /></Field></div></div>;
  };

  return <div className="min-h-screen bg-slate-950 text-slate-100"><div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
    <header className="overflow-hidden rounded-3xl border border-blue-700 bg-blue-800 text-white shadow-xl"><div className="p-6 sm:p-8"><div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between"><div><p className="text-sm uppercase tracking-[0.3em] text-slate-200">FRC 2026 REBUILT</p><h1 className="mt-2 text-3xl font-black sm:text-5xl">Scouting Command Center</h1><p className="mt-3 max-w-3xl text-slate-200">Manual-aligned points, N/A fields, auto cycle tracking, teleop shift tracking, and Google Sheets sync.</p></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:min-w-[520px]"><StatCard label="Entries" value={totals.entries} sub="all reports" icon={ClipboardList} /><StatCard label="Teams" value={totals.teams} sub="unique" icon={Users} /><StatCard label="Avg Est." value={totals.avgScore.toFixed(1)} sub="match pts" icon={BarChart3} /><StatCard label="SOTM" value={totals.sotm} sub="tags" icon={Star} /></div></div></div></header>
    <nav className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-5">{["Match Scout", "Pit Scout", "Dashboard", "Entries", "Settings"].map(n => <button key={n} onClick={() => setTab(n)} className={cx("rounded-2xl px-4 py-3 text-sm font-bold shadow-sm transition", tab === n ? "bg-blue-700 text-white" : "border border-slate-800 bg-slate-900 text-red-300 hover:bg-slate-800")}>{n}</button>)}</nav>

    {tab === "Match Scout" && <main className="mt-5 grid gap-5 lg:grid-cols-[1fr_360px]"><section className="space-y-5">
      <SectionCard><h2 className="text-xl font-black text-white">Initial Details</h2><p className="mt-1 text-sm text-slate-400">All fields are N/A. Filled fields turn light blue.</p><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Field label="Scout name"><Input value={form.scoutName} onChange={e => update("scoutName", e.target.value)} placeholder="N/A" /></Field><Field label="Event"><Input value={form.eventName} onChange={e => update("eventName", e.target.value)} placeholder="N/A" /></Field><Field label="Match #"><Input type="number" value={form.matchNumber} onChange={e => update("matchNumber", e.target.value)} placeholder="N/A" /></Field><Field label="Team #"><Input type="number" value={form.teamNumber} onChange={e => update("teamNumber", e.target.value)} placeholder="N/A" /></Field><Field label="Alliance"><Select value={form.alliance} onChange={e => update("alliance", e.target.value)}><option value="">N/A</option><option>Red</option><option>Blue</option></Select></Field><Field label="Station"><Select value={form.station} onChange={e => update("station", e.target.value)}><option value="">N/A</option>{["R1","R2","R3","B1","B2","B3"].map(s => <option key={s}>{s}</option>)}</Select></Field><Field label="Starting pose"><Select value={form.startingPose} onChange={e => update("startingPose", e.target.value)}>{startingPoseOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field></div></SectionCard>
      <SectionCard><h2 className="text-xl font-black text-white">Autonomous</h2><p className="mt-1 text-sm text-slate-400">Auto Fuel estimate = hopper fill × shot accuracy × 8 Fuel. Auto Tower points only count Level 1.</p><div className="mt-4 space-y-4">{[0,1,2].map(i => <AutoCycle key={i} index={i} />)}</div><div className="mt-5 grid gap-4 md:grid-cols-3"><Toggle checked={form.autoClimbed} onChange={v => update("autoClimbed", v)} label="Did they climb in auto?" /><Field label="Auto climb level"><Select value={form.autoClimbLevel} onChange={e => update("autoClimbLevel", e.target.value)}>{autoClimbOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field><Field label="Auto climb time, sec"><Input type="number" value={form.autoClimbTime} onChange={e => update("autoClimbTime", e.target.value)} placeholder="N/A" /></Field></div></SectionCard>
      <SectionCard><h2 className="text-xl font-black text-white">Teleop</h2><p className="mt-1 text-sm text-slate-400">If they won auto, Shift 1 starts inactive for their Hub. If they lost auto, Shift 1 starts active.</p><div className="mt-4 grid gap-4 md:grid-cols-2"><Field label="Did they win auto?"><Select value={form.wonAuto} onChange={e => update("wonAuto", e.target.value)}><option value="">N/A</option><option>Yes</option><option>No</option><option>Unknown</option></Select></Field><SliderField label="Driver skill" value={form.driverSkill} onChange={v => update("driverSkill", v)} /></div><div className="mt-5 grid gap-4">{teleShiftNames.map(n => <Shift key={n} name={n} />)}</div><div className="mt-5 grid gap-4 md:grid-cols-3"><Toggle checked={form.endgameClimbed} onChange={v => update("endgameClimbed", v)} label="Endgame climb?" /><Field label="Endgame climb level"><Select value={form.endgameClimbLevel} onChange={e => update("endgameClimbLevel", e.target.value)}>{teleClimbOptions.map(o => <option key={o} value={o}>{o || "N/A"}</option>)}</Select></Field><Field label="Endgame climb time, sec"><Input type="number" value={form.endgameClimbTime} onChange={e => update("endgameClimbTime", e.target.value)} placeholder="N/A" /></Field></div></SectionCard>
      <SectionCard><h2 className="text-xl font-black text-white">Final Notes</h2><div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4"><Toggle checked={form.sotm} onChange={v => update("sotm", v)} label="SOTM" /><Toggle checked={form.picklistFlag} onChange={v => update("picklistFlag", v)} label="Picklist flag" /><Toggle checked={form.brokeDown} onChange={v => update("brokeDown", v)} label="Broke down" /><Toggle checked={form.tipped} onChange={v => update("tipped", v)} label="Tipped" /><Toggle checked={form.yellowCard} onChange={v => update("yellowCard", v)} label="Yellow card" /><Toggle checked={form.redCard} onChange={v => update("redCard", v)} label="Red card" /><Counter label="Penalties" value={form.penaltyCount} onChange={v => update("penaltyCount", v)} /></div><div className="mt-4 grid gap-4 md:grid-cols-2"><Field label="Strategy notes"><Textarea rows={4} value={form.strategyNotes} onChange={e => update("strategyNotes", e.target.value)} placeholder="N/A strategy notes…" /></Field><Field label="Warnings"><Textarea rows={4} value={form.issueNotes} onChange={e => update("issueNotes", e.target.value)} placeholder="N/A warnings…" /></Field></div></SectionCard>
    </section><aside className="space-y-5 lg:sticky lg:top-5 lg:self-start"><SectionCard><h2 className="text-xl font-black text-white">Live Estimate</h2><p className="mt-2 text-sm text-slate-400">Uses active-Hub Fuel = 1 point and Tower values from REBUILT. Inactive Hub scoring is 0.</p><p className="mt-2 rounded-xl border border-red-800 bg-red-900/30 px-3 py-2 text-xs font-medium text-red-200">{syncStatus}</p><div className="mt-5 rounded-3xl border border-blue-700 bg-blue-800 p-5 text-white"><p className="text-sm uppercase tracking-[0.25em] text-slate-200">Estimated contribution</p><p className="mt-2 text-6xl font-black">{estimate}</p><p className="mt-2 text-sm text-slate-200">Fuel estimates are scouting estimates, not official scorekeeping.</p></div><div className="mt-4 grid grid-cols-2 gap-3"><RedTile label="Auto Fuel" value={autoFuel.toFixed(1)} /><RedTile label="Tele Fuel" value={teleFuel.toFixed(1)} /><RedTile label="Auto Climb" value={form.autoClimbLevel || "—"} /><RedTile label="Endgame" value={form.endgameClimbLevel || "—"} /></div><button onClick={() => saveReport("match")} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 py-3 font-bold text-white hover:bg-blue-800"><Save className="h-5 w-5" /> Submit match</button><button onClick={() => setForm(prev => ({ ...freshForm(), scoutName: prev.scoutName, eventName: prev.eventName }))} className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 font-bold text-slate-200 hover:bg-slate-800"><RefreshCw className="h-5 w-5" /> Clear form</button></SectionCard><SectionCard><h3 className="font-black text-white">Fast strategy tags</h3><div className="mt-3 flex flex-wrap gap-2">{["SOTM", "Elite scorer", "Fast cycles", "Reliable climb", "Great defense", "Starves well", "Strong bulldoze", "Good passer", "Inconsistent", "Do not pick"].map(tag => <button key={tag} onClick={() => tag === "SOTM" ? update("sotm", true) : update("strategyNotes", `${form.strategyNotes}${form.strategyNotes ? "\n" : ""}# ${tag}`)} className="rounded-full border border-red-700 bg-red-900/25 px-3 py-1 text-sm font-medium text-red-200 hover:bg-red-900/40">{tag}</button>)}</div></SectionCard></aside></main>}

    {tab === "Pit Scout" && <main className="mt-5"><SectionCard><h2 className="text-2xl font-black text-white">Pit Scout</h2><p className="mt-1 text-sm text-slate-400">Kept simple until you send the pit question changes.</p><div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4"><Field label="Scout name"><Input value={form.scoutName} onChange={e => update("scoutName", e.target.value)} placeholder="N/A" /></Field><Field label="Event"><Input value={form.eventName} onChange={e => update("eventName", e.target.value)} placeholder="N/A" /></Field><Field label="Team #"><Input type="number" value={form.teamNumber} onChange={e => update("teamNumber", e.target.value)} placeholder="N/A" /></Field><Toggle checked={form.sotm} onChange={v => update("sotm", v)} label="SOTM candidate" /></div><div className="mt-4"><Field label="Pit notes"><Textarea value={form.pitNotes} onChange={e => update("pitNotes", e.target.value)} rows={6} placeholder="N/A pit notes…" /></Field></div><button onClick={() => saveReport("pit")} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 py-3 font-bold text-white hover:bg-blue-800 md:w-auto"><Save className="h-5 w-5" /> Submit pit report</button></SectionCard></main>}

    {tab === "Dashboard" && <main className="mt-5"><SectionCard><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><h2 className="text-2xl font-black text-white">Team Rankings</h2><p className="text-sm text-slate-400">Sorted by average estimated match contribution.</p></div><div className="flex gap-2"><button onClick={() => downloadFile("frc-rebuilt-scouting.json", JSON.stringify({ rows, scoring, sheetsUrl }, null, 2), "application/json")} className="rounded-2xl bg-blue-700 px-4 py-2 font-bold text-white hover:bg-blue-800"><Download className="mr-1 inline h-4 w-4" /> JSON</button><button onClick={() => downloadFile("frc-rebuilt-scouting.csv", toCsv(rows, scoring), "text/csv")} className="rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 font-bold text-slate-200 hover:bg-slate-800"><Download className="mr-1 inline h-4 w-4" /> CSV</button></div></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead><tr className="border-b border-slate-800 text-slate-400"><th className="py-3 pr-4">Rank</th><th className="py-3 pr-4">Team</th><th className="py-3 pr-4">Matches</th><th className="py-3 pr-4">Avg Est.</th><th className="py-3 pr-4">Avg Fuel</th><th className="py-3 pr-4">Auto Fuel</th><th className="py-3 pr-4">Tele Fuel</th><th className="py-3 pr-4">Climb Rate</th><th className="py-3 pr-4">Driver</th><th className="py-3 pr-4">SOTM</th><th className="py-3 pr-4">Reliability</th></tr></thead><tbody>{summaries.map((t, i) => <tr key={t.team} className="border-b border-slate-800 hover:bg-slate-800/50"><td className="py-3 pr-4 font-bold text-white">#{i+1}</td><td className="py-3 pr-4 text-lg font-black text-white">{t.team}</td><td className="py-3 pr-4 text-slate-200">{t.matches}</td><td className="py-3 pr-4 font-bold text-white">{t.avgScore.toFixed(1)}</td><td className="py-3 pr-4 text-slate-200">{t.avgFuel.toFixed(1)}</td><td className="py-3 pr-4 text-slate-200">{t.avgAutoFuel.toFixed(1)}</td><td className="py-3 pr-4 text-slate-200">{t.avgTeleFuel.toFixed(1)}</td><td className="py-3 pr-4 text-slate-200">{t.climbRate}%</td><td className="py-3 pr-4 text-slate-200">{t.avgDriver ? t.avgDriver.toFixed(1) : "—"}</td><td className="py-3 pr-4">{t.sotm ? <span className="rounded-full bg-red-900/35 px-2 py-1 font-bold text-red-200">{t.sotm}</span> : <span className="text-slate-500">—</span>}</td><td className="py-3 pr-4">{t.issues ? <span className="rounded-full bg-red-900/35 px-2 py-1 font-bold text-red-200">{t.issues} issues</span> : <span className="rounded-full bg-blue-900/30 px-2 py-1 font-bold text-blue-200">clean</span>}</td></tr>)}</tbody></table>{!summaries.length && <p className="py-10 text-center text-slate-400">No match entries yet.</p>}</div></SectionCard></main>}

    {tab === "Entries" && <main className="mt-5"><SectionCard><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><h2 className="text-2xl font-black text-white">Entries</h2><p className="text-sm text-slate-400">Search, review, edit/duplicate, or delete reports.</p></div><label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" /><Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search team, match, notes…" className="pl-9" /></label></div><div className="mt-5 grid gap-4 lg:grid-cols-2">{filteredRows.map(row => <article key={row.id} className="rounded-3xl border border-slate-800 bg-slate-950 p-4"><div className="flex items-start justify-between gap-4"><div><div className="flex items-center gap-2">{row.sotm && <Star className="h-5 w-5 fill-current text-red-500" />}<h3 className="text-2xl font-black text-white">Team {row.teamNumber || "—"}</h3></div><p className="text-sm text-slate-400">{row.reportType === "pit" ? "Pit report" : `Match ${row.matchNumber || "—"}`} · {row.scoutName || "No scout"}</p></div><div className="rounded-2xl border border-blue-700 bg-blue-900/30 px-4 py-2 text-center"><p className="text-xs text-blue-200">Est.</p><p className="text-2xl font-black text-white">{row.reportType === "pit" ? "—" : estimateScore(row, scoring)}</p></div></div><div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><RedTile label="Auto Fuel" value={estimateAutoFuel(row).toFixed(1)} /><RedTile label="Tele Fuel" value={estimateTeleFuel(row).toFixed(1)} /><RedTile label="Climb" value={row.endgameClimbLevel || row.autoClimbLevel || "—"} /><RedTile label="Driver" value={row.driverSkill || "—"} /></div>{(row.strategyNotes || row.issueNotes || row.pitNotes) && <div className="mt-4 space-y-2 text-sm text-slate-300">{row.strategyNotes && <p><span className="font-bold text-white">Strategy:</span> {row.strategyNotes}</p>}{row.issueNotes && <p><span className="font-bold text-red-300">Warnings:</span> {row.issueNotes}</p>}{row.pitNotes && <p><span className="font-bold text-white">Pit:</span> {row.pitNotes}</p>}</div>}<div className="mt-4 flex gap-2"><button onClick={() => { setForm({ ...freshForm(), ...row }); setTab(row.reportType === "pit" ? "Pit Scout" : "Match Scout"); }} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold text-slate-200 hover:bg-slate-800">Edit/duplicate</button><button onClick={() => setRows(prev => prev.filter(r => r.id !== row.id))} className="rounded-xl border border-red-700 bg-red-900/30 px-3 py-2 text-sm font-bold text-red-200 hover:bg-red-900/50"><Trash2 className="mr-1 inline h-4 w-4" /> Delete</button></div></article>)}</div>{!filteredRows.length && <p className="py-10 text-center text-slate-400">No matching entries.</p>}</SectionCard></main>}

    {tab === "Settings" && <main className="mt-5 grid gap-5 lg:grid-cols-2"><SectionCard><h2 className="text-2xl font-black text-white">Scoring Weights</h2><p className="mt-2 text-sm text-slate-400">Manual defaults are built in. Change only for a custom picklist model.</p><div className="mt-4 grid gap-4 sm:grid-cols-2">{Object.entries(scoring).map(([k, v]) => <Field key={k} label={k.replace(/([A-Z])/g, " $1").replace(/^./, s => s.toUpperCase())}><Input type="number" value={v} onChange={e => setScoring(prev => ({ ...prev, [k]: Number(e.target.value) }))} /></Field>)}</div><button onClick={() => setScoring(scoringDefaults)} className="mt-4 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-2 font-bold text-slate-200 hover:bg-slate-800">Reset manual defaults</button></SectionCard><SectionCard><h2 className="text-2xl font-black text-white">Data Management</h2><p className="mt-2 text-sm text-slate-400">The app saves locally and can sync with Google Sheets.</p><div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-4"><Field label="Google Sheets Web App URL" hint="Paste your Apps Script /exec URL here. Hard-code DEFAULT_SHEETS_URL before deployment for scouts."><Input value={sheetsUrl} onChange={e => setSheetsUrl(e.target.value)} placeholder="https://script.google.com/macros/s/.../exec" /></Field><p className="mt-3 text-xs font-medium text-red-200">Current sync status: {syncStatus}</p></div><div className="mt-5 grid gap-3"><button onClick={() => pullFromGoogleSheets(true)} className="flex items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 py-3 font-bold text-white hover:bg-blue-800"><RefreshCw className="h-5 w-5" /> Pull now from Google Sheets</button><button onClick={() => downloadFile("frc-rebuilt-scouting.json", JSON.stringify({ rows, scoring, sheetsUrl }, null, 2), "application/json")} className="flex items-center justify-center gap-2 rounded-2xl bg-blue-700 px-4 py-3 font-bold text-white hover:bg-blue-800"><Download className="h-5 w-5" /> Export JSON backup</button><button onClick={() => downloadFile("frc-rebuilt-scouting.csv", toCsv(rows, scoring), "text/csv")} className="flex items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 font-bold text-slate-200 hover:bg-slate-800"><Download className="h-5 w-5" /> Export CSV</button><label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-950 px-4 py-3 font-bold text-slate-200 hover:bg-slate-800"><Upload className="h-5 w-5" /> Import JSON backup<input type="file" accept="application/json,.json" className="hidden" onChange={e => importJson(e.target.files?.[0])} /></label><button onClick={resetAll} className="flex items-center justify-center gap-2 rounded-2xl border border-red-700 bg-red-900/30 px-4 py-3 font-bold text-red-200 hover:bg-red-900/50"><Trash2 className="h-5 w-5" /> Delete all local data</button></div></SectionCard></main>}
  </div></div>;
}