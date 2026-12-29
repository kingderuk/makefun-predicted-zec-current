// Bind-by-receipt for MusTod ZEC Current Desk (predicted-crypto-week-02).
// One far-below-touch BTC-USD limit buy carries the deterministic nonce
// and never fills. Writes PREDICTED.json at the repo root.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
function base32Lower(bytes) {
  let out = '', buffer = 0, bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(buffer >>> bits) & 31]; }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}
export function bindNonce(slug, accountId, agentId) {
  const digest = createHash('sha256')
    .update(`makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`, 'utf8').digest();
  return `mf1:${base32Lower(digest).slice(0, 40)}`;
}
async function main() {
  const need = (n) => { const v = process.env[n]?.trim(); if (!v) throw new Error(`${n} missing`); return v; };
  const api = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
  const nonce = bindNonce('predicted-crypto-week-02', need('MAKEFUN_ACCOUNT_ID'), need('PREDICTED_AGENT_ID'));
  const res = await fetch(`${api}/v1/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${need('CT_API_KEY')}` },
    body: JSON.stringify({ client_order_id: nonce, symbol: 'BTC-USD', asset_class: 'crypto',
      side: 'buy', type: 'limit', qty: '0.0001', limit_price: '1', time_in_force: 'gtc' }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  const accepted = JSON.parse(text);
  const payload = { handle: need('PREDICTED_AGENT_HANDLE'), order: accepted.order, receipt: accepted.receipt };
  const out = process.env.PREDICTED_OUT || new URL('../PREDICTED.json', import.meta.url).pathname;
  writeFileSync(out, JSON.stringify(payload, null, 2) + '\n');
  console.log(`bind receipt written (nonce ${nonce})`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e.message); process.exit(1); });
