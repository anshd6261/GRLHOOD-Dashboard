import React, { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { CheckCircle, AlertTriangle, XOctagon, RefreshCw, Store, Brush, Server } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || '';
const API_URL = API_BASE ? `${API_BASE}/api` : '/api';

const GROUPS = [
  { id: 'Store', label: 'Website', icon: Store },
  { id: 'Case Designer', label: 'Case Designer', icon: Brush },
  { id: 'Services', label: 'Services behind it', icon: Server },
];

const state = (c) => (!c.ok ? 'down' : c.warn ? 'warn' : 'up');
const TONE = {
  up: { color: '#10B981', bg: 'rgba(16,185,129,0.10)', label: 'Working', Icon: CheckCircle },
  warn: { color: '#F59E0B', bg: 'rgba(245,158,11,0.10)', label: 'Check', Icon: AlertTriangle },
  down: { color: '#EF4444', bg: 'rgba(239,68,68,0.10)', label: 'Down', Icon: XOctagon },
};

function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

export default function SiteHealth() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const r = await axios.get(`${API_URL}/health/site`, { timeout: 60000, withCredentials: true });
      setData(r.data.data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { run(); const t = setInterval(run, 5 * 60 * 1000); return () => clearInterval(t); }, [run]);

  const down = data ? data.checks.filter((c) => !c.ok) : [];
  const warn = data ? data.checks.filter((c) => c.ok && c.warn) : [];
  const overall = !data ? null : down.length ? 'down' : warn.length ? 'warn' : 'up';
  const headline = !data ? 'Checking the site…'
    : down.length ? `${down.length} thing${down.length > 1 ? 's' : ''} down: ${down.map((c) => c.name).join(', ')}`
    : warn.length ? 'Everything is up, with a note to look at'
    : 'Everything is running smoothly';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-32 flex flex-col gap-5">
      <div className="rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-5"
        style={{ background: 'var(--card, rgba(255,255,255,0.04))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0"
          style={{ background: overall ? TONE[overall].bg : 'rgba(255,255,255,0.05)' }}>
          {overall ? React.createElement(TONE[overall].Icon, { size: 28, color: TONE[overall].color }) : <RefreshCw size={24} className="animate-spin opacity-60" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-xs uppercase tracking-wider opacity-50 mb-1">Site health</div>
          <h2 className="text-xl sm:text-2xl font-semibold" style={{ textWrap: 'balance' }}>{headline}</h2>
          <div className="text-sm opacity-60 mt-1">
            {data ? `Checked ${ago(data.at)} · ${data.checks.length} checks · refreshes every 5 minutes while open · a daily check emails you if anything is down` : 'Running every check now, this takes a few seconds.'}
          </div>
        </div>
        <button onClick={run} disabled={busy}
          className="px-5 py-2.5 rounded-full text-sm font-medium flex items-center gap-2 self-start sm:self-center disabled:opacity-60"
          style={{ background: '#e3cfd8', color: '#111' }}>
          <RefreshCw size={15} className={busy ? 'animate-spin' : ''} /> {busy ? 'Checking' : 'Check now'}
        </button>
      </div>

      {error && <div className="rounded-2xl p-4 text-sm" style={{ background: TONE.down.bg, color: TONE.down.color }}>Could not run the checks: {error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {GROUPS.map((g) => {
          const rows = data ? data.checks.filter((c) => c.group === g.id) : [];
          const gs = rows.some((c) => !c.ok) ? 'down' : rows.some((c) => c.warn) ? 'warn' : rows.length ? 'up' : null;
          return (
            <section key={g.id} className="rounded-3xl p-5 flex flex-col gap-3 min-w-0"
              style={{ background: 'var(--card, rgba(255,255,255,0.04))', border: '1px solid var(--line, rgba(255,255,255,0.08))' }}>
              <div className="flex items-center gap-2">
                <g.icon size={16} className="opacity-60" />
                <h3 className="text-sm font-semibold flex-1">{g.label}</h3>
                {gs && <span className="text-[11px] px-2.5 py-1 rounded-full font-medium" style={{ background: TONE[gs].bg, color: TONE[gs].color }}>{TONE[gs].label}</span>}
              </div>
              {!data && <div className="text-sm opacity-50 py-6">Checking…</div>}
              {rows.map((c) => {
                const t = TONE[state(c)];
                return (
                  <div key={c.name} className="flex items-start gap-3 py-2" style={{ borderTop: '1px solid var(--line, rgba(255,255,255,0.06))' }}>
                    <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: t.color }} />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium flex items-center gap-2">{c.name}
                        <span className="text-[11px] opacity-40 font-normal" style={{ fontVariantNumeric: 'tabular-nums' }}>{(c.ms / 1000).toFixed(1)} s</span>
                      </div>
                      <div className="text-xs opacity-60 break-words">{c.detail}</div>
                    </div>
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}
