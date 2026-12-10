const BASE_PALETTE = [
  '#E11D48', // ローズレッド
  '#2563EB', // ロイヤルブルー
  '#059669', // エメラルドグリーン
  '#D97706', // アンバーオレンジ
  '#7C3AED', // バイオレット
  '#0891B2', // ティールシアン
  '#DB2777', // マゼンタピンク
  '#4F46E5', // インディゴ
  '#65A30D', // ライムグリーン
  '#EA580C', // ブライトオレンジ
  '#9333EA', // パープル
  '#0D9488', // ダークティール
  '#B91C1C', // クリムゾン
  '#1D4ED8', // ディープブルー
  '#15803D', // フォレストグリーン
  '#B45309', // ディープアンバー
];

/**
 * レーン番号ごとの識別しやすい色を返す
 */
export function getLaneColor(laneIndex, totalLanes) {
  if (laneIndex < BASE_PALETTE.length) {
    return BASE_PALETTE[laneIndex];
  }
  const hue = Math.round(((laneIndex * 137.508) % 360 + (360 / Math.max(1, totalLanes))) % 360);
  return `hsl(${hue}, 72%, 44%)`;
}

/**
 * 参加人数と段数から見やすいレスポンシブレイアウトを算出する
 */
export function computeLayout(laneCount, totalRows, { scale = 1 } = {}) {
  let baseLaneSpacing;
  if (laneCount <= 3) {
    baseLaneSpacing = 200;
  } else if (laneCount <= 6) {
    baseLaneSpacing = 165;
  } else if (laneCount <= 10) {
    baseLaneSpacing = 142;
  } else if (laneCount <= 16) {
    baseLaneSpacing = 122;
  } else if (laneCount <= 24) {
    baseLaneSpacing = 104;
  } else {
    baseLaneSpacing = 90;
  }

  let baseRowStep;
  if (totalRows <= 10) {
    baseRowStep = 50;
  } else if (totalRows <= 18) {
    baseRowStep = 40;
  } else if (totalRows <= 26) {
    baseRowStep = 33;
  } else {
    baseRowStep = 27;
  }

  const laneSpacing = Math.round(baseLaneSpacing * scale);
  const rowStep = Math.round(baseRowStep * scale);
  const sidePadding = Math.round(Math.max(96, baseLaneSpacing * 0.65) * scale);
  const headerHeight = Math.round(108 * scale);
  const topCardAreaHeight = Math.round(104 * scale);
  const bottomCardAreaHeight = Math.round(132 * scale);
  const footerHeight = Math.round(44 * scale);

  const ladderTopY = headerHeight + topCardAreaHeight;
  const ladderHeight = (totalRows + 1) * rowStep;
  const ladderBottomY = ladderTopY + ladderHeight;

  const minWidth = Math.round(740 * scale);
  const contentWidth = sidePadding * 2 + Math.max(1, laneCount - 1) * laneSpacing;
  const width = Math.max(minWidth, contentWidth);
  const height = ladderBottomY + bottomCardAreaHeight + footerHeight;

  // 参加人数が少ない場合でも中央揃えで見栄えよく配置
  const actualLadderWidth = Math.max(0, laneCount - 1) * laneSpacing;
  const leftStartX = Math.round((width - actualLadderWidth) / 2);

  const cardWidth = Math.min(
    Math.round(laneSpacing * 0.88),
    Math.round(154 * scale)
  );
  const cardHeight = Math.round(64 * scale);

  const laneX = (col) => leftStartX + col * laneSpacing;
  const yFromUnit = (yUnit) => ladderTopY + yUnit * rowStep;

  return {
    scale,
    width,
    height,
    laneCount,
    totalRows,
    laneSpacing,
    rowStep,
    sidePadding,
    headerHeight,
    topCardAreaHeight,
    bottomCardAreaHeight,
    footerHeight,
    ladderTopY,
    ladderHeight,
    ladderBottomY,
    leftStartX,
    cardWidth,
    cardHeight,
    laneX,
    yFromUnit,
  };
}

/**
 * 角丸矩形パスを描く
 */
export function drawRoundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * 長い名前をカード幅に収まるように文字サイズ自動調整＋必要時のみ省略記号を付与する
 */
export function fitSingleLineText(
  ctx,
  text,
  maxWidth,
  { maxFontSize = 18, minFontSize = 11, fontFamily = 'sans-serif' } = {}
) {
  const safeText = String(text ?? '').trim() || '参加者';
  let fontSize = maxFontSize;

  while (fontSize >= minFontSize) {
    ctx.font = `${fontSize}px ${fontFamily}`;
    if (ctx.measureText(safeText).width <= maxWidth) {
      return { text: safeText, fontSize };
    }
    fontSize -= 1;
  }

  ctx.font = `${minFontSize}px ${fontFamily}`;
  const ellipsis = '…';
  let truncated = safeText;
  while (truncated.length > 1 && ctx.measureText(truncated + ellipsis).width > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return { text: `${truncated}${ellipsis}`, fontSize: minFontSize };
}
