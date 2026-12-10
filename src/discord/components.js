import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import {
  ADD_NOTE_MODAL_PREFIX,
  BUTTON_ACTION,
  EVENT_STATUS,
  JOIN_MODAL_PREFIX,
  LIMITS,
  MODAL_PREFIX,
  buildButtonCustomId,
} from '../constants.js';

/**
 * イベントの現在状態に応じてボタン行（ActionRow）を構築する。
 */
export function buildEventComponents(event, participants) {
  const status = event.status;
  const count = participants.length;
  const hardCap = event.maxParticipants ?? LIMITS.MAX_PARTICIPANTS_HARD_LIMIT;
  const isFull = count >= hardCap;

  const isRecruiting = status === EVENT_STATUS.RECRUITING;
  const isClosed = status === EVENT_STATUS.CLOSED;
  const isFinished =
    status === EVENT_STATUS.COMPLETED || status === EVENT_STATUS.CANCELLED;

  // 1行目: 参加者向け操作（参加・メモ追加・参加取り消し）
  const participantRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.JOIN, event.id))
      .setLabel(isFull && isRecruiting ? '満員です' : '参加する')
      .setEmoji('🎁')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!isRecruiting || isFull),
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.ADD_NOTE, event.id))
      .setLabel('メモ追加')
      .setEmoji('➕')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!isRecruiting),
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.LEAVE, event.id))
      .setLabel('参加取り消し')
      .setEmoji('↩️')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!isRecruiting)
  );

  // 2行目: 主催者（管理者）向け操作
  if (isFinished) {
    const finishedRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(buildButtonCustomId(BUTTON_ACTION.NEW_EVENT, event.id))
        .setLabel('新しいイベント作成')
        .setEmoji('✨')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(false)
    );
    return [participantRow, finishedRow];
  }

  const canClose = isRecruiting;
  const canDraw = isClosed && count >= LIMITS.MIN_PARTICIPANTS;
  const canResetOrCancel = isRecruiting || isClosed;

  const hostRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.CLOSE, event.id))
      .setLabel('参加締め切り')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(!canClose),
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.DRAW, event.id))
      .setLabel(status === EVENT_STATUS.DRAWING ? '抽選中...' : '抽選開始')
      .setEmoji('🎲')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!canDraw),
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.RESET, event.id))
      .setLabel('イベントリセット')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!canResetOrCancel),
    new ButtonBuilder()
      .setCustomId(buildButtonCustomId(BUTTON_ACTION.CANCEL, event.id))
      .setLabel('抽選キャンセル')
      .setEmoji('🚫')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!canResetOrCancel)
  );

  return [participantRow, hostRow];
}

/**
 * 主催者が「新しいイベント作成」ボタンを押した際に開くモーダルを構築する
 */
export function buildNewEventModal(sourceEventId) {
  const modal = new ModalBuilder()
    .setCustomId(`${MODAL_PREFIX}:${sourceEventId}`)
    .setTitle('新しいプレゼント交換イベントを作成');

  const eventNameInput = new TextInputBuilder()
    .setCustomId('event_name')
    .setLabel('イベント名')
    .setPlaceholder('例：クリスマスプレゼント交換')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(LIMITS.EVENT_NAME_MAX_LENGTH);

  const maxParticipantsInput = new TextInputBuilder()
    .setCustomId('max_participants')
    .setLabel('参加人数上限（任意・2〜50の半角数字）')
    .setPlaceholder('空欄の場合は上限なし（最大50人）')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(3);

  modal.addComponents(
    new ActionRowBuilder().addComponents(eventNameInput),
    new ActionRowBuilder().addComponents(maxParticipantsInput)
  );

  return modal;
}

/**
 * 参加者が「参加する」を押した際に開くアレルギー・要望メモ入力モーダル
 */
export function buildJoinModal(eventId) {
  const modal = new ModalBuilder()
    .setCustomId(`${JOIN_MODAL_PREFIX}:${eventId}`)
    .setTitle('プレゼント交換に参加登録');

  const noteInput = new TextInputBuilder()
    .setCustomId('participant_note')
    .setLabel('アレルギー・NG・要望メモ（任意・後から編集不可）')
    .setPlaceholder('例：そば・ナッツ類アレルギー / 甘いもの好き（※登録後は追記のみ可能）')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(LIMITS.PARTICIPANT_NOTE_ADDITION_MAX_LENGTH);

  modal.addComponents(new ActionRowBuilder().addComponents(noteInput));
  return modal;
}

/**
 * 参加済みユーザーがアレルギー・要望メモを追記するモーダル（編集・削除不可、追加のみ）
 */
export function buildAddNoteModal(eventId) {
  const modal = new ModalBuilder()
    .setCustomId(`${ADD_NOTE_MODAL_PREFIX}:${eventId}`)
    .setTitle('アレルギー・要望メモを追加');

  const noteInput = new TextInputBuilder()
    .setCustomId('participant_note')
    .setLabel('追記する内容（既存メモの編集・削除は不可）')
    .setPlaceholder('例：ピーナッツもNGです / 香りものは控えめだと嬉しいです')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(LIMITS.PARTICIPANT_NOTE_ADDITION_MAX_LENGTH);

  modal.addComponents(new ActionRowBuilder().addComponents(noteInput));
  return modal;
}
