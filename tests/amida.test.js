import assert from 'node:assert/strict';
import test from 'node:test';
import { runAmidakujiDraw } from '../src/amida/engine.js';
import {
  generateConstructiveSingleCycleRungs,
  generateUniformSingleCyclePermutation,
} from '../src/amida/generator.js';
import {
  buildAssignmentsFromTrace,
  traceAmidakuji,
  validateRungs,
} from '../src/amida/tracer.js';
import { validateCycleAssignments } from '../src/amida/validator.js';

function makeParticipants(count) {
  return Array.from({ length: count }, (_, i) => ({
    userId: `user_${i + 1}`,
    displayName: `参加者${i + 1}`,
  }));
}

test('validateRungs: 正常な非交差横線を受け入れ、重複・隣接交差・範囲外を拒否する', () => {
  assert.equal(
    validateRungs(4, 5, [
      { row: 0, col: 0 },
      { row: 0, col: 2 },
      { row: 1, col: 1 },
    ]).valid,
    true
  );

  // 同一段に隣接する横線 (col=0 と col=1) は交差/接触のためNG
  assert.equal(
    validateRungs(4, 5, [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
    ]).valid,
    false
  );

  // 同一段に重複する横線はNG
  assert.equal(
    validateRungs(4, 5, [
      { row: 2, col: 1 },
      { row: 2, col: 1 },
    ]).valid,
    false
  );

  // 範囲外の col / row はNG
  assert.equal(validateRungs(3, 4, [{ row: 0, col: 2 }]).valid, false);
  assert.equal(validateRungs(3, 4, [{ row: 4, col: 0 }]).valid, false);
});

test('traceAmidakuji: 既知のあみだくじを手計算どおり厳密にたどる', () => {
  // 3本縦線 (0, 1, 2):
  // row 0: col 0 (0 <-> 1)
  // row 1: col 1 (1 <-> 2)
  // 0 -> row0で1へ -> row1で2へ => 0 -> 2
  // 1 -> row0で0へ -> row1変化なし => 1 -> 0
  // 2 -> row0変化なし -> row1で1へ => 2 -> 1
  // 置換: 0->2->1->0（単一3-cycle!）
  const rungs = [
    { row: 0, col: 0 },
    { row: 1, col: 1 },
  ];
  const trace = traceAmidakuji(3, 2, rungs);
  assert.deepEqual(trace.permutation, [2, 0, 1]);
  assert.equal(trace.rungTravelers[0].leftToRightStartLane, 0);
  assert.equal(trace.rungTravelers[0].rightToLeftStartLane, 1);
  assert.equal(trace.rungTravelers[1].leftToRightStartLane, 0);
  assert.equal(trace.rungTravelers[1].rightToLeftStartLane, 2);
});

test('validateCycleAssignments: 自己割り当て・重複・複数サイクル・横線不一致を正確に検出する', () => {
  const participants = makeParticipants(4);

  // 正常な単一循環 A->B->C->D->A
  const validAssignments = [
    { giverId: 'user_1', giverName: '参加者1', receiverId: 'user_2', receiverName: '参加者2', startLane: 0, endLane: 1 },
    { giverId: 'user_2', giverName: '参加者2', receiverId: 'user_3', receiverName: '参加者3', startLane: 1, endLane: 2 },
    { giverId: 'user_3', giverName: '参加者3', receiverId: 'user_4', receiverName: '参加者4', startLane: 2, endLane: 3 },
    { giverId: 'user_4', giverName: '参加者4', receiverId: 'user_1', receiverName: '参加者1', startLane: 3, endLane: 0 },
  ];
  const ok = validateCycleAssignments({ participants, assignments: validAssignments });
  assert.equal(ok.valid, true);
  assert.equal(ok.isSingleCycle, true);
  assert.equal(ok.cycleLength, 4);

  // 2つの小さな輪 (A<->B, C<->D) は必ず拒否されること
  const splitCycles = [
    { giverId: 'user_1', giverName: '参加者1', receiverId: 'user_2', receiverName: '参加者2', startLane: 0, endLane: 1 },
    { giverId: 'user_2', giverName: '参加者2', receiverId: 'user_1', receiverName: '参加者1', startLane: 1, endLane: 0 },
    { giverId: 'user_3', giverName: '参加者3', receiverId: 'user_4', receiverName: '参加者4', startLane: 2, endLane: 3 },
    { giverId: 'user_4', giverName: '参加者4', receiverId: 'user_3', receiverName: '参加者3', startLane: 3, endLane: 2 },
  ];
  const splitCheck = validateCycleAssignments({ participants, assignments: splitCycles });
  assert.equal(splitCheck.valid, false);
  assert.equal(splitCheck.isSingleCycle, false);

  // 自分自身への割り当ては拒否
  const selfAssign = [
    { giverId: 'user_1', giverName: '参加者1', receiverId: 'user_1', receiverName: '参加者1', startLane: 0, endLane: 0 },
    { giverId: 'user_2', giverName: '参加者2', receiverId: 'user_3', receiverName: '参加者3', startLane: 1, endLane: 2 },
    { giverId: 'user_3', giverName: '参加者3', receiverId: 'user_4', receiverName: '参加者4', startLane: 2, endLane: 3 },
    { giverId: 'user_4', giverName: '参加者4', receiverId: 'user_2', receiverName: '参加者2', startLane: 3, endLane: 1 },
  ];
  assert.equal(
    validateCycleAssignments({ participants, assignments: selfAssign }).valid,
    false
  );

  // 実際のあみだくじ横線と結果が一致しない場合（結果の上書き）を検出
  const rungs = [
    { row: 0, col: 0 },
    { row: 0, col: 2 },
  ];
  const laneOrder = participants.map((p, idx) => ({ ...p, laneIndex: idx }));
  const mismatchCheck = validateCycleAssignments({
    participants,
    assignments: validAssignments,
    laneOrder,
    totalRows: 2,
    rungs,
  });
  assert.equal(mismatchCheck.valid, false);
});

test('runAmidakujiDraw: 2人〜25人の全ケースで100%単一循環・実経路一致を満たす（ストレステスト）', () => {
  const sizes = [2, 3, 4, 5, 6, 8, 10, 15, 25];
  for (const n of sizes) {
    const iterations = n <= 10 ? 30 : 10;
    const participants = makeParticipants(n);
    for (let i = 0; i < iterations; i += 1) {
      const result = runAmidakujiDraw(participants, { maxAttempts: 500 });
      assert.equal(result.validation.valid, true);
      assert.equal(result.validation.isSingleCycle, true);
      assert.equal(result.validation.cycleLength, n);
      assert.equal(result.assignments.length, n);

      // 独立再検証（横線と結果の100%一致・重複無し・自己割り当て無し・単一循環）
      const recheck = validateCycleAssignments({
        participants: result.laneOrder,
        assignments: result.assignments,
        laneOrder: result.laneOrder,
        totalRows: result.totalRows,
        rungs: result.rungs,
      });
      assert.equal(recheck.valid, true, `n=${n} の再検証に失敗: ${recheck.errors.join(', ')}`);
    }
  }
});

test('構成的フォールバック生成（forceFallback=true）: 2人〜30人で必ず非交差横線と単一循環を両立する', () => {
  for (const n of [2, 3, 4, 5, 7, 12, 20, 30]) {
    const participants = makeParticipants(n);
    const result = runAmidakujiDraw(participants, { forceFallback: true });
    assert.equal(result.validation.usedFallback, true);
    assert.equal(result.validation.valid, true);
    assert.equal(result.validation.isSingleCycle, true);
    assert.equal(result.validation.cycleLength, n);

    const rungCheck = validateRungs(n, result.totalRows, result.rungs);
    assert.equal(rungCheck.valid, true, rungCheck.errors.join(', '));

    // 横線から再トレースした結果と完全一致すること
    const trace = traceAmidakuji(n, result.totalRows, result.rungs);
    const retraced = buildAssignmentsFromTrace(result.laneOrder, trace);
    assert.deepEqual(result.assignments, retraced);
  }
});

test('Sattolo単一循環生成: 100回実行して常に長さnの単一循環になる', () => {
  for (let trial = 0; trial < 100; trial += 1) {
    const n = 7;
    const perm = generateUniformSingleCyclePermutation(n);
    const visited = new Set();
    let cur = 0;
    for (let step = 0; step < n; step += 1) {
      assert.notEqual(perm[cur], cur);
      visited.add(cur);
      cur = perm[cur];
    }
    assert.equal(cur, 0);
    assert.equal(visited.size, n);
  }
});

test('generateConstructiveSingleCycleRungs: 2人未満はエラーを投げる', () => {
  assert.throws(() => generateConstructiveSingleCycleRungs(1));
  assert.throws(() => runAmidakujiDraw(makeParticipants(1)));
});
