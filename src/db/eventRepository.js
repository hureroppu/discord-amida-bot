import { randomUUID } from 'node:crypto';
import {
  EVENT_STATUS,
  LIMITS,
  PARTICIPANT_STATUS,
  PRIVACY_MODE,
} from '../constants.js';
import { runInTransaction } from './database.js';

function nowIso() {
  return new Date().toISOString();
}

export function normalizeParticipantNote(
  rawNote,
  maxLength = LIMITS.PARTICIPANT_NOTE_ADDITION_MAX_LENGTH
) {
  if (rawNote === null || rawNote === undefined) return '';
  return String(rawNote)
    .replace(/\r?\n+/g, ' / ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function mapEventRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    guildId: row.guild_id,
    channelId: row.channel_id,
    messageId: row.message_id,
    hostId: row.host_id,
    hostName: row.host_name,
    eventName: row.event_name,
    maxParticipants: row.max_participants,
    privacyMode: row.privacy_mode,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapParticipantRow(row) {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    displayName: row.display_name,
    note: row.note || '',
    status: row.status,
    joinedAt: row.joined_at,
    updatedAt: row.updated_at,
  };
}

function mapDrawRow(row) {
  if (!row) return null;
  return {
    eventId: row.event_id,
    laneOrder: JSON.parse(row.lane_order_json),
    totalRows: row.total_rows,
    rungs: JSON.parse(row.rungs_json),
    results: JSON.parse(row.results_json),
    validation: JSON.parse(row.validation_json),
    isSingleCycle: Boolean(row.is_single_cycle),
    createdAt: row.created_at,
  };
}

export class EventRepository {
  constructor(db) {
    this.db = db;
  }

  /**
   * 新規イベントを「作成中 (creating)」状態で作成する
   */
  createEvent({
    guildId,
    channelId,
    hostId,
    hostName,
    eventName,
    maxParticipants = null,
    privacyMode = PRIVACY_MODE.PUBLIC,
  }) {
    const id = randomUUID().replace(/-/g, '').slice(0, 12);
    const ts = nowIso();

    this.db
      .prepare(
        `INSERT INTO events (
          id, guild_id, channel_id, message_id, host_id, host_name,
          event_name, max_participants, privacy_mode, status, created_at, updated_at
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        guildId,
        channelId,
        hostId,
        hostName,
        eventName,
        maxParticipants,
        privacyMode,
        EVENT_STATUS.CREATING,
        ts,
        ts
      );

    return this.getEventById(id);
  }

  /**
   * 投稿メッセージIDを紐づけて「参加者募集中 (recruiting)」状態に遷移する
   */
  activateEvent(eventId, messageId) {
    const ts = nowIso();
    this.db
      .prepare(
        `UPDATE events
         SET message_id = ?, status = ?, updated_at = ?
         WHERE id = ? AND status = ?`
      )
      .run(messageId, EVENT_STATUS.RECRUITING, ts, eventId, EVENT_STATUS.CREATING);

    return this.getEventById(eventId);
  }

  /**
   * メッセージIDのみ更新する（イベントリセット等で再同期する場合）
   */
  updateMessageId(eventId, messageId) {
    const ts = nowIso();
    this.db
      .prepare(`UPDATE events SET message_id = ?, updated_at = ? WHERE id = ?`)
      .run(messageId, ts, eventId);
    return this.getEventById(eventId);
  }

  getEventById(eventId) {
    const row = this.db
      .prepare(`SELECT * FROM events WHERE id = ?`)
      .get(eventId);
    return mapEventRow(row);
  }

  getParticipant(eventId, userId) {
    const row = this.db
      .prepare(`SELECT * FROM participants WHERE event_id = ? AND user_id = ?`)
      .get(eventId, userId);
    return row ? mapParticipantRow(row) : null;
  }

  getActiveParticipants(eventId) {
    const rows = this.db
      .prepare(
        `SELECT * FROM participants
         WHERE event_id = ? AND status = ?
         ORDER BY joined_at ASC, id ASC`
      )
      .all(eventId, PARTICIPANT_STATUS.JOINED);
    return rows.map(mapParticipantRow);
  }

  getAllParticipants(eventId) {
    const rows = this.db
      .prepare(
        `SELECT * FROM participants
         WHERE event_id = ?
         ORDER BY joined_at ASC, id ASC`
      )
      .all(eventId);
    return rows.map(mapParticipantRow);
  }

  getDrawByEventId(eventId) {
    const row = this.db
      .prepare(`SELECT * FROM amida_draws WHERE event_id = ?`)
      .get(eventId);
    return mapDrawRow(row);
  }

  getDrawResults(eventId) {
    return this.db
      .prepare(
        `SELECT * FROM draw_results
         WHERE event_id = ?
         ORDER BY start_lane ASC`
      )
      .all(eventId)
      .map((row) => ({
        giverId: row.giver_user_id,
        giverName: row.giver_display_name,
        receiverId: row.receiver_user_id,
        receiverName: row.receiver_display_name,
        receiverNote: row.receiver_note || '',
        startLane: row.start_lane,
        endLane: row.end_lane,
        createdAt: row.created_at,
      }));
  }

  /**
   * 参加登録（重複参加・上限超過・募集中以外の状態を厳密にチェック）
   */
  joinEvent(eventId, { userId, displayName, note = '' }) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        return {
          ok: false,
          reason: 'NOT_RECRUITING',
          message: '現在は参加受付中ではないため参加できません。',
          event,
        };
      }

      const existing = this.db
        .prepare(`SELECT * FROM participants WHERE event_id = ? AND user_id = ?`)
        .get(eventId, userId);

      if (existing && existing.status === PARTICIPANT_STATUS.JOINED) {
        return {
          ok: false,
          reason: 'ALREADY_JOINED',
          message:
            'すでに参加登録済みです（重複参加はできません）。アレルギー等のメモを追記する場合は「➕ メモ追加」を押してください。',
          event,
        };
      }

      const countRow = this.db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM participants WHERE event_id = ? AND status = ?`
        )
        .get(eventId, PARTICIPANT_STATUS.JOINED);
      const currentCount = Number(countRow.cnt);

      const hardCap = event.maxParticipants ?? LIMITS.MAX_PARTICIPANTS_HARD_LIMIT;
      if (currentCount >= hardCap) {
        return {
          ok: false,
          reason: 'FULL',
          message: `参加人数が上限（${hardCap}人）に達しているため参加できません。`,
          event,
        };
      }

      const cleanNote = normalizeParticipantNote(note);
      const ts = nowIso();
      if (existing) {
        // 以前に参加取り消ししていたユーザーが再参加する場合
        this.db
          .prepare(
            `UPDATE participants
             SET display_name = ?, note = ?, status = ?, joined_at = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(displayName, cleanNote, PARTICIPANT_STATUS.JOINED, ts, ts, existing.id);
      } else {
        this.db
          .prepare(
            `INSERT INTO participants (event_id, user_id, display_name, note, status, joined_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(eventId, userId, displayName, cleanNote, PARTICIPANT_STATUS.JOINED, ts, ts);
      }

      this.db
        .prepare(`UPDATE events SET updated_at = ? WHERE id = ?`)
        .run(ts, eventId);

      const updatedEvent = this.getEventById(eventId);
      const participants = this.getActiveParticipants(eventId);
      return { ok: true, event: updatedEvent, participants, note: cleanNote };
    });
  }

  /**
   * 参加済みユーザーのアレルギー・要望メモに追記する（編集・削除不可、追加のみ・募集中のみ許可）
   */
  appendParticipantNote(eventId, userId, { displayName, addition = '' }) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        return {
          ok: false,
          reason: 'NOT_RECRUITING',
          message: '参加締め切り後・抽選後はメモを追加できません。',
          event,
        };
      }

      const existing = this.db
        .prepare(`SELECT * FROM participants WHERE event_id = ? AND user_id = ?`)
        .get(eventId, userId);

      if (!existing || existing.status !== PARTICIPANT_STATUS.JOINED) {
        return {
          ok: false,
          reason: 'NOT_JOINED',
          message: 'メモを追加するには先に「🎁 参加する」から参加登録してください。',
          event,
        };
      }

      const cleanAddition = normalizeParticipantNote(
        addition,
        LIMITS.PARTICIPANT_NOTE_ADDITION_MAX_LENGTH
      );
      if (!cleanAddition) {
        return {
          ok: false,
          reason: 'EMPTY_ADDITION',
          message: '追加するメモを入力してください（既存のメモの編集・削除はできません）。',
          event,
        };
      }

      const currentNote = (existing.note || '').trim();
      const combinedNote = currentNote
        ? `${currentNote} / ${cleanAddition}`
        : cleanAddition;

      if (combinedNote.length > LIMITS.PARTICIPANT_NOTE_MAX_LENGTH) {
        return {
          ok: false,
          reason: 'NOTE_TOO_LONG',
          message: `メモの合計文字数が上限（${LIMITS.PARTICIPANT_NOTE_MAX_LENGTH}文字）を超えるため追加できません（残り ${Math.max(
            0,
            LIMITS.PARTICIPANT_NOTE_MAX_LENGTH - currentNote.length - (currentNote ? 3 : 0)
          )}文字）。`,
          event,
        };
      }

      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE participants
           SET display_name = ?, note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(displayName || existing.display_name, combinedNote, ts, existing.id);

      this.db
        .prepare(`UPDATE events SET updated_at = ? WHERE id = ?`)
        .run(ts, eventId);

      return {
        ok: true,
        event: this.getEventById(eventId),
        participants: this.getActiveParticipants(eventId),
        note: combinedNote,
        added: cleanAddition,
      };
    });
  }

  /**
   * 参加取り消し（募集中のみ許可）
   */
  leaveEvent(eventId, userId) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        return {
          ok: false,
          reason: 'NOT_RECRUITING',
          message: '参加締め切り後・抽選後は参加を取り消せません。',
          event,
        };
      }

      const existing = this.db
        .prepare(`SELECT * FROM participants WHERE event_id = ? AND user_id = ?`)
        .get(eventId, userId);

      if (!existing || existing.status !== PARTICIPANT_STATUS.JOINED) {
        return {
          ok: false,
          reason: 'NOT_JOINED',
          message: '現在このイベントには参加していません。',
          event,
        };
      }

      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE participants SET status = ?, updated_at = ? WHERE id = ?`
        )
        .run(PARTICIPANT_STATUS.CANCELLED, ts, existing.id);

      this.db
        .prepare(`UPDATE events SET updated_at = ? WHERE id = ?`)
        .run(ts, eventId);

      const updatedEvent = this.getEventById(eventId);
      const participants = this.getActiveParticipants(eventId);
      return { ok: true, event: updatedEvent, participants };
    });
  }

  /**
   * 参加締め切り（主催者のみ・募集中のみ・2人以上必須）
   */
  closeRecruitment(eventId, actorUserId) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.hostId !== actorUserId) {
        return {
          ok: false,
          reason: 'FORBIDDEN',
          message: 'この操作は主催者のみ実行できます。',
          event,
        };
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        return {
          ok: false,
          reason: 'INVALID_STATUS',
          message: '参加募集中のイベントのみ締め切ることができます。',
          event,
        };
      }

      const participants = this.getActiveParticipants(eventId);
      if (participants.length < LIMITS.MIN_PARTICIPANTS) {
        return {
          ok: false,
          reason: 'TOO_FEW_PARTICIPANTS',
          message: `参加者が${LIMITS.MIN_PARTICIPANTS}人未満のため締め切れません（現在 ${participants.length}人）。${LIMITS.MIN_PARTICIPANTS}人以上集まってから締め切ってください。`,
          event,
          participants,
        };
      }

      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE events SET status = ?, updated_at = ? WHERE id = ? AND status = ?`
        )
        .run(EVENT_STATUS.CLOSED, ts, eventId, EVENT_STATUS.RECRUITING);

      return {
        ok: true,
        event: this.getEventById(eventId),
        participants,
      };
    });
  }

  /**
   * 抽選開始の原子的ロック取得（closed -> drawing）
   * 二重抽選をDBレベルで確実に防止する。
   */
  beginDraw(eventId, actorUserId) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.hostId !== actorUserId) {
        return {
          ok: false,
          reason: 'FORBIDDEN',
          message: '抽選を開始できるのは主催者のみです。',
          event,
        };
      }
      if (event.status === EVENT_STATUS.COMPLETED) {
        return {
          ok: false,
          reason: 'ALREADY_COMPLETED',
          message: 'このイベントはすでに抽選が完了しています。',
          event,
        };
      }
      if (event.status === EVENT_STATUS.DRAWING) {
        return {
          ok: false,
          reason: 'ALREADY_DRAWING',
          message: '現在抽選処理を実行中です。しばらくお待ちください。',
          event,
        };
      }
      if (event.status !== EVENT_STATUS.CLOSED) {
        return {
          ok: false,
          reason: 'INVALID_STATUS',
          message: '先に参加を締め切ってから抽選を開始してください。',
          event,
        };
      }

      const existingDraw = this.getDrawByEventId(eventId);
      if (existingDraw) {
        return {
          ok: false,
          reason: 'ALREADY_COMPLETED',
          message: 'すでに抽選結果が保存されています（二重抽選不可）。',
          event,
        };
      }

      const participants = this.getActiveParticipants(eventId);
      if (participants.length < LIMITS.MIN_PARTICIPANTS) {
        return {
          ok: false,
          reason: 'TOO_FEW_PARTICIPANTS',
          message: `参加者が${LIMITS.MIN_PARTICIPANTS}人未満のため抽選できません（現在 ${participants.length}人）。`,
          event,
          participants,
        };
      }

      const ts = nowIso();
      const res = this.db
        .prepare(
          `UPDATE events SET status = ?, updated_at = ? WHERE id = ? AND status = ?`
        )
        .run(EVENT_STATUS.DRAWING, ts, eventId, EVENT_STATUS.CLOSED);

      if (res.changes !== 1) {
        return {
          ok: false,
          reason: 'CONFLICT',
          message: '抽選状態の更新が競合しました。もう一度状態を確認してください。',
          event: this.getEventById(eventId),
        };
      }

      return {
        ok: true,
        event: this.getEventById(eventId),
        participants,
      };
    });
  }

  /**
   * 抽選結果を単一トランザクションで保存し、イベント状態を completed に確定する。
   */
  commitDrawResult(eventId, drawData) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        throw new Error(`イベントが見つかりません: ${eventId}`);
      }
      if (event.status !== EVENT_STATUS.DRAWING) {
        throw new Error(
          `抽選結果の確定は drawing 状態でのみ可能です（現在: ${event.status}）。`
        );
      }

      const ts = nowIso();

      this.db
        .prepare(
          `INSERT INTO amida_draws (
            event_id, lane_order_json, total_rows, rungs_json,
            results_json, validation_json, is_single_cycle, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          eventId,
          JSON.stringify(drawData.laneOrder),
          drawData.totalRows,
          JSON.stringify(drawData.rungs),
          JSON.stringify(drawData.assignments),
          JSON.stringify(drawData.validation),
          drawData.validation.isSingleCycle ? 1 : 0,
          ts
        );

      const insertResult = this.db.prepare(
        `INSERT INTO draw_results (
          event_id, giver_user_id, giver_display_name,
          receiver_user_id, receiver_display_name, receiver_note,
          start_lane, end_lane, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const item of drawData.assignments) {
        insertResult.run(
          eventId,
          item.giverId,
          item.giverName,
          item.receiverId,
          item.receiverName,
          item.receiverNote || '',
          item.startLane,
          item.endLane,
          ts
        );
      }

      this.db
        .prepare(
          `UPDATE events SET status = ?, updated_at = ? WHERE id = ? AND status = ?`
        )
        .run(EVENT_STATUS.COMPLETED, ts, eventId, EVENT_STATUS.DRAWING);

      return {
        event: this.getEventById(eventId),
        draw: this.getDrawByEventId(eventId),
        results: this.getDrawResults(eventId),
      };
    });
  }

  /**
   * 抽選処理中に予期せぬエラーが起きた場合、drawing -> closed へ安全に差し戻す
   */
  rollbackDrawToClosed(eventId) {
    return runInTransaction(this.db, () => {
      const existingDraw = this.getDrawByEventId(eventId);
      if (existingDraw) {
        // 既に抽選結果が保存済みなら戻さない
        return this.getEventById(eventId);
      }
      const ts = nowIso();
      this.db
        .prepare(
          `UPDATE events SET status = ?, updated_at = ? WHERE id = ? AND status = ?`
        )
        .run(EVENT_STATUS.CLOSED, ts, eventId, EVENT_STATUS.DRAWING);
      return this.getEventById(eventId);
    });
  }

  /**
   * イベントリセット（主催者のみ・抽選開始前のみ許可）
   * 参加者一覧をクリアし、参加者募集中 (recruiting) に戻す。
   */
  resetEvent(eventId, actorUserId) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.hostId !== actorUserId) {
        return {
          ok: false,
          reason: 'FORBIDDEN',
          message: 'イベントリセットは主催者のみ実行できます。',
          event,
        };
      }
      if (
        event.status === EVENT_STATUS.DRAWING ||
        event.status === EVENT_STATUS.COMPLETED
      ) {
        return {
          ok: false,
          reason: 'LOCKED_AFTER_DRAW',
          message: '抽選開始後・抽選完了後はイベントを変更・リセットできません。',
          event,
        };
      }
      if (event.status === EVENT_STATUS.CANCELLED) {
        return {
          ok: false,
          reason: 'ALREADY_CANCELLED',
          message: 'キャンセル済みのイベントはリセットできません。新しいイベントを作成してください。',
          event,
        };
      }

      const ts = nowIso();
      this.db.prepare(`DELETE FROM participants WHERE event_id = ?`).run(eventId);
      this.db
        .prepare(`UPDATE events SET status = ?, updated_at = ? WHERE id = ?`)
        .run(EVENT_STATUS.RECRUITING, ts, eventId);

      return {
        ok: true,
        event: this.getEventById(eventId),
        participants: [],
      };
    });
  }

  /**
   * 抽選キャンセル（主催者のみ・抽選開始前のみ許可）
   */
  cancelEvent(eventId, actorUserId) {
    return runInTransaction(this.db, () => {
      const event = this.getEventById(eventId);
      if (!event) {
        return { ok: false, reason: 'NOT_FOUND', message: '対象のイベントが見つかりません。' };
      }
      if (event.hostId !== actorUserId) {
        return {
          ok: false,
          reason: 'FORBIDDEN',
          message: '抽選キャンセルは主催者のみ実行できます。',
          event,
        };
      }
      if (
        event.status === EVENT_STATUS.DRAWING ||
        event.status === EVENT_STATUS.COMPLETED
      ) {
        return {
          ok: false,
          reason: 'LOCKED_AFTER_DRAW',
          message: '抽選開始後・抽選完了後はキャンセルできません。',
          event,
        };
      }
      if (event.status === EVENT_STATUS.CANCELLED) {
        return {
          ok: false,
          reason: 'ALREADY_CANCELLED',
          message: 'このイベントはすでにキャンセル済みです。',
          event,
        };
      }

      const ts = nowIso();
      this.db
        .prepare(`UPDATE events SET status = ?, updated_at = ? WHERE id = ?`)
        .run(EVENT_STATUS.CANCELLED, ts, eventId);

      return {
        ok: true,
        event: this.getEventById(eventId),
        participants: this.getActiveParticipants(eventId),
      };
    });
  }

  /**
   * Bot再起動時の復元対象イベントを取得し、異常終了で drawing のまま残ったものを安全に復旧する。
   */
  recoverActiveEvents() {
    return runInTransaction(this.db, () => {
      const stuckDrawing = this.db
        .prepare(`SELECT * FROM events WHERE status = ?`)
        .all(EVENT_STATUS.DRAWING);

      const recovered = [];
      const ts = nowIso();

      for (const row of stuckDrawing) {
        const existingDraw = this.getDrawByEventId(row.id);
        if (existingDraw) {
          this.db
            .prepare(`UPDATE events SET status = ?, updated_at = ? WHERE id = ?`)
            .run(EVENT_STATUS.COMPLETED, ts, row.id);
          recovered.push({ eventId: row.id, restoredStatus: EVENT_STATUS.COMPLETED });
        } else {
          this.db
            .prepare(`UPDATE events SET status = ?, updated_at = ? WHERE id = ?`)
            .run(EVENT_STATUS.CLOSED, ts, row.id);
          recovered.push({ eventId: row.id, restoredStatus: EVENT_STATUS.CLOSED });
        }
      }

      const activeRows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE status IN (?, ?)
           ORDER BY created_at ASC`
        )
        .all(EVENT_STATUS.RECRUITING, EVENT_STATUS.CLOSED);

      return {
        recovered,
        activeEvents: activeRows.map((row) => ({
          event: mapEventRow(row),
          participants: this.getActiveParticipants(row.id),
        })),
      };
    });
  }
}
