import { useState, useEffect, useRef, useMemo } from "react";
import { getSeasonId, getSeasonDateRange, getSeasonNumber } from "../lib/seasons";

function PlayerAvatar({ player, size = 32 }) {
  if (player?.imageUrl) {
    return (
      <img src={player.imageUrl} alt={player.name}
        style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", border: "0.5px solid var(--border)", flexShrink: 0 }} />
    );
  }
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.55, background: "var(--bg-secondary)", flexShrink: 0 }}>
      {player?.icon || "🎮"}
    </div>
  );
}

// ── PlayerSelect (same as the one in CarromTracker.jsx) ──────────────────────────────────────────────────────────────
function PlayerSelect({ players, value, onChange, placeholder = "Select player", disabled = false, excludeIds = [] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const selectedPlayer = players.find(p => p.id === value);
  const availablePlayers = players.filter(p => !excludeIds.includes(p.id) || p.id === value);

  return (
    <div ref={ref} style={{ position: "relative", width: "100%" }}>
      <button
        type="button"
        onClick={() => !disabled && setOpen(!open)}
        disabled={disabled}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 10px",
          border: "0.5px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          background: "var(--bg)",
          color: "var(--text)",
          fontFamily: "inherit",
          fontSize: 14,
          cursor: disabled ? "not-allowed" : "pointer",
          textAlign: "left",
          outline: open ? "2px solid var(--border-strong)" : "none",
          minHeight: 40
        }}
      >
        {selectedPlayer ? (
          <>
            <PlayerAvatar player={selectedPlayer} size={24} />
            <span style={{ flex: 1, fontWeight: 500 }}>{selectedPlayer.name}</span>
          </>
        ) : (
          <span style={{ flex: 1, color: "var(--text-muted)" }}>{placeholder}</span>
        )}
        <span style={{ fontSize: 10, color: "var(--text-muted)", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}>▼</span>
      </button>

      {open && !disabled && (
        <div style={{
          position: "absolute",
          top: "calc(100% + 4px)",
          left: 0,
          right: 0,
          background: "var(--bg)",
          border: "0.5px solid var(--border)",
          borderRadius: "var(--radius-sm)",
          boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
          maxHeight: 280,
          overflowY: "auto",
          zIndex: 100
        }}>
          <button
            type="button"
            onClick={() => { onChange(""); setOpen(false); }}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "8px 10px",
              border: "none",
              background: !value ? "var(--bg-secondary)" : "transparent",
              color: "var(--text-muted)",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: 14,
              textAlign: "left",
              borderBottom: "0.5px solid var(--border)"
            }}
            onMouseEnter={e => e.currentTarget.style.background = "var(--bg-secondary)"}
            onMouseLeave={e => e.currentTarget.style.background = !value ? "var(--bg-secondary)" : "transparent"}
          >
            {placeholder}
          </button>
          {availablePlayers.map(p => (
            <button
              key={p.id}
              type="button"
              onClick={() => { onChange(p.id); setOpen(false); }}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "8px 10px",
                border: "none",
                background: p.id === value ? "var(--bg-secondary)" : "transparent",
                color: "var(--text)",
                cursor: "pointer",
                fontFamily: "inherit",
                fontSize: 14,
                textAlign: "left"
              }}
              onMouseEnter={e => e.currentTarget.style.background = "var(--bg-secondary)"}
              onMouseLeave={e => e.currentTarget.style.background = p.id === value ? "var(--bg-secondary)" : "transparent"}
            >
              <PlayerAvatar player={p} size={24} />
              <span style={{ flex: 1, fontWeight: p.id === value ? 600 : 400 }}>{p.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Two bill systems live in the same "bills" collection:
//
// 1. LEGACY (Season 3 and older): no `type` field. Each bill records who paid
//    how much that day: payments { [name]: amount } and, for newer ones,
//    paymentsById { [playerId]: { name, amount } }.
//
// 2. FUND (Season 4 / Dec 2026 onward): everyone deposits money at the start
//    of the month, and each session only records the day's total bill.
//      type "deposit": { month: "YYYY-MM", date: "YYYY-MM-01",
//                        depositsById: { [playerId]: { name, amount } }, total }
//      type "session": { date: "YYYY-MM-DD", total, matchCount }
//    A season's total spent is split across players by matches played in the
//    season. Leftover money carries over to the next season.
// ─────────────────────────────────────────────────────────────────────────────

const FUND_FROM_SEASON = 4;
const FUND_START_MONTH = "2026-12";
const DEFAULT_DEPOSIT = "500";
const BILL_HISTORY_PAGE_SIZE = 5;

// Determines which season a bill belongs to, based on its date string (YYYY-MM-DD).
// Parsed at noon local time to avoid timezone edge cases shifting the date.
function getBillSeasonId(bill) {
  if (!bill?.date) return null;
  const [y, m, d] = bill.date.split("-").map(Number);
  if (!y || !m || !d) return null;
  return getSeasonId(new Date(y, m - 1, d, 12, 0, 0));
}

function isFundSeason(seasonId) {
  const n = seasonId ? getSeasonNumber(seasonId) : null;
  return n !== null && n >= FUND_FROM_SEASON;
}

function seasonStart(seasonId) {
  try { return getSeasonDateRange(seasonId).start.getTime(); } catch { return 0; }
}

// A date as YYYY-MM-DD in Bangladesh time (toISOString() is UTC, which shows
// yesterday's date between midnight and 6 AM in Bangladesh).
function toBDDateString(date = new Date()) {
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
}

function getMatchDate(m) {
  const d = m?.createdAt?.toDate?.();
  if (d) return d;
  const t = m?.timestamp || m?.date;
  if (!t) return null;
  const parsed = new Date(t);
  return isNaN(parsed) ? null : parsed;
}

function getMatchSeasonId(m) {
  if (m?.seasonId) return m.seasonId;
  const d = getMatchDate(m);
  return d ? getSeasonId(d) : null;
}

function matchPlayerIds(m) {
  return [...(m?.team1 || []), ...(m?.team2 || [])];
}

// Normalizes a legacy bill into [{ playerId, name, amount }] (amount > 0 only).
function getLegacyEntries(bill, players) {
  if (bill?.paymentsById) {
    return Object.entries(bill.paymentsById).map(([playerId, v]) => {
      const p = players.find(pl => pl.id === playerId);
      return { playerId, name: p?.name || v?.name || "Unknown", amount: Number(v?.amount) || 0 };
    }).filter(e => e.amount > 0);
  }
  return Object.entries(bill?.payments || {}).map(([name, amt]) => {
    const p = players.find(pl => pl.name === name);
    return { playerId: p?.id || null, name, amount: Number(amt) || 0 };
  }).filter(e => e.amount > 0);
}

function getDepositEntries(bill, players) {
  return Object.entries(bill?.depositsById || {}).map(([playerId, v]) => {
    const p = players.find(pl => pl.id === playerId);
    return { playerId, name: p?.name || v?.name || "Unknown", amount: Number(v?.amount) || 0 };
  }).filter(e => e.amount > 0);
}

function formatBillTimestamp(ts) {
  if (!ts) return null;
  let date;
  if (typeof ts.toMillis === "function") date = new Date(ts.toMillis());
  else if (ts.seconds) date = new Date(ts.seconds * 1000);
  else if (ts instanceof Date) date = ts;
  else return null;
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const bdOffset = 6 * 60;
  const utc = date.getTime() + (date.getTimezoneOffset() * 60000);
  const bd = new Date(utc + bdOffset * 60000);
  const day = bd.getDate();
  const month = months[bd.getMonth()];
  const year = bd.getFullYear();
  let hours = bd.getHours();
  const minutes = bd.getMinutes().toString().padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  return `${day} ${month} ${year}, ${hours}:${minutes} ${ampm}`;
}

// "2026-12-06" -> "Sun, 6 Dec 2026"
function formatDateLabel(dateStr) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d, 12);
  return dt.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

// "2026-12" -> "December 2026"
function formatMonthLabel(month) {
  if (!month) return "";
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 15).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function taka(n) {
  return `৳${Math.round(Number(n) || 0).toLocaleString()}`;
}

function BalancePill({ value }) {
  const v = Math.round(value || 0);
  const style = v > 0
    ? { background: "#dcfce7", color: "#15803d" }
    : v < 0
      ? { background: "#fee2e2", color: "#b91c1c" }
      : { background: "#f3f4f6", color: "#6b7280" };
  const text = v > 0 ? `+৳${v.toLocaleString()}` : v < 0 ? `−৳${Math.abs(v).toLocaleString()}` : "৳0";
  return (
    <span style={{ ...style, display: "inline-block", fontWeight: 800, fontSize: 12, padding: "3px 8px", borderRadius: 20, whiteSpace: "nowrap" }}>
      {text}
    </span>
  );
}

const chipStyle = (tone) => ({
  display: "inline-block",
  background: tone === "orange" ? "#fff7ed" : "var(--green-light)",
  color: tone === "orange" ? "#9a3412" : "var(--green-dark)",
  border: `1px solid ${tone === "orange" ? "#fed7aa" : "var(--border-strong)"}`,
  borderRadius: 20, fontSize: 11, fontWeight: 600, padding: "2px 8px",
});

const adminBadge = (
  <span style={{ fontSize: 9, fontWeight: 800, background: "#fef3c7", color: "#92400e", padding: "1px 6px", borderRadius: 10, letterSpacing: 0.5 }}>ADMIN</span>
);

function AddedByLine({ bill }) {
  if (!bill.addedBy && !bill.createdAt) return null;
  return (
    <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4, display: "flex", alignItems: "center", gap: 3 }}>
      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" style={{ flexShrink: 0, opacity: 0.6 }}>
        <circle cx="8" cy="5" r="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M2 14c0-3.314 2.686-5 6-5s6 1.686 6 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      {[bill.addedBy && `Added by ${bill.addedBy}`, formatBillTimestamp(bill.createdAt)].filter(Boolean).join(" · ")}
    </p>
  );
}

function DeleteButton({ onClick }) {
  return (
    <button onClick={onClick} style={{
      background: "none", border: "none", cursor: "pointer", fontSize: 18,
      color: "var(--text-muted)", padding: "2px 6px", fontFamily: "inherit",
      lineHeight: 1, flexShrink: 0, touchAction: "manipulation",
    }}>×</button>
  );
}

export default function Bills({ players, bills, matches = [], onSaveBill, onDeleteBill, isLoggedIn, isAdmin, loggedInPlayerName }) {
  const [seasonView, setSeasonView] = useState("current"); // "current" | "alltime" | "past"
  const [selectedPastSeason, setSelectedPastSeason] = useState("");
  const [showSeasonDropdown, setShowSeasonDropdown] = useState(false);
  const dropdownRef = useRef(null);
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(BILL_HISTORY_PAGE_SIZE);
  const [historyTab, setHistoryTab] = useState("session"); // fund view: "session" | "deposit"

  // Which form is open: null | "session" | "deposit"
  const [openForm, setOpenForm] = useState(null);
  const [saving, setSaving] = useState(false);

  // Session bill form
  const [sessionDate, setSessionDate] = useState(() => toBDDateString());
  const [sessionTotal, setSessionTotal] = useState("");

  // Deposit form: one row per player who is paying now. A new empty row
  // appears automatically once the last row has a player picked.
  const [depositMonth, setDepositMonth] = useState(() => toBDDateString().slice(0, 7));
  const [depositRows, setDepositRows] = useState([{ playerId: "", amount: DEFAULT_DEPOSIT }]);

  const currentSeasonId = getSeasonId(new Date());

  const pastSeasons = useMemo(() => {
    const ids = Array.from(new Set([currentSeasonId, ...bills.map(b => getBillSeasonId(b))].filter(Boolean)));
    return ids.sort((a, b) => seasonStart(b) - seasonStart(a));
  }, [bills, currentSeasonId]);

  useEffect(() => {
    if (!showSeasonDropdown) return;
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setShowSeasonDropdown(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showSeasonDropdown]);

  // History follows the season filter, so start paging again when it changes.
  useEffect(() => { setVisibleHistoryCount(BILL_HISTORY_PAGE_SIZE); }, [seasonView, selectedPastSeason, historyTab]);

  const selectedSeasonId = seasonView === "current"
    ? currentSeasonId
    : seasonView === "past" ? (selectedPastSeason || pastSeasons[0] || currentSeasonId) : null;

  // All Time and every season from Season 4 use the fund system.
  const isFundView = seasonView === "alltime" || isFundSeason(selectedSeasonId);

  // ───────────────────────── FUND SYSTEM (Season 4+) ─────────────────────────
  // Per-season raw numbers: deposits, spent and matches per player.
  const fundSeasons = useMemo(() => {
    const map = {};
    const get = (sid) => {
      if (!map[sid]) map[sid] = { deposits: {}, depositTotal: 0, spent: 0, sessions: 0, slots: {}, totalSlots: 0 };
      return map[sid];
    };
    for (const b of bills) {
      const sid = getBillSeasonId(b);
      if (!isFundSeason(sid)) continue;
      if (b.type === "deposit") {
        const s = get(sid);
        for (const e of getDepositEntries(b, players)) {
          s.deposits[e.playerId] = (s.deposits[e.playerId] || 0) + e.amount;
          s.depositTotal += e.amount;
        }
      } else if (b.type === "session") {
        const s = get(sid);
        s.spent += Number(b.total) || 0;
        s.sessions += 1;
      }
    }
    for (const m of matches) {
      const sid = getMatchSeasonId(m);
      if (!isFundSeason(sid)) continue;
      const s = get(sid);
      for (const pid of matchPlayerIds(m)) {
        s.slots[pid] = (s.slots[pid] || 0) + 1;
        s.totalSlots += 1;
      }
    }
    if (isFundSeason(currentSeasonId)) get(currentSeasonId);
    // Used = season spent split by matches played in the season.
    for (const s of Object.values(map)) {
      s.used = {};
      for (const [pid, n] of Object.entries(s.slots)) {
        s.used[pid] = s.totalSlots > 0 ? (s.spent * n) / s.totalSlots : 0;
      }
    }
    return map;
  }, [bills, matches, players, currentSeasonId]);

  const fundView = useMemo(() => {
    if (!isFundView) return null;
    const allIds = Object.keys(fundSeasons).sort((a, b) => seasonStart(a) - seasonStart(b));
    const viewIds = seasonView === "alltime" ? allIds : allIds.filter(id => id === selectedSeasonId);
    const lastStart = viewIds.length ? Math.max(...viewIds.map(seasonStart)) : seasonStart(selectedSeasonId);
    // Seasons before the viewed one(s) feed the carry-over.
    const carryIds = allIds.filter(id => !viewIds.includes(id) && seasonStart(id) < lastStart);

    const rows = {};
    const row = (pid) => (rows[pid] = rows[pid] || { carried: 0, deposited: 0, used: 0, matches: 0 });
    let fundBalance = 0, deposited = 0, spent = 0, sessions = 0, carriedFund = 0;

    for (const id of carryIds) {
      const s = fundSeasons[id];
      for (const [pid, v] of Object.entries(s.deposits)) row(pid).carried += v;
      for (const [pid, v] of Object.entries(s.used)) row(pid).carried -= v;
      carriedFund += s.depositTotal - s.spent;
    }
    for (const id of viewIds) {
      const s = fundSeasons[id];
      for (const [pid, v] of Object.entries(s.deposits)) row(pid).deposited += v;
      for (const [pid, v] of Object.entries(s.used)) row(pid).used += v;
      for (const [pid, n] of Object.entries(s.slots)) row(pid).matches += n;
      deposited += s.depositTotal;
      spent += s.spent;
      sessions += s.sessions;
    }
    fundBalance = carriedFund + deposited - spent;

    const list = players.map(p => {
      const r = rows[p.id] || { carried: 0, deposited: 0, used: 0, matches: 0 };
      const carried = Math.round(r.carried);
      const used = Math.round(r.used);
      return { player: p, carried, deposited: r.deposited, used, matches: r.matches, balance: carried + r.deposited - used };
    })
      // Only players who played at least one match in this period. Someone who
      // has money in the fund (deposit or carry-over) still shows, so their
      // money never disappears from the table.
      .filter(r => r.matches > 0 || r.deposited > 0 || r.carried !== 0)
      .sort((a, b) => b.balance - a.balance);

    return {
      list, fundBalance, deposited, spent, sessions, carriedFund,
      depositors: list.filter(r => r.deposited > 0).length,
      hasCarry: list.some(r => r.carried !== 0),
    };
  }, [isFundView, fundSeasons, seasonView, selectedSeasonId, players]);

  // ─────────────────────── LEGACY SYSTEM (Season 3 and older) ───────────────────────
  const filteredBills = useMemo(() => {
    if (seasonView === "alltime") return bills.filter(b => isFundSeason(getBillSeasonId(b)));
    return bills.filter(b => getBillSeasonId(b) === selectedSeasonId);
  }, [bills, seasonView, selectedSeasonId]);

  const legacy = useMemo(() => {
    if (isFundView) return null;
    const totals = {}, counts = {};
    let grandTotal = 0;
    for (const bill of filteredBills) {
      if (bill.type) continue;
      for (const e of getLegacyEntries(bill, players)) {
        grandTotal += e.amount;
        if (!e.playerId) continue;
        totals[e.playerId] = (totals[e.playerId] || 0) + e.amount;
        counts[e.playerId] = (counts[e.playerId] || 0) + 1;
      }
    }
    // Matches played in the viewed season, to hide players who never played.
    const played = {};
    for (const m of matches) {
      if (getMatchSeasonId(m) !== selectedSeasonId) continue;
      for (const pid of matchPlayerIds(m)) played[pid] = true;
    }
    const list = [...players]
      .map(p => ({ player: p, total: totals[p.id] || 0, count: counts[p.id] || 0 }))
      .filter(r => played[r.player.id] || r.total > 0)
      .sort((a, b) => b.total - a.total);
    const sessions = filteredBills.filter(b => !b.type).length;
    return { list, grandTotal, sessions, topPayer: list.find(r => r.total > 0) };
  }, [isFundView, filteredBills, players, matches, selectedSeasonId]);

  // ─────────────────────────────── FORMS ───────────────────────────────
  const matchesOnSessionDate = useMemo(
    () => matches.filter(m => { const d = getMatchDate(m); return d && toBDDateString(d) === sessionDate; }).length,
    [matches, sessionDate]
  );
  const sessionAlreadyExists = bills.some(b => b.type === "session" && b.date === sessionDate);
  const sessionTotalNum = Number(sessionTotal) || 0;
  const sessionDateIsFund = isFundSeason(getBillSeasonId({ date: sessionDate }));

  async function handleSaveSession() {
    if (sessionTotalNum <= 0 || sessionAlreadyExists || !sessionDateIsFund) return;
    setSaving(true);
    try {
      await onSaveBill({
        type: "session",
        date: sessionDate,
        total: sessionTotalNum,
        matchCount: matchesOnSessionDate,
        addedBy: loggedInPlayerName || "Unknown",
      });
      setSessionTotal("");
      setSessionDate(toBDDateString());
      setOpenForm(null);
    } finally {
      setSaving(false);
    }
  }

  function openDepositForm() {
    setDepositRows([{ playerId: "", amount: DEFAULT_DEPOSIT }]);
    setDepositMonth(toBDDateString().slice(0, 7));
    setOpenForm(openForm === "deposit" ? null : "deposit");
  }

  function updateDepositRow(idx, patch) {
    setDepositRows(prev => {
      const next = prev.map((r, i) => (i === idx ? { ...r, ...patch } : r));
      // Keep exactly one empty row at the end for the next player.
      const filled = next.filter(r => r.playerId);
      if (filled.length < players.length && next[next.length - 1].playerId) {
        next.push({ playerId: "", amount: DEFAULT_DEPOSIT });
      }
      return next;
    });
  }

  function removeDepositRow(idx) {
    setDepositRows(prev => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0 || next[next.length - 1].playerId) next.push({ playerId: "", amount: DEFAULT_DEPOSIT });
      return next;
    });
  }

  // Months offered: from the fund start month up to next month (BD time).
  const depositMonthOptions = useMemo(() => {
    const [cy, cm] = toBDDateString().slice(0, 7).split("-").map(Number);
    const end = new Date(cy, cm, 1); // next month
    const out = [];
    let [y, m] = FUND_START_MONTH.split("-").map(Number);
    while (new Date(y, m - 1, 1) <= end) {
      out.push(`${y}-${String(m).padStart(2, "0")}`);
      m += 1; if (m > 12) { m = 1; y += 1; }
    }
    return out.reverse();
  }, []);

  const depositPicked = depositRows
    .filter(r => r.playerId)
    .map(r => ({ playerId: r.playerId, name: players.find(p => p.id === r.playerId)?.name || "Unknown", amount: Number(r.amount) || 0 }))
    .filter(e => e.amount > 0);
  const depositTotal = depositPicked.reduce((s, e) => s + e.amount, 0);
  const depositMonthIsFund = isFundSeason(getBillSeasonId({ date: `${depositMonth}-01` }));

  async function handleSaveDeposit() {
    if (!isAdmin || depositTotal <= 0 || !depositMonthIsFund) return;
    setSaving(true);
    try {
      await onSaveBill({
        type: "deposit",
        month: depositMonth,
        date: `${depositMonth}-01`,
        depositsById: Object.fromEntries(depositPicked.map(e => [e.playerId, { name: e.name, amount: e.amount }])),
        total: depositTotal,
        addedBy: loggedInPlayerName || "Unknown",
      });
      setOpenForm(null);
    } finally {
      setSaving(false);
    }
  }

  // ─────────────────────────────── HISTORY ───────────────────────────────
  const historyBills = useMemo(() => {
    const list = isFundView
      ? filteredBills.filter(b => b.type === historyTab)
      : filteredBills.filter(b => !b.type);
    return [...list].sort((a, b) => {
      const d = new Date(b.date) - new Date(a.date);
      if (d !== 0) return d;
      return (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0);
    });
  }, [isFundView, filteredBills, historyTab]);

  const seasonLabel = (sid) => {
    const num = getSeasonNumber(sid);
    return num !== null ? `Season ${num}: ${sid}` : sid;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* SECTION A: Season Filter (mirrors Leaderboard) */}
      <div>
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          <button
            onClick={() => { setSeasonView("current"); setShowSeasonDropdown(false); }}
            className="btn"
            style={{
              flex: 1, fontSize: 12, padding: "7px 8px",
              display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
              background: seasonView === "current" ? "#16a34a" : "#ffffff",
              color: seasonView === "current" ? "#ffffff" : "#374151",
              border: seasonView === "current" ? "1.5px solid #16a34a" : "1.5px solid #d1d5db",
            }}
          >
            <span className="live-dot" style={{ width: 7, height: 7, borderRadius: "50%", background: seasonView === "current" ? "#ffffff" : "#16a34a", flexShrink: 0 }} />
            Current Season
          </button>
          <button
            onClick={() => { setSeasonView("alltime"); setShowSeasonDropdown(false); }}
            className="btn"
            style={{
              flex: 1, fontSize: 12, padding: "7px 8px",
              background: seasonView === "alltime" ? "#16a34a" : "#ffffff",
              color: seasonView === "alltime" ? "#ffffff" : "#374151",
              border: seasonView === "alltime" ? "1.5px solid #16a34a" : "1.5px solid #d1d5db",
            }}
          >All Time</button>
          <div ref={dropdownRef} style={{ position: "relative", flex: 1 }}>
            <button
              onClick={() => { setSeasonView("past"); setShowSeasonDropdown(prev => !prev); }}
              className="btn"
              style={{
                width: "100%", fontSize: 12, padding: "7px 8px",
                display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
                background: seasonView === "past" ? "#16a34a" : "#ffffff",
                color: seasonView === "past" ? "#ffffff" : "#374151",
                border: seasonView === "past" ? "1.5px solid #16a34a" : "1.5px solid #d1d5db",
              }}
            >
              All Seasons
              <span style={{ fontSize: 10, display: "inline-block", transform: showSeasonDropdown ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>▾</span>
            </button>
            {showSeasonDropdown && (
              <div style={{
                position: "absolute", top: "calc(100% + 4px)", left: 0,
                background: "var(--bg)", borderRadius: 10,
                border: "1px solid var(--border)",
                boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
                zIndex: 200, minWidth: 160, overflow: "hidden",
              }}>
                {pastSeasons.map((s, i) => (
                  <button key={s}
                    onClick={() => { setSelectedPastSeason(s); setShowSeasonDropdown(false); }}
                    style={{
                      width: "100%", padding: "10px 14px", textAlign: "left",
                      border: "none", borderBottom: i < pastSeasons.length - 1 ? "1px solid var(--border)" : "none",
                      background: s === (selectedPastSeason || pastSeasons[0]) ? "var(--bg-secondary)" : "transparent",
                      color: "var(--text)", fontSize: 13, fontWeight: 500,
                      cursor: "pointer", fontFamily: "inherit",
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = "var(--bg-secondary)"}
                    onMouseLeave={e => e.currentTarget.style.background = s === (selectedPastSeason || pastSeasons[0]) ? "var(--bg-secondary)" : "transparent"}
                  >{(() => {
                    const num = getSeasonNumber(s);
                    const isLive = s === currentSeasonId;
                    const label = num === 0 ? `Season 0 (Archive) (${s})` : num !== null ? `Season ${num} (${s})` : s;
                    return isLive ? `${label} 🟢 LIVE` : label;
                  })()}</button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>
          {seasonView === "alltime" ? `All Time (from Season ${FUND_FROM_SEASON})` : seasonLabel(selectedSeasonId)}
        </div>
      </div>

      <style>{`
        @media (max-width: 640px) {
          .bills-col-desk { display: none; }
          .bills-mobile-sub { display: block; }
        }
        @media (min-width: 641px) {
          .bills-mobile-sub, .bills-col-mob { display: none; }
        }
      `}</style>

      {isFundView ? (
        <>
          {/* SECTION B (fund): Summary */}
          <div className="metrics">
            <div className="metric" style={{ background: "linear-gradient(180deg, #fff7ed, #ffffff)" }}>
              <label>Fund Balance</label>
              <span>{taka(fundView.fundBalance)}</span>
              {fundView.carriedFund !== 0 && seasonView !== "alltime" && (
                <span style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginTop: 2, opacity: 0.75 }}>incl. {taka(fundView.carriedFund)} carried</span>
              )}
            </div>
            <div className="metric">
              <label>Deposited</label>
              <span>{taka(fundView.deposited)}</span>
              <span style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginTop: 2, opacity: 0.75 }}>{fundView.depositors} players</span>
            </div>
            <div className="metric">
              <label>Spent</label>
              <span>{taka(fundView.spent)}</span>
              <span style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginTop: 2, opacity: 0.75 }}>
                {fundView.sessions} session{fundView.sessions === 1 ? "" : "s"}{fundView.sessions > 0 ? ` · avg ${taka(fundView.spent / fundView.sessions)}` : ""}
              </span>
            </div>
          </div>

          {/* SECTION C (fund): Player balances */}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>No</th>
                  <th>Player</th>
                  {fundView.hasCarry && <th className="bills-col-desk" style={{ textAlign: "right" }}>Carried</th>}
                  <th className="bills-col-desk" style={{ textAlign: "right" }}>Deposited</th>
                  <th className="bills-col-desk" style={{ textAlign: "right" }}>Matches</th>
                  <th className="bills-col-desk" style={{ textAlign: "right" }}>Used</th>
                  <th style={{ textAlign: "right" }}>Balance</th>
                </tr>
              </thead>
              <tbody>
                {fundView.list.map((r, idx) => {
                  const noDeposit = r.deposited === 0 && r.carried <= 0;
                  return (
                    <tr key={r.player.id}>
                      <td style={{ fontWeight: 700, fontSize: 13, color: "var(--text-muted)", verticalAlign: "top", paddingTop: 11 }}>{idx + 1}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                          <PlayerAvatar player={r.player} size={26} />
                          <span style={{ fontWeight: 600, color: r.balance < 0 ? "var(--danger)" : "var(--text)", fontSize: 13, whiteSpace: "nowrap" }}>
                            {r.player.name}
                          </span>
                        </div>
                        <div className="bills-mobile-sub" style={{ marginTop: 5, paddingLeft: 33, fontSize: 11, color: "var(--text-muted)" }}>
                          Deposited <b style={{ color: noDeposit ? "var(--danger)" : "var(--text)", fontWeight: 700 }}>{taka(r.deposited)}</b>
                          {" · "}Used <b style={{ color: "var(--text)", fontWeight: 700 }}>{taka(r.used)}</b>
                          {" · "}{r.matches} matches
                          {r.carried !== 0 && <>{" · "}Carried <b style={{ color: "var(--text)", fontWeight: 700 }}>{r.carried < 0 ? "−" : ""}{taka(Math.abs(r.carried))}</b></>}
                        </div>
                      </td>
                      {fundView.hasCarry && (
                        <td className="bills-col-desk" style={{ textAlign: "right", color: "var(--text-muted)", fontSize: 12 }}>
                          {r.carried < 0 ? "−" : ""}{taka(Math.abs(r.carried))}
                        </td>
                      )}
                      <td className="bills-col-desk" style={{ textAlign: "right", fontWeight: 700, color: noDeposit ? "var(--danger)" : "var(--green)" }}>{taka(r.deposited)}</td>
                      <td className="bills-col-desk" style={{ textAlign: "right", color: "var(--text-muted)", fontSize: 12 }}>{r.matches}</td>
                      <td className="bills-col-desk" style={{ textAlign: "right", color: "var(--text-muted)", fontSize: 12 }}>{taka(r.used)}</td>
                      <td style={{ textAlign: "right", verticalAlign: "top", paddingTop: 9 }}><BalancePill value={r.balance} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: -8 }}>
            Used = season bills split by matches played in the season. Leftover money carries over to the next season.
          </p>

          {/* SECTION D (fund): Add buttons + forms */}
          {isLoggedIn && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                className={`btn${openForm === "session" ? "" : " btn-primary"}`}
                onClick={() => setOpenForm(openForm === "session" ? null : "session")}
                style={{ flex: "1 1 180px", fontSize: 14, fontWeight: 700, padding: "10px 16px" }}>
                {openForm === "session" ? "✕ Cancel" : "＋ Add Session Bill"}
              </button>
              {isAdmin && (
                <button
                  className="btn"
                  onClick={openDepositForm}
                  style={{ flex: "1 1 180px", fontSize: 14, fontWeight: 700, padding: "10px 16px", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                  {openForm === "deposit" ? "✕ Cancel" : <>＋ Monthly Deposit {adminBadge}</>}
                </button>
              )}
            </div>
          )}

          {isLoggedIn && openForm === "session" && (
            <div className="card">
              <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Session Bill</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Date</label>
                  <input type="date" value={sessionDate} onChange={e => setSessionDate(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Total bill (৳)</label>
                  <input type="number" min="0" placeholder="0" value={sessionTotal} onChange={e => setSessionTotal(e.target.value)} style={{ textAlign: "right" }} />
                </div>
              </div>
              <div style={{
                fontSize: 12, lineHeight: 1.5, borderRadius: 8, padding: "8px 10px", marginBottom: 10,
                background: matchesOnSessionDate > 0 ? "var(--green-light)" : "#fff7ed",
                color: matchesOnSessionDate > 0 ? "var(--green-dark)" : "#9a3412",
                border: `1px solid ${matchesOnSessionDate > 0 ? "var(--border-strong)" : "#fed7aa"}`,
              }}>
                {matchesOnSessionDate > 0
                  ? <>✓ Found <b>{matchesOnSessionDate} matches</b> on {formatDateLabel(sessionDate)}.{sessionTotalNum > 0 && <> {taka(sessionTotalNum / matchesOnSessionDate)} per match.</>}</>
                  : <>No matches found on {formatDateLabel(sessionDate)} yet. Save the matches first, or check the date.</>}
              </div>
              {sessionAlreadyExists && (
                <div style={{ fontSize: 12, color: "var(--danger)", marginBottom: 10 }}>A session bill for this date already exists. Ask the admin to delete it first if it is wrong.</div>
              )}
              {!sessionDateIsFund && (
                <div style={{ fontSize: 12, color: "var(--danger)", marginBottom: 10 }}>Session bills start from Season {FUND_FROM_SEASON}. Pick a date from December 2026 onward.</div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)" }}>
                  Total: <span style={{ color: "var(--green)", fontWeight: 700, fontSize: 15 }}>{taka(sessionTotalNum)}</span>
                </span>
                <button className="btn btn-primary" onClick={handleSaveSession}
                  disabled={saving || sessionTotalNum <= 0 || sessionAlreadyExists || !sessionDateIsFund}>
                  {saving ? "Saving…" : "Save Bill"}
                </button>
              </div>
            </div>
          )}

          {isAdmin && openForm === "deposit" && (
            <div className="card">
              <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 10, display: "flex", alignItems: "center", gap: 6 }}>Monthly Deposit {adminBadge}</div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Month</label>
                <select value={depositMonth} onChange={e => setDepositMonth(e.target.value)}>
                  {depositMonthOptions.map(mo => <option key={mo} value={mo}>{formatMonthLabel(mo)}</option>)}
                </select>
              </div>
              <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", display: "block", marginBottom: 4 }}>Who paid</label>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
                {depositRows.map((r, idx) => {
                  const usedIds = depositRows.filter((_, i) => i !== idx).map(x => x.playerId).filter(Boolean);
                  return (
                    <div key={idx} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <PlayerSelect
                          players={players}
                          value={r.playerId}
                          excludeIds={usedIds}
                          placeholder={idx === 0 ? "Select player" : "Add another player"}
                          onChange={pid => (pid ? updateDepositRow(idx, { playerId: pid }) : removeDepositRow(idx))}
                        />
                      </div>
                      <input type="number" min="0" inputMode="numeric"
                        value={r.amount}
                        disabled={!r.playerId}
                        onChange={e => updateDepositRow(idx, { amount: e.target.value })}
                        style={{ width: 90, textAlign: "right", opacity: r.playerId ? 1 : 0.45 }} />
                      <button type="button" onClick={() => removeDepositRow(idx)}
                        style={{
                          background: "none", border: "none", cursor: r.playerId ? "pointer" : "default", fontSize: 18,
                          color: "var(--text-muted)", padding: "2px 4px", fontFamily: "inherit", lineHeight: 1,
                          visibility: r.playerId ? "visible" : "hidden", flexShrink: 0,
                        }}>×</button>
                    </div>
                  );
                })}
              </div>
              {!depositMonthIsFund && (
                <div style={{ fontSize: 12, color: "var(--danger)", marginBottom: 10 }}>Deposits start from Season {FUND_FROM_SEASON}. Pick December 2026 or later.</div>
              )}
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-muted)" }}>
                  {depositPicked.length} players · <span style={{ color: "var(--green)", fontWeight: 700, fontSize: 15 }}>{taka(depositTotal)}</span>
                </span>
                <button className="btn btn-primary" onClick={handleSaveDeposit} disabled={saving || depositTotal <= 0 || !depositMonthIsFund}>
                  {saving ? "Saving…" : "Save Deposit"}
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* SECTION B (legacy): Summary Stats */}
          <div className="metrics">
            <div className="metric">
              <label>Total Paid</label>
              <span>{taka(legacy.grandTotal)}</span>
            </div>
            <div className="metric" style={{ overflow: "hidden" }}>
              <label>Top Payer</label>
              {legacy.topPayer ? (
                <>
                  <span style={{ fontSize: 15, fontWeight: 700, color: "var(--green)", display: "block", lineHeight: 1.3 }}>{legacy.topPayer.player.name}</span>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{taka(legacy.topPayer.total)}</span>
                </>
              ) : (
                <span style={{ fontSize: 16 }}>—</span>
              )}
            </div>
            <div className="metric">
              <label>Avg / Session</label>
              <span>{legacy.sessions > 0 ? taka(legacy.grandTotal / legacy.sessions) : "৳0"}</span>
              <span style={{ fontSize: 10, color: "var(--text-muted)", display: "block", marginTop: 2, opacity: 0.75 }}>Total {legacy.sessions} session</span>
            </div>
          </div>

          {/* SECTION C (legacy): Payment Leaderboard */}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>No</th>
                  <th>Player</th>
                  <th style={{ textAlign: "right" }}>Total</th>
                  <th className="bills-col-desk" style={{ textAlign: "right" }}>Times</th>
                  <th className="bills-col-desk" style={{ textAlign: "right" }}>Share</th>
                  <th className="bills-col-desk" style={{ width: 60 }}></th>
                </tr>
              </thead>
              <tbody>
                {legacy.list.map(({ player, total, count }, idx) => {
                  const share = legacy.grandTotal > 0 ? Math.round((total / legacy.grandTotal) * 100) : 0;
                  const isZero = total === 0;
                  const rankColor = idx === 0 ? "#e07b20" : idx <= 2 ? "#1a9e1a" : "var(--text-muted)";
                  return (
                    <tr key={player.id}>
                      <td style={{ fontWeight: 700, fontSize: 13, color: rankColor, verticalAlign: "top", paddingTop: 11 }}>{idx + 1}</td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                          <PlayerAvatar player={player} size={26} />
                          <span style={{ fontWeight: 600, color: isZero ? "var(--danger)" : "var(--text)", fontSize: 13, whiteSpace: "nowrap" }}>
                            {player.name}
                          </span>
                        </div>
                        <div className="bills-mobile-sub" style={{ marginTop: 5, paddingLeft: 33 }}>
                          <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{count} times · {share}%</span>
                          <div style={{ marginTop: 4, height: 5, background: "var(--border)", borderRadius: 5, overflow: "hidden" }}>
                            <div style={{ width: `${share}%`, height: "100%", background: "linear-gradient(90deg, var(--green), #1dc400)", borderRadius: 5 }} />
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: isZero ? "var(--danger)" : "var(--green)", verticalAlign: "top", paddingTop: 11 }}>
                        {taka(total)}
                      </td>
                      <td className="bills-col-desk" style={{ textAlign: "right", color: "var(--text-muted)", fontSize: 12 }}>{count}</td>
                      <td className="bills-col-desk" style={{ textAlign: "right", fontSize: 12, color: "var(--text-muted)" }}>{share}%</td>
                      <td className="bills-col-desk">
                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                          <div style={{ width: 48, height: 5, background: "var(--border)", borderRadius: 5, overflow: "hidden" }}>
                            <div style={{ width: `${share}%`, height: "100%", background: "linear-gradient(90deg, var(--green), #1dc400)", borderRadius: 5 }} />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* SECTION E: History (follows the season filter) */}
      <div>
        <p className="section-label">Bill History</p>
        {isFundView && (
          <div style={{ display: "flex", gap: 4, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10, padding: 3, marginBottom: 8 }}>
            {[["session", "Session Bills"], ["deposit", "Deposits"]].map(([k, l]) => (
              <button key={k} onClick={() => setHistoryTab(k)} style={{
                flex: 1, border: "none", borderRadius: 7, padding: "7px 8px", cursor: "pointer", fontFamily: "inherit",
                fontSize: 12, fontWeight: 700,
                background: historyTab === k ? "var(--green-light)" : "transparent",
                color: historyTab === k ? "var(--green-dark)" : "var(--text-muted)",
              }}>{l}</button>
            ))}
          </div>
        )}
        {historyBills.length === 0 ? (
          <div className="empty"><p>{isFundView ? (historyTab === "deposit" ? "No deposits for this season yet." : "No session bills for this season yet.") : "No bill entries for this season."}</p></div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {historyBills.slice(0, visibleHistoryCount).map(bill => (
              <div key={bill.id} className="match-item">
                <div style={{ flex: 1, minWidth: 0 }}>
                  {bill.type === "session" ? (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 6 }}>{formatDateLabel(bill.date)}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        <span style={chipStyle("orange")}>{taka(bill.total)}</span>
                        <span style={chipStyle()}>{Number(bill.matchCount) || 0} matches</span>
                        {Number(bill.matchCount) > 0 && <span style={chipStyle()}>{taka(bill.total / bill.matchCount)} / match</span>}
                      </div>
                    </>
                  ) : bill.type === "deposit" ? (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 6 }}>{formatMonthLabel(bill.month)}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {getDepositEntries(bill, players).map(e => (
                          <span key={e.playerId} style={chipStyle()}>{e.name} {taka(e.amount)}</span>
                        ))}
                      </div>
                      <div style={{ marginTop: 5, fontSize: 12, color: "var(--text-muted)" }}>
                        Total: <span style={{ fontWeight: 700, color: "var(--text)" }}>{taka(bill.total)}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)", marginBottom: 6 }}>{bill.date}</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                        {getLegacyEntries(bill, players).map(({ playerId, name, amount }) => (
                          <span key={playerId || name} style={chipStyle()}>{name} {taka(amount)}</span>
                        ))}
                      </div>
                      <div style={{ marginTop: 5, fontSize: 12, color: "var(--text-muted)" }}>
                        Total: <span style={{ fontWeight: 700, color: "var(--text)" }}>{taka(bill.total)}</span>
                      </div>
                    </>
                  )}
                  <AddedByLine bill={bill} />
                </div>
                {isAdmin && <DeleteButton onClick={() => onDeleteBill(bill.id)} />}
              </div>
            ))}
            {historyBills.length > visibleHistoryCount && (
              <button
                className="btn"
                onClick={() => setVisibleHistoryCount(c => c + BILL_HISTORY_PAGE_SIZE)}
                style={{ alignSelf: "center", fontSize: 13, padding: "8px 20px", marginTop: 4 }}
              >
                Load more ({historyBills.length - visibleHistoryCount} remaining)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
