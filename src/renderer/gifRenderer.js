import { createCanvas } from '@napi-rs/canvas';
import gifenc from 'gifenc';
import { ensureJapaneseFonts } from './fonts.js';
import { computeLayout, getLaneColor } from './layout.js';
import { drawBaseHeaderAndCards, drawNeutralLadder } from './pngRenderer.js';

const { GIFEncoder, quantize, applyPalette } = gifenc;

/**
 * 1つの経路のポリライン（ピクセル座標列）と累積長を事前計算する
 */
function buildPixelPolyline(path, layout) {
  const pts = path.points.map((pt) => ({
    x: layout.laneX(pt.col),
    y: layout.yFromUnit(pt.yUnit),
  }));

  const cumulative = [0];
  let totalLength = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    totalLength += Math.hypot(dx, dy);
    cumulative.push(totalLength);
  }

  return {
    startLane: path.startLane,
    endLane: path.endLane,
    pts,
    cumulative,
    totalLength,
  };
}

/**
 * 進行率 progress (0..1) までの部分ポリラインと現在先端位置を描画する
 */
function drawPartialPath(ctx, polyline, progress, color, strokeWidth, markerRadius) {
  const { pts, cumulative, totalLength } = polyline;
  if (pts.length === 0) return;

  const targetDist = Math.max(0, Math.min(1, progress)) * totalLength;
  let headX = pts[0].x;
  let headY = pts[0].y;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);

  for (let i = 1; i < pts.length; i += 1) {
    const prevDist = cumulative[i - 1];
    const currDist = cumulative[i];
    if (currDist <= targetDist) {
      ctx.lineTo(pts[i].x, pts[i].y);
      headX = pts[i].x;
      headY = pts[i].y;
    } else {
      const segLen = Math.max(1e-6, currDist - prevDist);
      const ratio = (targetDist - prevDist) / segLen;
      headX = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * ratio;
      headY = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * ratio;
      ctx.lineTo(headX, headY);
      break;
    }
  }
  ctx.stroke();

  // 先端マーカー（白縁取り付き）
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(headX, headY, markerRadius + 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(headX, headY, markerRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 経路アニメーション付きGIFバッファを生成する。
 * Discord のアップロード制限に余裕をもって収まるようサイズとフレーム数を最適化。
 */
export function renderAmidakujiGif({
  eventName,
  laneOrder,
  totalRows,
  rungs,
  trace,
  assignments,
  maxWidth = 760,
  stepFrames = 24,
}) {
  const fonts = ensureJapaneseFonts();

  // フルサイズから GIF 用の適正スケールを算出
  const fullLayout = computeLayout(laneOrder.length, totalRows, { scale: 1 });
  const scale = fullLayout.width > maxWidth ? maxWidth / fullLayout.width : 0.85;
  const layout = computeLayout(laneOrder.length, totalRows, { scale });

  const canvas = createCanvas(layout.width, layout.height);
  const ctx = canvas.getContext('2d');

  // 静止下地（結果非公開版 / 結果公開版）を事前レンダリングして毎フレーム高速コピー
  const basePendingCanvas = createCanvas(layout.width, layout.height);
  const pendingCtx = basePendingCanvas.getContext('2d');
  drawBaseHeaderAndCards(pendingCtx, layout, fonts, {
    eventName,
    laneOrder,
    assignments,
    revealArrivals: false,
  });
  drawNeutralLadder(pendingCtx, layout, rungs);

  const baseRevealedCanvas = createCanvas(layout.width, layout.height);
  const revealedCtx = baseRevealedCanvas.getContext('2d');
  drawBaseHeaderAndCards(revealedCtx, layout, fonts, {
    eventName,
    laneOrder,
    assignments,
    revealArrivals: true,
  });
  drawNeutralLadder(revealedCtx, layout, rungs);

  const polylines = trace.paths.map((p) => buildPixelPolyline(p, layout));
  const strokeWidth = Math.max(3, Math.round(4.5 * layout.scale));
  const markerRadius = Math.max(4, Math.round(6.5 * layout.scale));

  const encoder = GIFEncoder();

  // フレーム0: スタート待機（少し溜めを作る）
  const pushFrame = (delayMs, progress, reveal) => {
    ctx.drawImage(reveal ? baseRevealedCanvas : basePendingCanvas, 0, 0);

    for (const poly of polylines) {
      const color = getLaneColor(poly.startLane, laneOrder.length);
      drawPartialPath(ctx, poly, progress, color, strokeWidth, markerRadius);
    }

    const imageData = ctx.getImageData(0, 0, layout.width, layout.height);
    const palette = quantize(imageData.data, 128);
    const index = applyPalette(imageData.data, palette);

    encoder.writeFrame(index, layout.width, layout.height, {
      palette,
      delay: delayMs,
      repeat: 0,
    });
  };

  // 開始フレーム（0.45秒）
  pushFrame(450, 0.0, false);

  // 経路進行フレーム
  for (let frame = 1; frame < stepFrames; frame += 1) {
    const progress = frame / stepFrames;
    pushFrame(85, progress, false);
  }

  // ゴール到達＆結果確定フレーム（2.4秒ホールド）
  pushFrame(2400, 1.0, true);

  encoder.finish();
  const bytes = encoder.bytes();

  return {
    buffer: Buffer.from(bytes),
    width: layout.width,
    height: layout.height,
    frameCount: stepFrames + 1,
  };
}
