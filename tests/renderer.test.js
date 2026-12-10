import assert from 'node:assert/strict';
import test from 'node:test';
import { runAmidakujiDraw } from '../src/amida/engine.js';
import { renderAmidakujiGif } from '../src/renderer/gifRenderer.js';
import { renderAmidakujiPng } from '../src/renderer/pngRenderer.js';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('PNG・GIF画像生成: 日本語・長文名・少人数〜多人数で有効な画像バッファを生成する', () => {
  const cases = [
    {
      name: '2人テスト',
      participants: [
        { userId: '1', displayName: 'ふれろっぷ' },
        { userId: '2', displayName: 'とても長い名前の参加者テストさん12345' },
      ],
    },
    {
      name: 'クリスマスプレゼント交換2026',
      participants: [
        { userId: '1', displayName: 'ふれろっぷ' },
        { userId: '2', displayName: 'あやな' },
        { userId: '3', displayName: 'さくら餅' },
        { userId: '4', displayName: 'たろう' },
        { userId: '5', displayName: 'ミカン大好きマン' },
      ],
    },
    {
      name: '大人数プレゼント交換会',
      participants: Array.from({ length: 14 }, (_, idx) => ({
        userId: `u_${idx + 1}`,
        displayName: `メンバー${idx + 1}号`,
      })),
    },
  ];

  for (const tc of cases) {
    const draw = runAmidakujiDraw(tc.participants);

    const png = renderAmidakujiPng({
      eventName: tc.name,
      laneOrder: draw.laneOrder,
      totalRows: draw.totalRows,
      rungs: draw.rungs,
      trace: draw.trace,
      assignments: draw.assignments,
    });
    assert.ok(Buffer.isBuffer(png.buffer));
    assert.ok(png.buffer.length > 5000);
    assert.equal(png.buffer.subarray(0, 8).equals(PNG_MAGIC), true);
    assert.ok(png.width >= 740);
    assert.ok(png.height >= 400);

    const gif = renderAmidakujiGif({
      eventName: tc.name,
      laneOrder: draw.laneOrder,
      totalRows: draw.totalRows,
      rungs: draw.rungs,
      trace: draw.trace,
      assignments: draw.assignments,
      stepFrames: 12,
    });
    assert.ok(Buffer.isBuffer(gif.buffer));
    assert.equal(gif.buffer.subarray(0, 6).toString('ascii'), 'GIF89a');
    assert.ok(gif.buffer.length > 5000);
    // Discord通常アップロード上限（8MB）に十分な余裕をもって収まること
    assert.ok(gif.buffer.length < 7 * 1024 * 1024);
  }
});
