import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADD_NOTE_MODAL_PREFIX,
  BUTTON_ACTION,
  EVENT_STATUS,
  JOIN_MODAL_PREFIX,
  MODAL_PREFIX,
  buildButtonCustomId,
} from '../src/constants.js';
import { initDatabase } from '../src/db/database.js';
import { EventRepository } from '../src/db/eventRepository.js';
import { createInteractionHandler } from '../src/discord/interactionHandler.js';

function createMockChannel() {
  const sentMessages = [];
  let seq = 1;
  return {
    sentMessages,
    messages: {
      async fetch(id) {
        return sentMessages.find((m) => m.id === id) || null;
      },
    },
    async send(payload) {
      const msg = {
        id: `msg_${seq++}`,
        payload,
        edits: [],
        async edit(nextPayload) {
          this.payload = nextPayload;
          this.edits.push(nextPayload);
          return this;
        },
      };
      sentMessages.push(msg);
      return msg;
    },
  };
}

function createSlashInteraction({ userId, displayName, channel, eventName, maxParticipants = null }) {
  const replies = [];
  return {
    guildId: 'guild_1',
    channelId: 'channel_1',
    channel,
    user: { id: userId, username: displayName, globalName: displayName },
    member: { displayName },
    commandName: 'amida',
    replied: false,
    deferred: false,
    replies,
    isChatInputCommand: () => true,
    isButton: () => false,
    isModalSubmit: () => false,
    options: {
      getString: (name) => (name === 'event_name' ? eventName : null),
      getInteger: (name) => (name === 'max_participants' ? maxParticipants : null),
    },
    async reply(payload) {
      this.replied = true;
      replies.push(payload);
    },
    async followUp(payload) {
      replies.push(payload);
    },
  };
}

function createButtonInteraction({ userId, displayName, customId, message, channel }) {
  const replies = [];
  let shownModal = null;
  return {
    guildId: 'guild_1',
    channelId: 'channel_1',
    channel,
    message,
    customId,
    user: { id: userId, username: displayName, globalName: displayName },
    member: { displayName },
    replied: false,
    deferred: false,
    replies,
    get shownModal() {
      return shownModal;
    },
    isChatInputCommand: () => false,
    isButton: () => true,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async reply(payload) {
      this.replied = true;
      replies.push(payload);
    },
    async followUp(payload) {
      replies.push(payload);
    },
    async showModal(modal) {
      shownModal = modal;
    },
  };
}

function createModalInteraction({ userId, displayName, sourceEventId, eventName, maxParticipants = '', channel }) {
  const replies = [];
  return {
    guildId: 'guild_1',
    channelId: 'channel_1',
    channel,
    customId: `${MODAL_PREFIX}:${sourceEventId}`,
    user: { id: userId, username: displayName, globalName: displayName },
    member: { displayName },
    replied: false,
    deferred: false,
    replies,
    isChatInputCommand: () => false,
    isButton: () => false,
    isModalSubmit: () => true,
    fields: {
      getTextInputValue: (id) => (id === 'event_name' ? eventName : maxParticipants),
    },
    async reply(payload) {
      this.replied = true;
      replies.push(payload);
    },
    async followUp(payload) {
      replies.push(payload);
    },
  };
}

function createNoteModalInteraction({
  userId,
  displayName,
  customId,
  note,
  message,
  channel,
}) {
  const replies = [];
  return {
    guildId: 'guild_1',
    channelId: 'channel_1',
    channel,
    message,
    customId,
    user: { id: userId, username: displayName, globalName: displayName },
    member: { displayName },
    replied: false,
    deferred: false,
    replies,
    isChatInputCommand: () => false,
    isButton: () => false,
    isModalSubmit: () => true,
    fields: {
      getTextInputValue: (id) => (id === 'participant_note' ? note : ''),
    },
    async reply(payload) {
      this.replied = true;
      replies.push(payload);
    },
    async followUp(payload) {
      replies.push(payload);
    },
  };
}

test('Discord全操作E2E: /amida -> モーダル参加/メモ追記/重複 -> 権限チェック -> 締切 -> 抽選 -> 発表 -> 新規作成モーダル', async () => {
  const db = initDatabase(':memory:');
  try {
    const repo = new EventRepository(db);
    const channel = createMockChannel();
    const handler = createInteractionHandler({
      repo,
      config: { maxAttempts: 500, enableAnimationGif: true },
    });

    // 1. 主催者が /amida を実行
    const createInt = createSlashInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      channel,
      eventName: 'クリスマスプレゼント交換',
      maxParticipants: 4,
    });
    await handler(createInt);
    assert.equal(channel.sentMessages.length, 1);
    const eventMsg = channel.sentMessages[0];

    // 作成されたイベントIDを取得
    const row = db.prepare('SELECT id FROM events LIMIT 1').get();
    const eventId = row.id;
    assert.equal(repo.getEventById(eventId).status, EVENT_STATUS.RECRUITING);

    // 2. 4名が「参加する」ボタン → モーダル送信で参加（アレルギー・メモ付き）
    const users = [
      { id: 'host_1', name: 'ふれろっぷ', note: 'そばアレルギー' },
      { id: 'u2', name: 'Aさん', note: 'ナッツ類NG' },
      { id: 'u3', name: 'Bさん', note: '' },
      { id: 'u4', name: 'Cさん', note: '甘いもの好き' },
    ];
    for (const u of users) {
      const btn = createButtonInteraction({
        userId: u.id,
        displayName: u.name,
        customId: buildButtonCustomId(BUTTON_ACTION.JOIN, eventId),
        message: eventMsg,
        channel,
      });
      await handler(btn);
      assert.ok(btn.shownModal, `${u.name} の参加モーダルが開くこと`);
      assert.equal(btn.shownModal.data.custom_id, `${JOIN_MODAL_PREFIX}:${eventId}`);

      const submit = createNoteModalInteraction({
        userId: u.id,
        displayName: u.name,
        customId: `${JOIN_MODAL_PREFIX}:${eventId}`,
        note: u.note,
        message: eventMsg,
        channel,
      });
      await handler(submit);
      assert.match(submit.replies[0].content, /参加登録しました/);
    }

    // 2-b. 「メモ追加」ボタンから追記（既存メモが消えずに追記されること）
    const addNoteBtn = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.ADD_NOTE, eventId),
      message: eventMsg,
      channel,
    });
    await handler(addNoteBtn);
    assert.ok(addNoteBtn.shownModal);
    assert.equal(
      addNoteBtn.shownModal.data.custom_id,
      `${ADD_NOTE_MODAL_PREFIX}:${eventId}`
    );

    const addNoteSubmit = createNoteModalInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: `${ADD_NOTE_MODAL_PREFIX}:${eventId}`,
      note: 'エビ・カニもNG',
      message: eventMsg,
      channel,
    });
    await handler(addNoteSubmit);
    assert.match(addNoteSubmit.replies[0].content, /そばアレルギー \/ エビ・カニもNG/);
    assert.equal(
      repo.getParticipant(eventId, 'host_1').note,
      'そばアレルギー / エビ・カニもNG'
    );

    // 重複参加はボタン段階で拒否され、メモ追加を案内する
    const dupBtn = createButtonInteraction({
      userId: 'u2',
      displayName: 'Aさん',
      customId: buildButtonCustomId(BUTTON_ACTION.JOIN, eventId),
      message: eventMsg,
      channel,
    });
    await handler(dupBtn);
    assert.equal(dupBtn.shownModal, null);
    assert.match(dupBtn.replies[0].content, /重複参加/);
    assert.match(dupBtn.replies[0].content, /メモ追加/);

    // 3. 主催者以外が「参加締め切り」を押すと拒否される
    const unauthorizedClose = createButtonInteraction({
      userId: 'u2',
      displayName: 'Aさん',
      customId: buildButtonCustomId(BUTTON_ACTION.CLOSE, eventId),
      message: eventMsg,
      channel,
    });
    await handler(unauthorizedClose);
    assert.match(unauthorizedClose.replies[0].content, /主催者のみ/);
    assert.equal(repo.getEventById(eventId).status, EVENT_STATUS.RECRUITING);

    // 4. 主催者が参加締め切り
    const hostClose = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.CLOSE, eventId),
      message: eventMsg,
      channel,
    });
    await handler(hostClose);
    assert.equal(repo.getEventById(eventId).status, EVENT_STATUS.CLOSED);

    // 4-b. 締め切り後は「メモ追加」も拒否される
    const lateAddNoteBtn = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.ADD_NOTE, eventId),
      message: eventMsg,
      channel,
    });
    await handler(lateAddNoteBtn);
    assert.equal(lateAddNoteBtn.shownModal, null);
    assert.match(lateAddNoteBtn.replies[0].content, /メモを追加できません/);

    // 5. 主催者が抽選開始（PNG + GIF + 結果発表＋相手のアレルギー・メモが投稿される）
    const hostDraw = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.DRAW, eventId),
      message: eventMsg,
      channel,
    });
    await handler(hostDraw);

    assert.equal(repo.getEventById(eventId).status, EVENT_STATUS.COMPLETED);
    assert.equal(channel.sentMessages.length, 2);
    const resultMsg = channel.sentMessages[1];
    assert.match(resultMsg.payload.content, /プレゼント交換の相手が決まりました/);
    assert.equal(resultMsg.payload.files.length, 2); // PNG + GIF
    const resultDesc = resultMsg.payload.embeds[0].data.description;
    assert.match(resultDesc, /そばアレルギー \/ エビ・カニもNG/);
    assert.match(resultDesc, /ナッツ類NG/);
    assert.equal(repo.getDrawByEventId(eventId).isSingleCycle, true);

    // 6. 抽選完了後にリセットを押しても拒否される
    const lateReset = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.RESET, eventId),
      message: eventMsg,
      channel,
    });
    await handler(lateReset);
    assert.match(lateReset.replies[0].content, /変更・リセットできません/);

    // 7. 抽選完了後に主催者が「新しいイベント作成」を押すとモーダルが開き、送信で新イベント作成
    const newEvBtn = createButtonInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      customId: buildButtonCustomId(BUTTON_ACTION.NEW_EVENT, eventId),
      message: eventMsg,
      channel,
    });
    await handler(newEvBtn);
    assert.ok(newEvBtn.shownModal);

    const modalInt = createModalInteraction({
      userId: 'host_1',
      displayName: 'ふれろっぷ',
      sourceEventId: eventId,
      eventName: '新年プレゼント交換',
      maxParticipants: '10',
      channel,
    });
    await handler(modalInt);
    assert.equal(channel.sentMessages.length, 3);
    const totalEvents = db.prepare('SELECT COUNT(*) AS cnt FROM events').get();
    assert.equal(Number(totalEvents.cnt), 2);
  } finally {
    db.close();
  }
});
