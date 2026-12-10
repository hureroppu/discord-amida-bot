import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runAmidakujiDraw } from '../src/amida/engine.js';
import { EVENT_STATUS } from '../src/constants.js';
import { initDatabase } from '../src/db/database.js';
import { EventRepository } from '../src/db/eventRepository.js';

function createMemoryRepo() {
  const db = initDatabase(':memory:');
  const repo = new EventRepository(db);
  return { db, repo };
}

test('イベント作成・参加・重複防止・上限・取り消し・再参加の一連フロー', () => {
  const { db, repo } = createMemoryRepo();
  try {
    const draft = repo.createEvent({
      guildId: 'guild_1',
      channelId: 'ch_1',
      hostId: 'host_1',
      hostName: '主催者ふれろっぷ',
      eventName: 'クリスマスプレゼント交換',
      maxParticipants: 3,
    });
    assert.equal(draft.status, EVENT_STATUS.CREATING);

    const active = repo.activateEvent(draft.id, 'msg_100');
    assert.equal(active.status, EVENT_STATUS.RECRUITING);
    assert.equal(active.messageId, 'msg_100');

    // 参加登録
    const j1 = repo.joinEvent(active.id, { userId: 'u1', displayName: 'Aさん' });
    assert.equal(j1.ok, true);
    assert.equal(j1.participants.length, 1);

    // 重複参加は拒否
    const dup = repo.joinEvent(active.id, { userId: 'u1', displayName: 'Aさん' });
    assert.equal(dup.ok, false);
    assert.equal(dup.reason, 'ALREADY_JOINED');

    // 2人目・3人目参加
    assert.equal(repo.joinEvent(active.id, { userId: 'u2', displayName: 'Bさん' }).ok, true);
    assert.equal(repo.joinEvent(active.id, { userId: 'u3', displayName: 'Cさん' }).ok, true);

    // 上限超過（4人目）は拒否
    const full = repo.joinEvent(active.id, { userId: 'u4', displayName: 'Dさん' });
    assert.equal(full.ok, false);
    assert.equal(full.reason, 'FULL');

    // 参加取り消し & 再参加
    const left = repo.leaveEvent(active.id, 'u2');
    assert.equal(left.ok, true);
    assert.equal(left.participants.length, 2);

    const rejoin = repo.joinEvent(active.id, { userId: 'u2', displayName: 'Bさん（改名）' });
    assert.equal(rejoin.ok, true);
    assert.equal(rejoin.participants.length, 3);
    assert.equal(rejoin.participants.find((p) => p.userId === 'u2').displayName, 'Bさん（改名）');
  } finally {
    db.close();
  }
});

test('主催者権限・2人未満締め切り禁止・二重抽選防止・抽選後変更禁止', () => {
  const { db, repo } = createMemoryRepo();
  try {
    const ev = repo.activateEvent(
      repo.createEvent({
        guildId: 'g1',
        channelId: 'c1',
        hostId: 'host_1',
        hostName: '主催者',
        eventName: '忘年会プレゼント交換',
      }).id,
      'm1'
    );

    repo.joinEvent(ev.id, { userId: 'u1', displayName: 'Aさん' });

    // 主催者以外は締め切り不可
    const nonHostClose = repo.closeRecruitment(ev.id, 'u1');
    assert.equal(nonHostClose.ok, false);
    assert.equal(nonHostClose.reason, 'FORBIDDEN');

    // 2人未満では締め切り不可
    const tooFew = repo.closeRecruitment(ev.id, 'host_1');
    assert.equal(tooFew.ok, false);
    assert.equal(tooFew.reason, 'TOO_FEW_PARTICIPANTS');

    // 参加者を4人に増やす
    repo.joinEvent(ev.id, { userId: 'u2', displayName: 'Bさん' });
    repo.joinEvent(ev.id, { userId: 'u3', displayName: 'Cさん' });
    repo.joinEvent(ev.id, { userId: 'u4', displayName: 'Dさん' });

    // 締め切り前は抽選不可
    assert.equal(repo.beginDraw(ev.id, 'host_1').ok, false);

    // 締め切り成功
    const closed = repo.closeRecruitment(ev.id, 'host_1');
    assert.equal(closed.ok, true);
    assert.equal(closed.event.status, EVENT_STATUS.CLOSED);

    // 締め切り後は参加・取り消し不可
    assert.equal(repo.joinEvent(ev.id, { userId: 'u5', displayName: 'Eさん' }).ok, false);
    assert.equal(repo.leaveEvent(ev.id, 'u1').ok, false);

    // 抽選開始（closed -> drawing）
    const started = repo.beginDraw(ev.id, 'host_1');
    assert.equal(started.ok, true);
    assert.equal(started.event.status, EVENT_STATUS.DRAWING);

    // 二重抽選は drawing 中にブロックされる
    const secondStart = repo.beginDraw(ev.id, 'host_1');
    assert.equal(secondStart.ok, false);
    assert.equal(secondStart.reason, 'ALREADY_DRAWING');

    // 抽選結果を原子的に保存・確定
    const drawData = runAmidakujiDraw(started.participants);
    const committed = repo.commitDrawResult(ev.id, drawData);
    assert.equal(committed.event.status, EVENT_STATUS.COMPLETED);
    assert.equal(committed.draw.isSingleCycle, true);
    assert.equal(committed.results.length, 4);

    // 抽選完了後は再抽選・リセット・キャンセル・参加変更すべて禁止
    assert.equal(repo.beginDraw(ev.id, 'host_1').reason, 'ALREADY_COMPLETED');
    assert.equal(repo.resetEvent(ev.id, 'host_1').reason, 'LOCKED_AFTER_DRAW');
    assert.equal(repo.cancelEvent(ev.id, 'host_1').reason, 'LOCKED_AFTER_DRAW');
    assert.equal(repo.joinEvent(ev.id, { userId: 'u9', displayName: 'X' }).ok, false);
  } finally {
    db.close();
  }
});

test('SQLiteファイル永続化とBot再起動復元（クラッシュ時のdrawing復旧含む）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'amida-bot-test-'));
  const dbPath = path.join(tmpDir, 'test-amida.db');

  let evRecruitingId;
  let evDrawingId;

  // プロセス1: イベント作成〜一部drawing中に異常終了した状態を再現
  const db1 = initDatabase(dbPath);
  try {
    const repo1 = new EventRepository(db1);
    const ev1 = repo1.activateEvent(
      repo1.createEvent({
        guildId: 'g1',
        channelId: 'c1',
        hostId: 'host_1',
        hostName: '主催者',
        eventName: '募集中イベント',
      }).id,
      'msg_recruiting'
    );
    evRecruitingId = ev1.id;
    repo1.joinEvent(ev1.id, { userId: 'u1', displayName: '太郎' });
    repo1.joinEvent(ev1.id, { userId: 'u2', displayName: '花子' });

    const ev2 = repo1.activateEvent(
      repo1.createEvent({
        guildId: 'g1',
        channelId: 'c1',
        hostId: 'host_1',
        hostName: '主催者',
        eventName: '抽選中断イベント',
      }).id,
      'msg_drawing'
    );
    evDrawingId = ev2.id;
    repo1.joinEvent(ev2.id, { userId: 'u1', displayName: '太郎' });
    repo1.joinEvent(ev2.id, { userId: 'u2', displayName: '花子' });
    repo1.closeRecruitment(ev2.id, 'host_1');
    repo1.beginDraw(ev2.id, 'host_1'); // commit せず終了＝クラッシュ相当
  } finally {
    db1.close();
  }

  // プロセス2: Bot再起動してSQLiteを再オープンし復元
  const db2 = initDatabase(dbPath);
  try {
    const repo2 = new EventRepository(db2);
    const recovery = repo2.recoverActiveEvents();

    // drawing のまま残っていたイベントが安全に closed へ復旧していること
    assert.equal(recovery.recovered.length, 1);
    assert.equal(recovery.recovered[0].eventId, evDrawingId);
    assert.equal(recovery.recovered[0].restoredStatus, EVENT_STATUS.CLOSED);

    // 進行中イベント2件（recruiting と復旧された closed）が復元されること
    assert.equal(recovery.activeEvents.length, 2);
    const restoredRecruiting = recovery.activeEvents.find(
      (item) => item.event.id === evRecruitingId
    );
    assert.ok(restoredRecruiting);
    assert.equal(restoredRecruiting.participants.length, 2);
    assert.equal(restoredRecruiting.participants[0].displayName, '太郎');
  } finally {
    db2.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('抽選前のリセット・キャンセル操作が正しく動作する', () => {
  const { db, repo } = createMemoryRepo();
  try {
    const ev = repo.activateEvent(
      repo.createEvent({
        guildId: 'g1',
        channelId: 'c1',
        hostId: 'host_1',
        hostName: '主催者',
        eventName: 'テストイベント',
      }).id,
      'm1'
    );
    repo.joinEvent(ev.id, { userId: 'u1', displayName: 'A' });
    repo.joinEvent(ev.id, { userId: 'u2', displayName: 'B' });
    repo.closeRecruitment(ev.id, 'host_1');

    // リセットで募集中に戻り参加者が0人になる
    const resetRes = repo.resetEvent(ev.id, 'host_1');
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.event.status, EVENT_STATUS.RECRUITING);
    assert.equal(resetRes.participants.length, 0);

    // キャンセルで cancelled になる
    const cancelRes = repo.cancelEvent(ev.id, 'host_1');
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.event.status, EVENT_STATUS.CANCELLED);
    assert.equal(repo.joinEvent(ev.id, { userId: 'u1', displayName: 'A' }).ok, false);
  } finally {
    db.close();
  }
});

test('アレルギー・要望メモ: 参加時登録と追記のみ許可（既存メモの保持・空追記拒否・締切後不可・抽選結果への引継ぎ）', () => {
  const { db, repo } = createMemoryRepo();
  try {
    const ev = repo.activateEvent(
      repo.createEvent({
        guildId: 'g1',
        channelId: 'c1',
        hostId: 'host_1',
        hostName: '主催者',
        eventName: 'アレルギー対応テスト',
      }).id,
      'm1'
    );

    // 初期メモ付き参加 & 空メモ参加
    const j1 = repo.joinEvent(ev.id, {
      userId: 'u1',
      displayName: 'Aさん',
      note: 'そばアレルギー',
    });
    assert.equal(j1.ok, true);
    assert.equal(j1.note, 'そばアレルギー');

    const j2 = repo.joinEvent(ev.id, {
      userId: 'u2',
      displayName: 'Bさん',
      note: '',
    });
    assert.equal(j2.ok, true);
    assert.equal(j2.note, '');

    // 空文字の追加は拒否（削除や上書きは不可）
    const emptyAppend = repo.appendParticipantNote(ev.id, 'u1', {
      displayName: 'Aさん',
      addition: '   ',
    });
    assert.equal(emptyAppend.ok, false);
    assert.equal(emptyAppend.reason, 'EMPTY_ADDITION');
    assert.equal(repo.getParticipant(ev.id, 'u1').note, 'そばアレルギー');

    // 追記すると既存メモを残したまま後ろに追加される
    const appended1 = repo.appendParticipantNote(ev.id, 'u1', {
      displayName: 'Aさん',
      addition: 'ナッツ類もNG',
    });
    assert.equal(appended1.ok, true);
    assert.equal(appended1.note, 'そばアレルギー / ナッツ類もNG');

    // 空メモのユーザーも追記できる
    const appended2 = repo.appendParticipantNote(ev.id, 'u2', {
      displayName: 'Bさん',
      addition: '甘いものが好きです',
    });
    assert.equal(appended2.ok, true);
    assert.equal(appended2.note, '甘いものが好きです');

    // 未参加ユーザーは追記不可
    const nonMemberAppend = repo.appendParticipantNote(ev.id, 'u99', {
      displayName: '未参加者',
      addition: 'メモ',
    });
    assert.equal(nonMemberAppend.ok, false);
    assert.equal(nonMemberAppend.reason, 'NOT_JOINED');

    // 締め切り後は追記不可
    assert.equal(repo.closeRecruitment(ev.id, 'host_1').ok, true);
    const closedAppend = repo.appendParticipantNote(ev.id, 'u1', {
      displayName: 'Aさん',
      addition: '追加したい',
    });
    assert.equal(closedAppend.ok, false);
    assert.equal(closedAppend.reason, 'NOT_RECRUITING');

    // 抽選結果に受取側メモ（receiverNote）が保存されること
    const started = repo.beginDraw(ev.id, 'host_1');
    const drawData = runAmidakujiDraw(started.participants);
    const committed = repo.commitDrawResult(ev.id, drawData);
    const toA = committed.results.find((r) => r.receiverId === 'u1');
    const toB = committed.results.find((r) => r.receiverId === 'u2');
    assert.equal(toA.receiverNote, 'そばアレルギー / ナッツ類もNG');
    assert.equal(toB.receiverNote, '甘いものが好きです');
  } finally {
    db.close();
  }
});
