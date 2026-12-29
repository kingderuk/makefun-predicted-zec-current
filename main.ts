// MusTod ZEC Current Desk sandbox entrypoint (predicted-crypto-week-02).
// Offline: copies the bind receipt PREDICTED.json to the output dir.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const botDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
copyFileSync(join(botDir, 'PREDICTED.json'), join(outDir, 'PREDICTED.json'));
console.log('bind receipt copied');
