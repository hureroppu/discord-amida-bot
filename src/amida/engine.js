import { LIMITS } from '../constants.js';
import {
  computeDefaultRows,
  generateConstructiveSingleCycleRungs,
  generateRandomRungs,
  secureShuffle,
} from './generator.js';
import { buildAssignmentsFromTrace, traceAmidakuji } from './tracer.js';
import { validateCycleAssignments } from './validator.js';

/**
 * あみだくじ抽選を実行するメインエンジン。
 *
 * 手順:
 * 1. 参加者をランダムな順番に並べて縦線を割り当てる
 * 2. ランダムな非重複・非交差の横線を生成する
 * 3. 各参加者のスタート地点から横線を厳密にたどり交換相手を算出する
 * 4. 自分自身への割り当て無し・重複無し・単一循環輪・横線一致を検証する
 * 5. 条件を満たさない場合は最大試行回数（maxAttempts）まで再生成する
 * 6. 上限到達時は安全な構成的あみだくじ生成にフォールバックし、同様に実経路をたどって検証する
 */
export function runAmidakujiDraw(
  participants,
  { maxAttempts = LIMITS.DEFAULT_MAX_ATTEMPTS, forceFallback = false } = {}
) {
  if (!Array.isArray(participants) || participants.length < LIMITS.MIN_PARTICIPANTS) {
    throw new Error(`抽選には最低${LIMITS.MIN_PARTICIPANTS}人の参加者が必要です。`);
  }

  // 1. 参加者をランダムな順番に並べる
  const shuffled = secureShuffle(participants);
  const laneOrder = shuffled.map((p, index) => ({
    laneIndex: index,
    userId: p.userId,
    displayName: p.displayName,
    note: p.note || '',
  }));

  const laneCount = laneOrder.length;
  const defaultRows = computeDefaultRows(laneCount);

  // 2〜5. ランダム生成＋実経路トレース＋単一循環検証ループ
  let attempts = 0;
  if (!forceFallback) {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      const { totalRows, rungs } = generateRandomRungs(laneCount, defaultRows);
      const trace = traceAmidakuji(laneCount, totalRows, rungs);
      const assignments = buildAssignmentsFromTrace(laneOrder, trace);
      const validation = validateCycleAssignments({
        participants: laneOrder,
        assignments,
        laneOrder,
        totalRows,
        rungs,
      });

      if (validation.valid) {
        return {
          laneOrder,
          totalRows,
          rungs,
          trace,
          assignments,
          validation: {
            ...validation,
            attempts,
            usedFallback: false,
            checkedAt: new Date().toISOString(),
          },
        };
      }
    }
  }

  // 6. 最大試行回数に到達した場合の安全な代替あみだくじ生成（必ず実際の横線からたどる）
  const fallbackData = generateConstructiveSingleCycleRungs(laneCount);
  const trace = traceAmidakuji(laneCount, fallbackData.totalRows, fallbackData.rungs);
  const assignments = buildAssignmentsFromTrace(laneOrder, trace);
  const validation = validateCycleAssignments({
    participants: laneOrder,
    assignments,
    laneOrder,
    totalRows: fallbackData.totalRows,
    rungs: fallbackData.rungs,
  });

  if (!validation.valid) {
    throw new Error(
      `安全な代替あみだくじ生成の検証に失敗しました: ${validation.errors.join(' / ')}`
    );
  }

  return {
    laneOrder,
    totalRows: fallbackData.totalRows,
    rungs: fallbackData.rungs,
    trace,
    assignments,
    validation: {
      ...validation,
      attempts: attempts + 1,
      usedFallback: true,
      checkedAt: new Date().toISOString(),
    },
  };
}
