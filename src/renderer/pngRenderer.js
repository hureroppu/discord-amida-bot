import { createCanvas } from '@napi-rs/canvas';
import { ensureJapaneseFonts } from './fonts.js';
import {
  computeLayout,
  drawRoundedRect,
  fitSingleLineText,
  getLaneColor,
} from './layout.js';

/**
 * 共通のヘッダー・フッター・上下カード・ベースあみだ線を描画するヘルパー
 */
export function drawBaseHeaderAndCards(
  ctx,
  layout,
  fonts,
  { eventName, laneOrder, assignments, revealArrivals = true }
) {
  const { width, height, scale, headerHeight, ladderTopY, ladderBottomY } = layout;

  // 背景
  ctx.fillStyle = '#FAF8F5';
  ctx.fillRect(0, 0, width, height);

  // 外枠
  ctx.strokeStyle = '#E5DFD7';
  ctx.lineWidth = Math.max(1, Math.round(2 * scale));
  ctx.strokeRect(1, 1, width - 2, height - 2);

  // ヘッダー帯（グラデーション）
  const headerGrad = ctx.createLinearGradient(0, 0, width, headerHeight);
  headerGrad.addColorStop(0, '#C81E4E');
  headerGrad.addColorStop(0.55, '#E11D48');
  headerGrad.addColorStop(1, '#F43F5E');
  ctx.fillStyle = headerGrad;
  ctx.fillRect(0, 0, width, headerHeight);

  // ヘッダー装飾ライン
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(0, headerHeight - Math.max(2, Math.round(4 * scale)), width, Math.max(2, Math.round(4 * scale)));

  // イベントタイトル
  const titleFitted = fitSingleLineText(ctx, `プレゼント交換あみだくじ：${eventName}`, width - Math.round(72 * scale), {
    maxFontSize: Math.round(30 * scale),
    minFontSize: Math.round(16 * scale),
    fontFamily: fonts.bold,
  });
  ctx.font = `${titleFitted.fontSize}px ${fonts.bold}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(titleFitted.text, width / 2, Math.round(headerHeight * 0.42));

  // サブタイトル
  ctx.font = `${Math.round(15 * scale)}px ${fonts.regular}`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillText(
    `参加者 ${laneOrder.length}名  |  上の名前から色をたどると、プレゼントを贈る相手（下の名前）に到着します`,
    width / 2,
    Math.round(headerHeight * 0.76)
  );

  // 到着マップ: endLane -> { giverName, startLane, color }
  const arrivalByEndLane = new Map();
  for (const a of assignments) {
    arrivalByEndLane.set(a.endLane, {
      giverName: a.giverName,
      startLane: a.startLane,
      color: getLaneColor(a.startLane, laneOrder.length),
    });
  }

  // 上部カード（贈る側・スタート）
  const topCardY = headerHeight + Math.round(18 * scale);
  for (let i = 0; i < laneOrder.length; i += 1) {
    const person = laneOrder[i];
    const cx = layout.laneX(i);
    const color = getLaneColor(i, laneOrder.length);
    const x = cx - layout.cardWidth / 2;

    // 影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    drawRoundedRect(ctx, x + 2 * scale, topCardY + 3 * scale, layout.cardWidth, layout.cardHeight, 12 * scale);
    ctx.fill();

    // カード本体
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, x, topCardY, layout.cardWidth, layout.cardHeight, 12 * scale);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, Math.round(3 * scale));
    drawRoundedRect(ctx, x, topCardY, layout.cardWidth, layout.cardHeight, 12 * scale);
    ctx.stroke();

    // 上部カラーピル（番号ラベル）
    const pillW = Math.round(46 * scale);
    const pillH = Math.round(18 * scale);
    ctx.fillStyle = color;
    drawRoundedRect(ctx, cx - pillW / 2, topCardY - pillH / 2, pillW, pillH, 9 * scale);
    ctx.fill();

    ctx.font = `${Math.round(11 * scale)}px ${fonts.bold}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`#${i + 1}`, cx, topCardY + 0.5 * scale);

    // 参加者名
    const nameFit = fitSingleLineText(ctx, person.displayName, layout.cardWidth - Math.round(16 * scale), {
      maxFontSize: Math.round(18 * scale),
      minFontSize: Math.round(11 * scale),
      fontFamily: fonts.bold,
    });
    ctx.font = `${nameFit.fontSize}px ${fonts.bold}`;
    ctx.fillStyle = '#1E293B';
    ctx.fillText(nameFit.text, cx, topCardY + layout.cardHeight * 0.56);

    // カード下端から縦線スタート地点への接続線＆ドット
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, Math.round(4 * scale));
    ctx.beginPath();
    ctx.moveTo(cx, topCardY + layout.cardHeight);
    ctx.lineTo(cx, ladderTopY);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, ladderTopY, Math.max(3, Math.round(5.5 * scale)), 0, Math.PI * 2);
    ctx.fill();
  }

  // 下部カード（受け取る側・ゴール）
  const bottomCardY = ladderBottomY + Math.round(20 * scale);
  for (let i = 0; i < laneOrder.length; i += 1) {
    const person = laneOrder[i];
    const cx = layout.laneX(i);
    const arrival = arrivalByEndLane.get(i);
    const accentColor = revealArrivals && arrival ? arrival.color : '#94A3B8';
    const x = cx - layout.cardWidth / 2;
    const bottomCardH = Math.round(84 * scale);

    // 縦線ゴール地点からカード上端への接続線＆矢印
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2, Math.round(4 * scale));
    ctx.beginPath();
    ctx.moveTo(cx, ladderBottomY);
    ctx.lineTo(cx, bottomCardY);
    ctx.stroke();

    // 下向き矢印チップ
    const arrowSize = Math.max(4, Math.round(7 * scale));
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(cx, bottomCardY);
    ctx.lineTo(cx - arrowSize, bottomCardY - arrowSize * 1.4);
    ctx.lineTo(cx + arrowSize, bottomCardY - arrowSize * 1.4);
    ctx.closePath();
    ctx.fill();

    // 影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.08)';
    drawRoundedRect(ctx, x + 2 * scale, bottomCardY + 3 * scale, layout.cardWidth, bottomCardH, 12 * scale);
    ctx.fill();

    // カード本体
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, x, bottomCardY, layout.cardWidth, bottomCardH, 12 * scale);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2, Math.round(3 * scale));
    drawRoundedRect(ctx, x, bottomCardY, layout.cardWidth, bottomCardH, 12 * scale);
    ctx.stroke();

    // 受取人名
    const nameFit = fitSingleLineText(ctx, person.displayName, layout.cardWidth - Math.round(16 * scale), {
      maxFontSize: Math.round(18 * scale),
      minFontSize: Math.round(11 * scale),
      fontFamily: fonts.bold,
    });
    ctx.font = `${nameFit.fontSize}px ${fonts.bold}`;
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(nameFit.text, cx, bottomCardY + bottomCardH * 0.36);

    // 到着元バッジ（「← 〇〇さんから」）
    if (revealArrivals && arrival) {
      const badgeH = Math.round(24 * scale);
      const badgeW = layout.cardWidth - Math.round(14 * scale);
      const badgeX = cx - badgeW / 2;
      const badgeY = bottomCardY + bottomCardH - badgeH - Math.round(8 * scale);

      ctx.fillStyle = arrival.color;
      drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 8 * scale);
      ctx.fill();

      const fromText = fitSingleLineText(ctx, `← ${arrival.giverName}`, badgeW - Math.round(10 * scale), {
        maxFontSize: Math.round(12 * scale),
        minFontSize: Math.round(9 * scale),
        fontFamily: fonts.bold,
      });
      ctx.font = `${fromText.fontSize}px ${fonts.bold}`;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(fromText.text, cx, badgeY + badgeH / 2 + 0.5 * scale);
    } else {
      ctx.font = `${Math.round(11 * scale)}px ${fonts.regular}`;
      ctx.fillStyle = '#94A3B8';
      ctx.fillText('抽選中...', cx, bottomCardY + bottomCardH * 0.74);
    }
  }

  // フッター
  ctx.font = `${Math.round(12 * scale)}px ${fonts.regular}`;
  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    '全員が1人に贈り、1人から受け取る「1つの輪」を自動検証済み',
    width / 2,
    height - Math.round(layout.footerHeight / 2)
  );
}

/**
 * ベースとなるニュートラルな縦線・横線ガイドを描画する
 */
export function drawNeutralLadder(ctx, layout, rungs) {
  const { scale, laneCount, ladderTopY, ladderBottomY } = layout;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = Math.max(2, Math.round(6 * scale));

  // 縦線
  for (let col = 0; col < laneCount; col += 1) {
    const x = layout.laneX(col);
    ctx.beginPath();
    ctx.moveTo(x, ladderTopY);
    ctx.lineTo(x, ladderBottomY);
    ctx.stroke();
  }

  // 横線
  for (const rung of rungs) {
    const y = layout.yFromUnit(rung.row + 1);
    const x1 = layout.laneX(rung.col);
    const x2 = layout.laneX(rung.col + 1);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 高解像度あみだくじPNGバッファを生成する。
 * - 各縦セグメントはその区間を通る唯一の参加者の色で描画
 * - 各横線は左→右と右→左の2名の色を上下二本線で明確に描画（重なり・潰れ防止）
 */
export function renderAmidakujiPng({
  eventName,
  laneOrder,
  totalRows,
  rungs,
  trace,
  assignments,
}) {
  const fonts = ensureJapaneseFonts();
  const layout = computeLayout(laneOrder.length, totalRows, { scale: 1 });
  const canvas = createCanvas(layout.width, layout.height);
  const ctx = canvas.getContext('2d');

  // 1. ヘッダー・上下カード
  drawBaseHeaderAndCards(ctx, layout, fonts, {
    eventName,
    laneOrder,
    assignments,
    revealArrivals: true,
  });

  // 2. 下地のガイド線
  drawNeutralLadder(ctx, layout, rungs);

  // 3. 縦セグメントを各参加者の色で描画（あみだくじでは各縦区間は必ず1人だけが通過）
  ctx.save();
  ctx.lineCap = 'round';
  const vStrokeWidth = Math.max(4, Math.min(7, Math.round(layout.laneSpacing * 0.042)));
  for (const path of trace.paths) {
    const color = getLaneColor(path.startLane, laneOrder.length);
    ctx.strokeStyle = color;
    ctx.lineWidth = vStrokeWidth;
    for (const seg of path.segments) {
      if (seg.type !== 'vertical') continue;
      ctx.beginPath();
      ctx.moveTo(layout.laneX(seg.fromCol), layout.yFromUnit(seg.fromY));
      ctx.lineTo(layout.laneX(seg.toCol), layout.yFromUnit(seg.toY));
      ctx.stroke();
    }
  }

  // 4. 横線を二重カラーラインで描画（上側: 左→右の移動者、下側: 右→左の移動者）
  const offset = Math.max(2.5, vStrokeWidth * 0.55);
  const hStrokeWidth = Math.max(3, Math.round(vStrokeWidth * 0.72));

  for (const rt of trace.rungTravelers) {
    const y = layout.yFromUnit(rt.row + 1);
    const x1 = layout.laneX(rt.col);
    const x2 = layout.laneX(rt.col + 1);

    // 白い下地で交点をクッキリ分離
    ctx.strokeStyle = '#FAF8F5';
    ctx.lineWidth = offset * 2 + hStrokeWidth + 2;
    ctx.beginPath();
    ctx.moveTo(x1 + 3, y);
    ctx.lineTo(x2 - 3, y);
    ctx.stroke();

    // 左→右の通過者の色（上側ライン）
    if (rt.leftToRightStartLane !== null) {
      ctx.strokeStyle = getLaneColor(rt.leftToRightStartLane, laneOrder.length);
      ctx.lineWidth = hStrokeWidth;
      ctx.beginPath();
      ctx.moveTo(x1, y - offset);
      ctx.lineTo(x2, y - offset);
      ctx.stroke();
    }

    // 右→左の通過者の色（下側ライン）
    if (rt.rightToLeftStartLane !== null) {
      ctx.strokeStyle = getLaneColor(rt.rightToLeftStartLane, laneOrder.length);
      ctx.lineWidth = hStrokeWidth;
      ctx.beginPath();
      ctx.moveTo(x2, y + offset);
      ctx.lineTo(x1, y + offset);
      ctx.stroke();
    }

    // 両端の接続ノードドット
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(x1, y, Math.max(2.5, hStrokeWidth * 0.55), 0, Math.PI * 2);
    ctx.arc(x2, y, Math.max(2.5, hStrokeWidth * 0.55), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  return {
    buffer: canvas.toBuffer('image/png'),
    width: layout.width,
    height: layout.height,
  };
}
