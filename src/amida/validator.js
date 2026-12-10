import { traceAmidakuji, validateRungs } from './tracer.js';

/**
 * 交換結果がすべてのルールと「単一の循環輪」を満たしているか独立に検証する。
 *
 * 検証項目:
 * 1. 参加人数が2人以上であること
 * 2. 参加者IDに重複がないこと
 * 3. 全員に贈る相手が1人ずつ割り当てられていること
 * 4. 全員に受け取る相手が1人ずつ割り当てられていること（重複・未割り当て禁止）
 * 5. 自分自身への割り当てがないこと
 * 6. 全員が1つの輪（単一の n-cycle）につながっていること（複数の小さな輪を禁止）
 * 7. 横線データが与えられた場合、実際にたどった結果と assignments が完全に一致すること
 */
export function validateCycleAssignments({
  participants,
  assignments,
  laneOrder = null,
  totalRows = null,
  rungs = null,
}) {
  const errors = [];

  if (!Array.isArray(participants) || participants.length < 2) {
    errors.push('参加者は2人以上である必要があります。');
    return {
      valid: false,
      isSingleCycle: false,
      cycleLength: 0,
      cycleOrder: [],
      errors,
    };
  }

  const n = participants.length;
  const participantIds = new Set(participants.map((p) => p.userId));
  if (participantIds.size !== n) {
    errors.push('参加者リストに重複したユーザーIDが含まれています。');
  }

  if (!Array.isArray(assignments) || assignments.length !== n) {
    errors.push(
      `抽選結果の件数(${Array.isArray(assignments) ? assignments.length : 0})が参加人数(${n})と一致しません。`
    );
    return {
      valid: false,
      isSingleCycle: false,
      cycleLength: 0,
      cycleOrder: [],
      errors,
    };
  }

  const giverToReceiver = new Map();
  const receiverCounts = new Map();

  for (const item of assignments) {
    if (!participantIds.has(item.giverId)) {
      errors.push(`未知の贈る側ユーザーID: ${item.giverId}`);
    }
    if (!participantIds.has(item.receiverId)) {
      errors.push(`未知の受け取り側ユーザーID: ${item.receiverId}`);
    }
    if (item.giverId === item.receiverId) {
      errors.push(`自分自身への割り当てが発生しています: ${item.giverId}`);
    }
    if (giverToReceiver.has(item.giverId)) {
      errors.push(`贈る側が重複しています: ${item.giverId}`);
    } else {
      giverToReceiver.set(item.giverId, item.receiverId);
    }
    receiverCounts.set(item.receiverId, (receiverCounts.get(item.receiverId) || 0) + 1);
  }

  for (const id of participantIds) {
    if (!giverToReceiver.has(id)) {
      errors.push(`贈る相手が未割り当ての参加者がいます: ${id}`);
    }
    const count = receiverCounts.get(id) || 0;
    if (count === 0) {
      errors.push(`誰からも受け取らない参加者がいます: ${id}`);
    } else if (count > 1) {
      errors.push(`複数人から割り当てられている参加者がいます: ${id} (${count}件)`);
    }
  }

  // 単一循環（n-cycle）検証
  let isSingleCycle = false;
  const cycleOrder = [];
  if (errors.length === 0) {
    const startId = participants[0].userId;
    const visited = new Set();
    let current = startId;

    for (let step = 0; step < n; step += 1) {
      if (visited.has(current)) {
        errors.push(
          `複数の小さな輪に分かれています（${step}人で閉じてしまいました / 全${n}人）。`
        );
        break;
      }
      visited.add(current);
      cycleOrder.push(current);
      current = giverToReceiver.get(current);
    }

    if (errors.length === 0) {
      if (current === startId && visited.size === n) {
        isSingleCycle = true;
      } else {
        errors.push('全員が1つの循環につながっていません。');
      }
    }
  }

  // あみだくじの横線と結果の一致検証
  if (laneOrder !== null && totalRows !== null && rungs !== null) {
    const rungCheck = validateRungs(laneOrder.length, totalRows, rungs);
    if (!rungCheck.valid) {
      errors.push(...rungCheck.errors);
    } else {
      const retrace = traceAmidakuji(laneOrder.length, totalRows, rungs);
      const expectedMap = new Map();
      for (const p of retrace.paths) {
        const giver = laneOrder[p.startLane];
        const receiver = laneOrder[p.endLane];
        expectedMap.set(giver.userId, {
          receiverId: receiver.userId,
          startLane: p.startLane,
          endLane: p.endLane,
        });
      }

      for (const item of assignments) {
        const expected = expectedMap.get(item.giverId);
        if (
          !expected ||
          expected.receiverId !== item.receiverId ||
          expected.startLane !== item.startLane ||
          expected.endLane !== item.endLane
        ) {
          errors.push(
            `あみだくじの経路と結果が不一致です: giver=${item.giverId}`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0 && isSingleCycle,
    isSingleCycle,
    cycleLength: isSingleCycle ? n : cycleOrder.length,
    cycleOrder,
    errors,
  };
}
