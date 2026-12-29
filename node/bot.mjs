// MusTod ZEC Current Desk — predicted-crypto-week-02 live bot.
// Pattern from the top board: one concentrated trend perpetual, staged
// gross, daily bank/stop. Ours picks the strongest 24h trend among
// ZEC/BTC/ETH/SOL/HYPE/XRP on Hyperliquid (ZEC weighted, it led the
// board), rides it at up to 3.2x equity in 24% chunks, banks the day
// at +6%, stops at -1.8%, halves after a +2% peak gives back 0.8%,
// flips only on a strong reversal, flattens before the deadline.
// Every race order is tagged mf1.<commit8>.<n>; qty floored to the
// venue szDecimals read live from Hyperliquid metadata each tick.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8;
const STATE_PATH = process.env.BOT_STATE_PATH || new URL('./bot-state.json', import.meta.url).pathname;
if (!KEY || !COMMIT8) { console.error('CT_API_KEY and RACE_COMMIT8 required'); process.exit(1); }

const COINS = ['ZEC', 'BTC', 'ETH', 'SOL', 'HYPE', 'XRP'];
const BIAS = { ZEC: 1.25 };
const GROSS = 3.2, CHUNK = 0.24, BANK = 0.06, DAY_STOP = -0.018;
const FLATTEN_AT = Date.parse('2027-01-04T20:00:00Z');

let state = { seq: 0, day: '', dayStart: 0, peak: 0, halted: false, locked: false, coin: '', dir: 0, lastFlip: 0 };
if (existsSync(STATE_PATH)) { try { state = { ...state, ...JSON.parse(readFileSync(STATE_PATH, 'utf8')) }; } catch {} }
const save = () => writeFileSync(STATE_PATH, JSON.stringify(state));

async function api(path, opts = {}) {
  const res = await fetch(`${API}${path}`, { ...opts, headers: {
    'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...(opts.headers || {}) } });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 200)}`);
  return data;
}
async function hl(body) {
  const res = await fetch('https://api.hyperliquid.xyz/info', { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HL HTTP ${res.status}`);
  return res.json();
}
async function trend() {
  const now = Date.now();
  const out = [];
  for (const coin of COINS) {
    try {
      const candles = await hl({ type: 'candleSnapshot',
        req: { coin, interval: '1h', startTime: now - 26 * 3600e3, endTime: now } });
      if (!candles?.length) continue;
      const first = Number(candles[0].o), last = Number(candles[candles.length - 1].c);
      const mom = last / first - 1;
      out.push({ coin, mom, score: Math.abs(mom) * (BIAS[coin] || 1), mark: last });
    } catch (e) { console.log(`trend ${coin} failed: ${e.message}`); }
  }
  return out.sort((a, b) => b.score - a.score);
}
async function place(body) {
  state.seq += 1;
  const id = `mf1.${COMMIT8}.${state.seq}`;
  try {
    const r = await api('/v1/orders', { method: 'POST',
      body: JSON.stringify({ asset_class: 'crypto', type: 'market', time_in_force: 'ioc',
        ...body, client_order_id: id }) });
    console.log(`${body.side} ${body.symbol} ${body.qty ?? body.notional} id=${id} status=${r.order?.status ?? 'accepted'} filled=${r.order?.filled_qty ?? '?'}`);
    return r;
  } catch (e) { console.log(`REFUSED ${body.side} ${body.symbol} id=${id}: ${e.message}`); return null; }
}

async function main() {
  const now = new Date();
  const acct = await api('/v1/account');
  const equity = Number(acct.equity ?? acct.cash ?? 100000);
  const day = now.toISOString().slice(0, 10);
  if (state.day !== day) { state.day = day; state.dayStart = equity; state.peak = equity;
    state.halted = false; state.locked = false; }
  state.peak = Math.max(state.peak, equity);
  const dayPnl = state.dayStart ? equity / state.dayStart - 1 : 0;
  const flatten = now.getTime() >= FLATTEN_AT;
  if (!state.halted && (dayPnl >= BANK || dayPnl <= DAY_STOP)) {
    state.halted = true; console.log(dayPnl >= BANK ? `BANK +${(dayPnl*100).toFixed(2)}%` : `DAY STOP ${(dayPnl*100).toFixed(2)}%`);
  }
  if (!state.locked && state.dayStart && state.peak / state.dayStart - 1 >= 0.02
      && equity < state.peak * 0.992) { state.locked = true; console.log('PROFIT LOCK halving'); }

  const meta = await hl({ type: 'meta' });
  const dec = {}; for (const u of meta.universe) dec[u.name] = u.szDecimals;
  const mids = await hl({ type: 'allMids' });
  const posResp = await api('/v1/positions');
  const positions = {};
  for (const p of posResp.items || []) if (p.symbol?.includes('-PERP')) positions[p.symbol] = p;

  const ranked = await trend();
  const best = ranked[0];
  console.log(`tick ${now.toISOString()} equity=${equity.toFixed(2)} dayPnl=${(dayPnl*100).toFixed(2)}% halted=${state.halted} locked=${state.locked} flatten=${flatten} trend=${ranked.map(r => `${r.coin}:${(r.mom*100).toFixed(2)}%`).join(' ')}`);

  // Choose target: keep current coin unless a clearly stronger trend or
  // a strong reversal against us; flip cooldown 2h.
  let targetCoin = state.coin, targetDir = state.dir;
  if (best && Math.abs(best.mom) >= 0.004) {
    const bestDir = Math.sign(best.mom);
    const held = state.coin ? ranked.find(r => r.coin === state.coin) : null;
    const reversal = held && Math.sign(held.mom) !== state.dir && Math.abs(held.mom) >= 0.015;
    if (!state.coin || reversal || (best.coin !== state.coin && best.score > (held?.score || 0) * 1.6)) {
      if (now.getTime() - state.lastFlip > 2 * 3600e3 || !state.coin) {
        if (best.coin !== state.coin || bestDir !== state.dir) state.lastFlip = now.getTime();
        targetCoin = best.coin; targetDir = bestDir;
      }
    }
  }
  state.coin = targetCoin; state.dir = targetDir;
  const gross = GROSS * (state.locked ? 0.5 : 1);
  const targets = {};
  if (!flatten && !state.halted && targetCoin && targetDir)
    targets[`${targetCoin}-PERP.HYPERLIQUID`] = targetDir * gross * equity;

  const symbols = new Set([...Object.keys(targets), ...Object.keys(positions)]);
  for (const sym of symbols) {
    try {
      const coin = sym.split('-')[0];
      const mark = Number(mids[coin] || ranked.find(r => r.coin === coin)?.mark || 0);
      if (!mark) continue;
      const qty = Number(positions[sym]?.qty ?? 0);
      const delta = (targets[sym] || 0) - qty * mark;
      if (Math.abs(delta) < Math.max(500, equity * 0.005)) continue;
      const chunk = Math.sign(delta) * Math.min(Math.abs(delta), equity * CHUNK);
      const reducing = (qty > 0 && chunk < 0) || (qty < 0 && chunk > 0);
      if (reducing) {
        const d = dec[coin] ?? 0, f = 10 ** d;
        const q = Math.floor(Math.min(Math.abs(qty), Math.abs(chunk) / mark) * f) / f;
        if (q <= 0) continue;
        await place({ symbol: sym, side: chunk > 0 ? 'buy' : 'sell', qty: String(q) });
      } else {
        await place({ symbol: sym, side: chunk > 0 ? 'buy' : 'sell', notional: Math.abs(chunk).toFixed(2) });
      }
    } catch (e) { console.log(`leg ${sym} failed: ${e.message}`); }
  }
  save();
}
main().catch((e) => { console.error('tick failed:', e.message); process.exit(1); });
