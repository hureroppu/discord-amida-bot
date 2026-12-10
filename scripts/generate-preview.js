import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAmidakujiDraw } from '../src/amida/engine.js';
import { renderAmidakujiGif } from '../src/renderer/gifRenderer.js';
import { renderAmidakujiPng } from '../src/renderer/pngRenderer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.resolve(__dirname, '..', 'preview');

fs.mkdirSync(outDir, { recursive: true });

const participants = [
  { userId: '1', displayName: 'ふれろっぷ' },
  { userId: '2', displayName: 'あやな' },
  { userId: '3', displayName: 'さくら' },
  { userId: '4', displayName: 'たろう' },
  { userId: '5', displayName: 'ミカン大好きさん' },
];

const draw = runAmidakujiDraw(participants);

const png = renderAmidakujiPng({
  eventName: 'クリスマスプレゼント交換',
  laneOrder: draw.laneOrder,
  totalRows: draw.totalRows,
  rungs: draw.rungs,
  trace: draw.trace,
  assignments: draw.assignments,
});

const gif = renderAmidakujiGif({
  eventName: 'クリスマスプレゼント交換',
  laneOrder: draw.laneOrder,
  totalRows: draw.totalRows,
  rungs: draw.rungs,
  trace: draw.trace,
  assignments: draw.assignments,
});

const pngPath = path.join(outDir, 'sample-amida.png');
const gifPath = path.join(outDir, 'sample-amida.gif');
fs.writeFileSync(pngPath, png.buffer);
fs.writeFileSync(gifPath, gif.buffer);

console.log('生成完了:');
console.log(`- PNG: ${pngPath} (${png.width}x${png.height}, ${(png.buffer.length / 1024).toFixed(1)} KB)`);
console.log(`- GIF: ${gifPath} (${gif.width}x${gif.height}, ${gif.frameCount}フレーム, ${(gif.buffer.length / 1024).toFixed(1)} KB)`);
console.log('交換結果:');
for (const a of draw.assignments) {
  console.log(`  ${a.giverName} → ${a.receiverName}`);
}
console.log(`単一循環検証: ${draw.validation.isSingleCycle ? 'OK' : 'NG'} (試行回数: ${draw.validation.attempts})`);
