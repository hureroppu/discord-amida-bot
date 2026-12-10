/**
 * あみだくじの横線配列を検証する
 * - すべての横線が 0 <= col < laneCount - 1 の範囲内
 * - すべての横線が 0 <= row < totalRows の範囲内
 * - 同一 row 上に重複・隣接（col と col + 1）する横線が存在しない
 */
export function validateRungs(laneCount, totalRows, rungs) {
  const errors = [];
  if (!Number.isInteger(laneCount) || laneCount < 2) {
    errors.push('縦線の本数は2以上である必要があります。');
  }
  if (!Number.isInteger(totalRows) || totalRows < 1) {
    errors.push('段数（totalRows）は1以上である必要があります。');
  }
  if (!Array.isArray(rungs)) {
    errors.push('横線データが配列ではありません。');
    return { valid: false, errors };
  }

  const byRow = new Map();
  for (let i = 0; i < rungs.length; i += 1) {
    const rung = rungs[i];
    if (
      !rung ||
      !Number.isInteger(rung.row) ||
      !Number.isInteger(rung.col)
    ) {
      errors.push(`横線[${i}]の row または col が整数ではありません。`);
      continue;
    }
    if (rung.row < 0 || rung.row >= totalRows) {
      errors.push(`横線[${i}]の row=${rung.row} が範囲外です (0..${totalRows - 1})。`);
    }
    if (rung.col < 0 || rung.col >= laneCount - 1) {
      errors.push(`横線[${i}]の col=${rung.col} が範囲外です (0..${laneCount - 2})。`);
    }

    if (!byRow.has(rung.row)) {
      byRow.set(rung.row, new Set());
    }
    const cols = byRow.get(rung.row);
    if (cols.has(rung.col)) {
      errors.push(`同一段(row=${rung.row})に重複する横線(col=${rung.col})があります。`);
    }
    if (cols.has(rung.col - 1) || cols.has(rung.col + 1)) {
      errors.push(
        `同一段(row=${rung.row})に隣接する横線(col=${rung.col})が交差/接触しています。`
      );
    }
    cols.add(rung.col);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 各スタート縦線から横線を厳密にたどり、到達先と詳細経路（描画用）を算出する。
 *
 * 座標モデル（正規化段座標）:
 * - y = 0: 上端（スタート）
 * - y = row + 1: 各段の横線の高さ (row = 0 .. totalRows - 1)
 * - y = totalRows + 1: 下端（ゴール）
 */
export function traceAmidakuji(laneCount, totalRows, rungs) {
  const rungCheck = validateRungs(laneCount, totalRows, rungs);
  if (!rungCheck.valid) {
    throw new Error(`不正なあみだくじ横線データ: ${rungCheck.errors.join(' / ')}`);
  }

  // row -> Map<col, rungIndex>
  const rowMap = Array.from({ length: totalRows }, () => new Map());
  rungs.forEach((rung, idx) => {
    rowMap[rung.row].set(rung.col, idx);
  });

  // 各横線を通過する左右のスタートレーンを記録（画像描画用）
  const rungTravelers = rungs.map((rung) => ({
    row: rung.row,
    col: rung.col,
    leftToRightStartLane: null,
    rightToLeftStartLane: null,
  }));

  const paths = [];
  const permutation = new Array(laneCount);

  for (let startLane = 0; startLane < laneCount; startLane += 1) {
    let currentCol = startLane;
    const points = [{ col: currentCol, yUnit: 0 }];
    const segments = [];

    for (let row = 0; row < totalRows; row += 1) {
      const rungY = row + 1;
      const mapAtRow = rowMap[row];

      // まず真下に横線の高さまで進む
      const prevPoint = points[points.length - 1];
      points.push({ col: currentCol, yUnit: rungY });
      segments.push({
        type: 'vertical',
        startLane,
        fromCol: prevPoint.col,
        fromY: prevPoint.yUnit,
        toCol: currentCol,
        toY: rungY,
      });

      // 右への横線があれば右に移動、左への横線があれば左に移動
      if (mapAtRow.has(currentCol)) {
        const rungIdx = mapAtRow.get(currentCol);
        rungTravelers[rungIdx].leftToRightStartLane = startLane;
        const nextCol = currentCol + 1;
        points.push({ col: nextCol, yUnit: rungY });
        segments.push({
          type: 'horizontal',
          direction: 'right',
          rungIndex: rungIdx,
          startLane,
          fromCol: currentCol,
          fromY: rungY,
          toCol: nextCol,
          toY: rungY,
        });
        currentCol = nextCol;
      } else if (mapAtRow.has(currentCol - 1)) {
        const rungIdx = mapAtRow.get(currentCol - 1);
        rungTravelers[rungIdx].rightToLeftStartLane = startLane;
        const nextCol = currentCol - 1;
        points.push({ col: nextCol, yUnit: rungY });
        segments.push({
          type: 'horizontal',
          direction: 'left',
          rungIndex: rungIdx,
          startLane,
          fromCol: currentCol,
          fromY: rungY,
          toCol: nextCol,
          toY: rungY,
        });
        currentCol = nextCol;
      }
    }

    // 最後の段から下端まで進む
    const lastPoint = points[points.length - 1];
    const bottomY = totalRows + 1;
    points.push({ col: currentCol, yUnit: bottomY });
    segments.push({
      type: 'vertical',
      startLane,
      fromCol: lastPoint.col,
      fromY: lastPoint.yUnit,
      toCol: currentCol,
      toY: bottomY,
    });

    permutation[startLane] = currentCol;
    paths.push({
      startLane,
      endLane: currentCol,
      points,
      segments,
    });
  }

  return {
    laneCount,
    totalRows,
    permutation,
    paths,
    rungTravelers,
  };
}

/**
 * レーン配列とあみだくじトレース結果から「贈る人 → 受け取る人」の対応表を生成する。
 * 上部と下部は同じ laneOrder を配置し、レーン i から到達したレーン endLane の参加者を相手とする。
 */
export function buildAssignmentsFromTrace(laneOrder, traceResult) {
  return traceResult.paths.map((path) => {
    const giver = laneOrder[path.startLane];
    const receiver = laneOrder[path.endLane];
    return {
      giverId: giver.userId,
      giverName: giver.displayName,
      receiverId: receiver.userId,
      receiverName: receiver.displayName,
      receiverNote: receiver.note || '',
      startLane: path.startLane,
      endLane: path.endLane,
    };
  });
}
