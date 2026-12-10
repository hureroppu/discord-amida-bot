import { randomInt } from 'node:crypto';

/**
 * 暗号学的に安全な Fisher-Yates シャッフル（非破壊）
 */
export function secureShuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 参加人数に応じた見やすい段数（行数）を算出する
 */
export function computeDefaultRows(laneCount) {
  if (laneCount <= 2) return 7;
  if (laneCount <= 4) return 11;
  if (laneCount <= 8) return 15;
  if (laneCount <= 14) return 20;
  return Math.min(34, laneCount + 10);
}

/**
 * ランダムな非重複・非交差の横線群を生成する。
 *
 * 数学的ポイント:
 * n人の単一循環（n-cycle）の置換パリティは (-1)^(n-1) であるため、
 * 横線の総本数の偶奇が (n - 1) % 2 と一致しない限り n-cycle にはなり得ない。
 * ランダム生成後に必要に応じて1本だけ有効な横線を調整し、パリティ条件を満たすようにする。
 */
export function generateRandomRungs(laneCount, totalRows = computeDefaultRows(laneCount)) {
  if (laneCount < 2) {
    throw new Error('縦線は2本以上必要です。');
  }

  const gapCount = laneCount - 1;
  const grid = Array.from({ length: totalRows }, () => new Set());
  const gapUsage = new Array(gapCount).fill(0);

  // 各段でランダムに非隣接かつ直前段の同列連発を避けた横線を配置
  for (let row = 0; row < totalRows; row += 1) {
    const colOrder = secureShuffle(Array.from({ length: gapCount }, (_, idx) => idx));
    const maxRungsInRow = Math.max(1, Math.ceil(gapCount / 2));
    let placedInRow = 0;

    for (const col of colOrder) {
      if (placedInRow >= maxRungsInRow) break;
      if (grid[row].has(col - 1) || grid[row].has(col + 1)) continue;
      // 直前の段と同じ列に連続する往復横線を避けて見やすくする
      if (row > 0 && grid[row - 1].has(col)) continue;
      // 見た目の密度がちょうど良くなるよう約45%の確率で配置
      if (randomInt(0, 100) < 45) {
        grid[row].add(col);
        gapUsage[col] += 1;
        placedInRow += 1;
      }
    }
  }

  // どの隣接ペア間にも最低1本は横線が入るように補完（孤立した直線防止）
  for (let col = 0; col < gapCount; col += 1) {
    if (gapUsage[col] > 0) continue;
    const candidateRows = [];
    for (let row = 0; row < totalRows; row += 1) {
      if (!grid[row].has(col) && !grid[row].has(col - 1) && !grid[row].has(col + 1)) {
        candidateRows.push(row);
      }
    }
    if (candidateRows.length > 0) {
      const pickedRow = candidateRows[randomInt(0, candidateRows.length)];
      grid[pickedRow].add(col);
      gapUsage[col] += 1;
    }
  }

  // パリティ調整: n-cycle は (n - 1) % 2 の偶奇が必要
  const targetParity = (laneCount - 1) % 2;
  let totalRungs = grid.reduce((acc, s) => acc + s.size, 0);

  if (totalRungs % 2 !== targetParity) {
    // まず追加可能なスロットを探す
    const addable = [];
    for (let row = 0; row < totalRows; row += 1) {
      for (let col = 0; col < gapCount; col += 1) {
        if (!grid[row].has(col) && !grid[row].has(col - 1) && !grid[row].has(col + 1)) {
          addable.push({ row, col });
        }
      }
    }

    if (addable.length > 0) {
      const pick = addable[randomInt(0, addable.length)];
      grid[pick.row].add(pick.col);
      totalRungs += 1;
    } else {
      // 追加できない場合は既存横線から1本ランダムに削除
      const removable = [];
      for (let row = 0; row < totalRows; row += 1) {
        for (const col of grid[row]) {
          removable.push({ row, col });
        }
      }
      if (removable.length > 0) {
        const pick = removable[randomInt(0, removable.length)];
        grid[pick.row].delete(pick.col);
        totalRungs -= 1;
      }
    }
  }

  const rungs = [];
  for (let row = 0; row < totalRows; row += 1) {
    const cols = [...grid[row]].sort((a, b) => a - b);
    for (const col of cols) {
      rungs.push({ row, col });
    }
  }

  return { totalRows, rungs };
}

/**
 * Sattolo のアルゴリズムで一様ランダムな単一循環（n-cycle）置換 π を生成する。
 * 任意の i について π[i] !== i かつ 1つの長さ n の輪になる。
 */
export function generateUniformSingleCyclePermutation(n) {
  if (n < 2) {
    throw new Error('単一循環の生成には2人以上必要です。');
  }
  const perm = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = randomInt(0, i); // 0 .. i-1（自分自身は選ばない）
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  return perm;
}

/**
 * 安全な代替あみだくじ生成処理（最大試行回数超過時のフォールバック用）。
 *
 * 1. 上部にランダムな非交差横線群を少し配置する
 * 2. 一様ランダムな単一循環置換 π を Sattolo アルゴリズムで決定する
 * 3. 上部横線を通過した後のトークン配列から、目的の最終配置 target[endLane] = startLane
 *    へ至る隣接互換列（横線列）を厳密に算出する
 * 4. 隣接しない横線同士を同一段に安全に詰めて非交差あみだくじを構築する
 *
 * ※ 結果を上書きするのではなく、実際にたどると必ず単一循環になる横線そのものを構築する。
 */
export function generateConstructiveSingleCycleRungs(laneCount) {
  if (laneCount < 2) {
    throw new Error('縦線は2本以上必要です。');
  }

  // 目標の単一循環置換 π: startLane -> endLane
  const pi = generateUniformSingleCyclePermutation(laneCount);

  // 最終段の下端で、レーン endLane にいるべきトークンは startLane（つまり π^{-1}[endLane]）
  const targetBottomTokens = new Array(laneCount);
  for (let startLane = 0; startLane < laneCount; startLane += 1) {
    targetBottomTokens[pi[startLane]] = startLane;
  }

  // 上部に自然な見た目のランダム横線レイヤーを数段生成
  const prefixRows = Math.max(3, Math.min(8, Math.ceil(laneCount / 2) + 2));
  const prefix = generateRandomRungs(laneCount, prefixRows);

  // 上部横線を通過した後の各レーンのトークン状態 current[col] = startLane
  const current = Array.from({ length: laneCount }, (_, i) => i);
  for (const rung of prefix.rungs) {
    [current[rung.col], current[rung.col + 1]] = [
      current[rung.col + 1],
      current[rung.col],
    ];
  }

  // current を targetBottomTokens に一致させるための隣接互換列を算出
  // 各位置 pos = 0..n-1 に targetBottomTokens[pos] を左へバブル移動させる
  const completionCols = [];
  for (let pos = 0; pos < laneCount; pos += 1) {
    const desiredToken = targetBottomTokens[pos];
    let idx = current.indexOf(desiredToken);
    while (idx > pos) {
      const swapCol = idx - 1;
      [current[swapCol], current[idx]] = [current[idx], current[swapCol]];
      completionCols.push(swapCol);
      idx -= 1;
    }
  }

  // prefix.rungs の後に completionCols を安全に段詰めする（順序依存を壊さないように配置）
  // 各列の「次に置ける最小の段」を追跡すれば、スワップ順序を100%保持しつつ非交差でコンパクト化できる
  const minRowForLane = new Array(laneCount).fill(prefixRows);
  const packedCompletionRungs = [];

  for (const col of completionCols) {
    // この横線は lane col と lane col+1 を使うため、両レーンの最新使用段より下に置く
    const row = Math.max(minRowForLane[col], minRowForLane[col + 1]);
    packedCompletionRungs.push({ row, col });
    // この段では col と col+1 を使用したので、次の操作は row + 1 以降に配置される
    minRowForLane[col] = row + 1;
    minRowForLane[col + 1] = row + 1;
  }

  const allRungs = [...prefix.rungs, ...packedCompletionRungs].sort(
    (a, b) => a.row - b.row || a.col - b.col
  );

  const maxRowUsed = allRungs.reduce((max, r) => Math.max(max, r.row), -1);
  const totalRows = Math.max(prefixRows + 1, maxRowUsed + 1);

  return { totalRows, rungs: allRungs };
}
