import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { RefreshCw, Megaphone } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || '';
const API_URL = API_BASE ? `${API_BASE}/api` : '/api';

const inr = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN');
const card = { background: 'var(--card, rgba(255,255,255,0.04))', border: '1px solid var(--line, rgba(255,255,255,0.08))' };

function ago(iso) {
  if (!iso) return '';
  const h = Math.max(0, (Date.now() - Date.parse(iso)) / 36e5);
  if (h < 1) return 'less than an hour ago';
  if (h < 48) return `${Math.round(h)} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
function isoDay(offset) { const d = new Date(Date.now() + 5.5 * 36e5); d.setUTCDate(d.getUTCDate() - offset); return d.toISOString().slice(0, 10); }

function sum(days, from) {
  const t = { spend: 0, imp: 0, clicks: 0, atc: 0, ic: 0, pur: 0, rev: 0 };
  days.filter((d) => d.d >= from).forEach((d) => { for (const k in t) t[k] += +d[k] || 0; });
  return t;
}

function Tile({ label, value, sub }) {
  return (
    <div className="rounded-2xl p-4 flex flex-col gap-1 min-w-0" style={card}>
      <span className="text-xs uppercase tracking-wider opacity-60">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      {sub && <span className="text-xs opacity-60">{sub}</span>}
    </div>
  );
}

export default function Ads() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [range, setRange] = useState(7);
  const load = async () => {
    setErr('');
    try { const r = await axios.get(`${API_URL}/ads/meta`, { timeout: 30000, withCredentials: true }); setData(r.data.data || false); }
    catch (e) { setErr(e.response?.data?.error || e.message); }
  };
  useEffect(() => { load(); }, []);

  const days = (data && data.days) || [];
  const t = useMemo(() => sum(days, isoDay(range - 1)), [data, range]);
  const roas = t.spend ? t.rev / t.spend : 0;
  const shown = useMemo(() => {
    const out = []; const by = Object.fromEntries(days.map((d) => [d.d, d]));
    for (let i = 29; i >= 0; i--) { const k = isoDay(i); out.push(by[k] || { d: k, spend: 0, pur: 0, rev: 0, clicks: 0 }); }
    return out;
  }, [data]);
  const max = Math.max(1, ...shown.map((d) => d.spend));

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pb-32 flex flex-col gap-5">
      <div className="rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center gap-4" style={card}>
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0" style={{ background: 'rgba(227,207,216,0.14)' }}>
          <Megaphone size={26} color="#e3cfd8" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-xl sm:text-2xl font-semibold">Meta ads</h2>
          <p className="text-sm opacity-60">
            {data ? `Updated ${ago(data.updated)} · account ${data.account} · pulled daily through the Claude Meta connection` : data === false ? 'No ad numbers yet' : 'Loading…'}
          </p>
        </div>
        <div className="flex gap-1 rounded-full p-1 self-start sm:self-auto" style={card}>
          {[7, 14, 30].map((n) => (
            <button key={n} onClick={() => setRange(n)} className="px-3 py-1.5 rounded-full text-sm"
              style={range === n ? { background: '#e3cfd8', color: '#1b1418' } : {}}>{n} days</button>
          ))}
          <button onClick={load} className="px-2 py-1.5 rounded-full opacity-70" aria-label="Reload"><RefreshCw size={15} /></button>
        </div>
      </div>
      {err && <div className="rounded-2xl p-4 text-sm" style={{ ...card, color: '#EF4444' }}>{err}</div>}

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Tile label="Spent" value={inr(t.spend)} sub={`last ${range} days`} />
            <Tile label="Purchases" value={t.pur} sub={t.pur ? `${inr(t.spend / t.pur)} each` : 'none from ads'} />
            <Tile label="Sales from ads" value={inr(t.rev)} />
            <Tile label="ROAS" value={t.spend ? roas.toFixed(2) + '×' : '–'} sub={t.clicks ? `${t.clicks.toLocaleString('en-IN')} clicks · ${t.atc} added to bag` : ''} />
          </div>

          <div className="rounded-3xl p-5 sm:p-6" style={card}>
            <div className="flex items-baseline justify-between mb-4">
              <h3 className="font-semibold">Spend per day, last 30 days</h3>
              <span className="text-xs opacity-60">tap a bar for that day</span>
            </div>
            <div className="flex items-end gap-[3px] h-36">
              {shown.map((d) => (
                <div key={d.d} className="flex-1 flex flex-col justify-end h-full group relative min-w-0"
                  title={`${d.d}: ${inr(d.spend)} spent, ${d.pur || 0} purchases, ${inr(d.rev)} sales`}>
                  <div className="rounded-t-[3px]" style={{ height: `${Math.max(d.spend ? 3 : 1, (d.spend / max) * 100)}%`, background: d.pur ? '#e3cfd8' : 'rgba(227,207,216,0.35)' }} />
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs opacity-50 mt-2 tabular-nums">
              <span>{shown[0].d.slice(5)}</span><span>{shown[shown.length - 1].d.slice(5)}</span>
            </div>
            <p className="text-xs opacity-60 mt-3">Solid bars are days with at least one purchase from ads.</p>
          </div>

          <div className="rounded-3xl p-5 sm:p-6 overflow-x-auto" style={card}>
            <h3 className="font-semibold mb-3">Days with spend</h3>
            <table className="w-full text-sm tabular-nums">
              <thead><tr className="text-left opacity-60 text-xs uppercase tracking-wider">
                <th className="py-2 pr-3">Day</th><th className="pr-3">Spent</th><th className="pr-3">Clicks</th><th className="pr-3">Added to bag</th><th className="pr-3">Purchases</th><th className="pr-3">Sales</th><th>ROAS</th>
              </tr></thead>
              <tbody>
                {[...days].filter((d) => d.spend > 0 || d.pur > 0).reverse().slice(0, 40).map((d) => (
                  <tr key={d.d} className="border-t" style={{ borderColor: 'var(--line, rgba(255,255,255,0.08))' }}>
                    <td className="py-2 pr-3">{d.d}</td><td className="pr-3">{inr(d.spend)}</td><td className="pr-3">{d.clicks}</td>
                    <td className="pr-3">{d.atc}</td><td className="pr-3">{d.pur}</td><td className="pr-3">{inr(d.rev)}</td>
                    <td>{d.spend ? (d.rev / d.spend).toFixed(2) + '×' : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {(data.campaigns30 || []).length > 0 && (
            <div className="rounded-3xl p-5 sm:p-6" style={card}>
              <h3 className="font-semibold mb-3">Campaigns, last 30 days</h3>
              <div className="flex flex-col gap-2">
                {data.campaigns30.map((c) => (
                  <div key={c.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                    <span className="font-medium flex-1 min-w-[10rem]">{c.name}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: c.status === 'ACTIVE' ? 'rgba(16,185,129,0.12)' : 'rgba(255,255,255,0.06)', color: c.status === 'ACTIVE' ? '#10B981' : undefined }}>{c.status === 'ACTIVE' ? 'Running' : 'Paused'}</span>
                    <span className="tabular-nums opacity-80">{inr(c.spend)} spent</span>
                    <span className="tabular-nums opacity-80">{c.pur || 0} purchases</span>
                    <span className="tabular-nums opacity-80">{c.spend ? (c.rev / c.spend).toFixed(2) + '×' : '–'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
