import { MessageFlags } from 'discord.js';
import { runAmidakujiDraw } from '../amida/engine.js';
import {
  ADD_NOTE_MODAL_PREFIX,
  BUTTON_ACTION,
  EVENT_STATUS,
  JOIN_MODAL_PREFIX,
  LIMITS,
  MODAL_PREFIX,
  PARTICIPANT_STATUS,
  PRIVACY_MODE,
  parseButtonCustomId,
} from '../constants.js';
import { renderAmidakujiGif } from '../renderer/gifRenderer.js';
import { renderAmidakujiPng } from '../renderer/pngRenderer.js';
import { KeyedAsyncLock } from '../utils/lock.js';
import {
  buildAddNoteModal,
  buildEventComponents,
  buildJoinModal,
  buildNewEventModal,
} from './components.js';
import { buildEventEmbed } from './embeds.js';
import { announceDrawResult } from './notifier.js';

/**
 * Discord ユーザーから表示名を取得する（サーバーニックネーム優先）
 */
export function resolveDisplayName(interaction) {
  const raw =
    interaction.member?.displayName ||
    interaction.user?.globalName ||
    interaction.user?.username ||
    '参加者';
  return String(raw).trim().slice(0, LIMITS.DISPLAY_NAME_MAX_LENGTH) || '参加者';
}

async function replyEphemeral(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) {
    return interaction.followUp(payload);
  }
  return interaction.reply(payload);
}

/**
 * イベント本体メッセージを最新の状態・参加者一覧へ更新する
 */
async function syncEventMessage(interaction, event, participants) {
  const payload = {
    embeds: [buildEventEmbed(event, participants)],
    components: buildEventComponents(event, participants),
  };

  if (interaction.message && typeof interaction.message.edit === 'function') {
    await interaction.message.edit(payload);
    return;
  }

  if (event.messageId && interaction.channel?.messages?.fetch) {
    const msg = await interaction.channel.messages.fetch(event.messageId);
    if (msg) {
      await msg.edit(payload);
    }
  }
}

export function createInteractionHandler({
  repo,
  config,
  drawEngine = runAmidakujiDraw,
  pngRenderer = renderAmidakujiPng,
  gifRenderer = renderAmidakujiGif,
  notifier = announceDrawResult,
  lock = new KeyedAsyncLock(),
}) {
  /**
   * 新規イベント作成の共通処理（/amida コマンドと「新しいイベント作成」モーダル共通）
   */
  async function handleCreateEvent(interaction, { eventName, maxParticipants }) {
    if (!interaction.guildId || !interaction.channel) {
      await replyEphemeral(
        interaction,
        'このコマンドはDiscordサーバー内のテキストチャンネルで実行してください。'
      );
      return;
    }

    const trimmedName = String(eventName || '').trim();
    if (!trimmedName || trimmedName.length > LIMITS.EVENT_NAME_MAX_LENGTH) {
      await replyEphemeral(
        interaction,
        `イベント名は1〜${LIMITS.EVENT_NAME_MAX_LENGTH}文字で入力してください。`
      );
      return;
    }

    if (
      maxParticipants !== null &&
      maxParticipants !== undefined &&
      (!Number.isInteger(maxParticipants) ||
        maxParticipants < LIMITS.MIN_PARTICIPANTS ||
        maxParticipants > LIMITS.MAX_PARTICIPANTS_HARD_LIMIT)
    ) {
      await replyEphemeral(
        interaction,
        `参加人数上限は ${LIMITS.MIN_PARTICIPANTS}〜${LIMITS.MAX_PARTICIPANTS_HARD_LIMIT} の整数で指定してください。`
      );
      return;
    }

    const hostId = interaction.user.id;
    const hostName = resolveDisplayName(interaction);

    // 1. まず creating 状態でイベントレコードを作成
    const draftEvent = repo.createEvent({
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      hostId,
      hostName,
      eventName: trimmedName,
      maxParticipants: maxParticipants ?? null,
      privacyMode: PRIVACY_MODE.PUBLIC,
    });

    // 2. チャンネルへ募集メッセージを投稿（メッセージIDを取得するため fetchReply 相当）
    const recruitingPreview = { ...draftEvent, status: 'recruiting' };
    const embed = buildEventEmbed(recruitingPreview, []);
    const components = buildEventComponents(recruitingPreview, []);

    const sentMessage = await interaction.channel.send({
      embeds: [embed],
      components,
    });

    // 3. メッセージIDを保存して recruiting 状態に確定
    const activeEvent = repo.activateEvent(draftEvent.id, sentMessage.id);

    await replyEphemeral(
      interaction,
      `✅ イベント **${activeEvent.eventName}** を作成しました！（イベントID: \`${activeEvent.id}\`）`
    );
  }

  /**
   * スラッシュコマンド処理
   */
  async function handleChatInputCommand(interaction) {
    if (interaction.commandName !== 'amida') return;

    const eventName = interaction.options.getString('event_name', true);
    const maxParticipants = interaction.options.getInteger('max_participants', false);

    await handleCreateEvent(interaction, { eventName, maxParticipants });
  }

  /**
   * モーダル送信処理（参加登録 / メモ編集 / 新しいイベント作成）
   */
  async function handleModalSubmit(interaction) {
    // 1. 参加登録モーダル（アレルギー・要望メモ付き）
    if (interaction.customId.startsWith(`${JOIN_MODAL_PREFIX}:`)) {
      const eventId = interaction.customId.slice(`${JOIN_MODAL_PREFIX}:`.length);
      const rawNote = interaction.fields.getTextInputValue('participant_note') || '';
      const displayName = resolveDisplayName(interaction);

      await lock.run(eventId, async () => {
        const res = repo.joinEvent(eventId, {
          userId: interaction.user.id,
          displayName,
          note: rawNote,
        });
        if (!res.ok) {
          await replyEphemeral(interaction, `⚠️ ${res.message}`);
          return;
        }
        await syncEventMessage(interaction, res.event, res.participants);
        const noteText = res.note ? `\n📝 登録したメモ: ${res.note}` : '';
        await replyEphemeral(
          interaction,
          `✅ **${res.event.eventName}** に参加登録しました！（現在 ${res.participants.length}人）${noteText}`
        );
      });
      return;
    }

    // 2. メモ追加モーダル（追記のみ・編集不可）
    if (interaction.customId.startsWith(`${ADD_NOTE_MODAL_PREFIX}:`)) {
      const eventId = interaction.customId.slice(`${ADD_NOTE_MODAL_PREFIX}:`.length);
      const rawAddition = interaction.fields.getTextInputValue('participant_note') || '';
      const displayName = resolveDisplayName(interaction);

      await lock.run(eventId, async () => {
        const res = repo.appendParticipantNote(eventId, interaction.user.id, {
          displayName,
          addition: rawAddition,
        });
        if (!res.ok) {
          await replyEphemeral(interaction, `⚠️ ${res.message}`);
          return;
        }
        await syncEventMessage(interaction, res.event, res.participants);
        await replyEphemeral(
          interaction,
          `➕ メモを追加しました！\n📝 現在のメモ: ${res.note}`
        );
      });
      return;
    }

    // 3. 新しいイベント作成モーダル
    if (!interaction.customId.startsWith(`${MODAL_PREFIX}:`)) return;

    const sourceEventId = interaction.customId.slice(`${MODAL_PREFIX}:`.length);
    const sourceEvent = repo.getEventById(sourceEventId);
    if (sourceEvent && sourceEvent.hostId !== interaction.user.id) {
      await replyEphemeral(
        interaction,
        'この操作は元のイベントの主催者のみ実行できます（ご自身で開催する場合は `/amida` を使用してください）。'
      );
      return;
    }

    const eventName = interaction.fields.getTextInputValue('event_name');
    const rawMax = interaction.fields.getTextInputValue('max_participants').trim();

    let maxParticipants = null;
    if (rawMax !== '') {
      if (!/^\d+$/.test(rawMax)) {
        await replyEphemeral(
          interaction,
          '参加人数上限は半角の整数で入力してください。'
        );
        return;
      }
      maxParticipants = Number.parseInt(rawMax, 10);
    }

    await handleCreateEvent(interaction, { eventName, maxParticipants });
  }

  /**
   * ボタン操作処理
   */
  async function handleButton(interaction) {
    const parsed = parseButtonCustomId(interaction.customId);
    if (!parsed) return;

    const { action, eventId } = parsed;

    // 「参加する」ボタン：事前検証後にアレルギー・要望メモ入力モーダルを表示
    if (action === BUTTON_ACTION.JOIN) {
      const event = repo.getEventById(eventId);
      if (!event) {
        await replyEphemeral(interaction, '⚠️ 対象のイベントが見つかりません。');
        return;
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        await replyEphemeral(
          interaction,
          '⚠️ 現在は参加受付中ではないため参加できません。'
        );
        return;
      }
      const existing = repo.getParticipant(eventId, interaction.user.id);
      if (existing && existing.status === PARTICIPANT_STATUS.JOINED) {
        await replyEphemeral(
          interaction,
          '⚠️ すでに参加登録済みです（重複参加はできません）。アレルギー等のメモを追記したい場合は「➕ メモ追加」を押してください。'
        );
        return;
      }
      const activeCount = repo.getActiveParticipants(eventId).length;
      const hardCap = event.maxParticipants ?? LIMITS.MAX_PARTICIPANTS_HARD_LIMIT;
      if (activeCount >= hardCap) {
        await replyEphemeral(
          interaction,
          `⚠️ 参加人数が上限（${hardCap}人）に達しているため参加できません。`
        );
        return;
      }

      await interaction.showModal(buildJoinModal(eventId));
      return;
    }

    // 「メモ追加」ボタン：参加済みユーザーに追記専用モーダルを開く（既存メモの編集・削除は不可）
    if (action === BUTTON_ACTION.ADD_NOTE) {
      const event = repo.getEventById(eventId);
      if (!event) {
        await replyEphemeral(interaction, '⚠️ 対象のイベントが見つかりません。');
        return;
      }
      if (event.status !== EVENT_STATUS.RECRUITING) {
        await replyEphemeral(
          interaction,
          '⚠️ 参加締め切り後・抽選後はメモを追加できません。'
        );
        return;
      }
      const existing = repo.getParticipant(eventId, interaction.user.id);
      if (!existing || existing.status !== PARTICIPANT_STATUS.JOINED) {
        await replyEphemeral(
          interaction,
          '⚠️ メモを追加するには先に「🎁 参加する」から参加登録してください。'
        );
        return;
      }

      await interaction.showModal(buildAddNoteModal(eventId));
      return;
    }

    // 「新しいイベント作成」ボタンはモーダルを表示するだけ（DBロック不要）
    if (action === BUTTON_ACTION.NEW_EVENT) {
      const event = repo.getEventById(eventId);
      if (!event) {
        await replyEphemeral(interaction, '対象のイベントが見つかりません。');
        return;
      }
      if (event.hostId !== interaction.user.id) {
        await replyEphemeral(
          interaction,
          'このボタンは主催者のみ操作できます。新しくイベントを作成したい場合は `/amida` コマンドを使用してください。'
        );
        return;
      }
      await interaction.showModal(buildNewEventModal(eventId));
      return;
    }

    // 抽選開始はボタン連打による二重抽選を防ぐため、ロック中は即拒否（waitIfLocked: false）
    const waitIfLocked = action !== BUTTON_ACTION.DRAW;

    const lockedRun = await lock.run(
      eventId,
      async () => {
        switch (action) {
          case BUTTON_ACTION.LEAVE: {
            const res = repo.leaveEvent(eventId, interaction.user.id);
            if (!res.ok) {
              await replyEphemeral(interaction, `⚠️ ${res.message}`);
              return;
            }
            await interaction.deferUpdate();
            await syncEventMessage(interaction, res.event, res.participants);
            await interaction.followUp({
              content: `↩️ **${res.event.eventName}** の参加を取り消しました。（現在 ${res.participants.length}人）`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          case BUTTON_ACTION.CLOSE: {
            const res = repo.closeRecruitment(eventId, interaction.user.id);
            if (!res.ok) {
              await replyEphemeral(interaction, `⚠️ ${res.message}`);
              return;
            }
            await interaction.deferUpdate();
            await syncEventMessage(interaction, res.event, res.participants);
            await interaction.followUp({
              content: `🔒 参加受付を締め切りました（確定参加者: ${res.participants.length}人）。準備ができたら「抽選開始」を押してください。`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          case BUTTON_ACTION.RESET: {
            const res = repo.resetEvent(eventId, interaction.user.id);
            if (!res.ok) {
              await replyEphemeral(interaction, `⚠️ ${res.message}`);
              return;
            }
            await interaction.deferUpdate();
            await syncEventMessage(interaction, res.event, res.participants);
            await interaction.followUp({
              content: `🔄 イベント **${res.event.eventName}** をリセットし、参加者一覧を初期化しました。`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          case BUTTON_ACTION.CANCEL: {
            const res = repo.cancelEvent(eventId, interaction.user.id);
            if (!res.ok) {
              await replyEphemeral(interaction, `⚠️ ${res.message}`);
              return;
            }
            await interaction.deferUpdate();
            await syncEventMessage(interaction, res.event, res.participants);
            await interaction.followUp({
              content: `🚫 イベント **${res.event.eventName}** をキャンセルしました。`,
              flags: MessageFlags.Ephemeral,
            });
            return;
          }

          case BUTTON_ACTION.DRAW: {
            // 1. DB上で closed -> drawing に原子的遷移（権限・人数・二重抽選を厳密検証）
            const startRes = repo.beginDraw(eventId, interaction.user.id);
            if (!startRes.ok) {
              await replyEphemeral(interaction, `⚠️ ${startRes.message}`);
              return;
            }

            await interaction.deferUpdate();
            // 抽選中ステータスを即時反映（ボタン全無効化）
            await syncEventMessage(interaction, startRes.event, startRes.participants);

            try {
              // 2. あみだくじ横線生成・経路トレース・単一循環検証
              const drawResult = drawEngine(startRes.participants, {
                maxAttempts: config.maxAttempts,
              });

              // 3. 高解像度PNG＋（設定有効時は）経路アニメーションGIFを生成
              const png = pngRenderer({
                eventName: startRes.event.eventName,
                laneOrder: drawResult.laneOrder,
                totalRows: drawResult.totalRows,
                rungs: drawResult.rungs,
                trace: drawResult.trace,
                assignments: drawResult.assignments,
              });

              let gifBuffer = null;
              if (config.enableAnimationGif) {
                const gif = gifRenderer({
                  eventName: startRes.event.eventName,
                  laneOrder: drawResult.laneOrder,
                  totalRows: drawResult.totalRows,
                  rungs: drawResult.rungs,
                  trace: drawResult.trace,
                  assignments: drawResult.assignments,
                });
                gifBuffer = gif.buffer;
              }

              // 4. SQLiteへ抽選結果・横線情報・循環検証結果を単一トランザクションで保存＆完了確定
              const committed = repo.commitDrawResult(eventId, drawResult);

              // 5. 元メッセージを「抽選完了」状態へ更新
              await syncEventMessage(interaction, committed.event, startRes.participants);

              // 6. チャンネルへ結果発表＆あみだくじ画像を投稿
              await notifier({
                channel: interaction.channel,
                event: committed.event,
                drawResult,
                pngBuffer: png.buffer,
                gifBuffer,
              });
            } catch (err) {
              console.error(`[抽選エラー eventId=${eventId}]`, err);
              const rolledBack = repo.rollbackDrawToClosed(eventId);
              if (rolledBack) {
                await syncEventMessage(interaction, rolledBack, startRes.participants);
              }
              await interaction.followUp({
                content:
                  '❌ 抽選処理中にエラーが発生したため、安全に締め切り状態へ戻しました。時間をおいて再度お試しください。',
                flags: MessageFlags.Ephemeral,
              });
            }
            return;
          }

          default:
            return;
        }
      },
      { waitIfLocked }
    );

    if (!lockedRun.acquired) {
      await replyEphemeral(
        interaction,
        '⏳ 現在このイベントで抽選処理を実行中です。完了までしばらくお待ちください。'
      );
    }
  }

  return async function onInteractionCreate(interaction) {
    try {
      if (interaction.isChatInputCommand()) {
        await handleChatInputCommand(interaction);
      } else if (interaction.isButton()) {
        await handleButton(interaction);
      } else if (interaction.isModalSubmit()) {
        await handleModalSubmit(interaction);
      }
    } catch (err) {
      console.error('[Interaction処理エラー]', err);
      try {
        await replyEphemeral(
          interaction,
          '❌ 操作の処理中に予期せぬエラーが発生しました。もう一度お試しください。'
        );
      } catch {
        // 応答期限切れ等の二次エラーは無視
      }
    }
  };
}
