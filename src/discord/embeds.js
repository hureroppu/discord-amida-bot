import { EmbedBuilder } from 'discord.js';
import {
  EMBED_COLORS,
  EVENT_STATUS,
  EVENT_STATUS_LABELS,
  PRIVACY_MODE,
} from '../constants.js';

function getTitleByStatus(status) {
  switch (status) {
    case EVENT_STATUS.RECRUITING:
      return '🎁 プレゼント交換参加受付中！';
    case EVENT_STATUS.CLOSED:
      return '🔒 参加受付を締め切りました';
    case EVENT_STATUS.DRAWING:
      return '🎲 あみだくじ抽選を実行中...';
    case EVENT_STATUS.COMPLETED:
      return '🎉 抽選が完了しました！';
    case EVENT_STATUS.CANCELLED:
      return '🚫 イベントはキャンセルされました';
    default:
      return '🎁 プレゼント交換あみだくじ';
  }
}

function getDescriptionByStatus(status) {
  switch (status) {
    case EVENT_STATUS.RECRUITING:
      return '参加する場合は下の「参加する」ボタンを押してください（アレルギーやNG・要望メモも任意で記入できます。登録後は「➕ メモ追加」で追記のみ可能・編集不可）。\n全員が1人に贈り、1人から受け取る「1つの輪」であみだくじ抽選を行います。';
    case EVENT_STATUS.CLOSED:
      return '参加者一覧が確定しました。主催者が「抽選開始」ボタンを押すとあみだくじを開始します。\n（※締め切り後は参加者の変更はできません）';
    case EVENT_STATUS.DRAWING:
      return 'あみだくじの横線を生成し、全員が1つの輪につながる経路を計算・画像化しています。しばらくお待ちください...';
    case EVENT_STATUS.COMPLETED:
      return 'あみだくじによる交換相手の抽選が完了しました。抽選後の変更はできません。';
    case EVENT_STATUS.CANCELLED:
      return 'このイベントは主催者によってキャンセルされました。新しく開催する場合は「新しいイベント作成」または `/amida` を実行してください。';
    default:
      return 'イベントを準備中です...';
  }
}

function formatParticipantList(participants) {
  if (!participants || participants.length === 0) {
    return 'まだ参加者はいません。';
  }

  const lines = participants.map((p, idx) => {
    const base = `${idx + 1}. **${p.displayName}** (<@${p.userId}>)`;
    if (p.note && p.note.trim()) {
      return `${base}\n　└ 📝 ${p.note.trim()}`;
    }
    return base;
  });

  // Discord Embed フィールドの最大文字数（1024文字）に収まるよう安全に整形
  let output = '';
  let hiddenCount = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const candidate = output ? `${output}\n${lines[i]}` : lines[i];
    if (candidate.length > 960) {
      hiddenCount = lines.length - i;
      break;
    }
    output = candidate;
  }

  if (hiddenCount > 0) {
    output += `\n…ほか ${hiddenCount}人`;
  }
  return output;
}

/**
 * イベント管理用のメイン Embed を構築する
 */
export function buildEventEmbed(event, participants) {
  const countText = event.maxParticipants
    ? `${participants.length} / ${event.maxParticipants}人`
    : `${participants.length}人`;

  const privacyLabel =
    event.privacyMode === PRIVACY_MODE.DM ? '個別DM通知モード' : '全体公開モード';

  return new EmbedBuilder()
    .setColor(EMBED_COLORS[event.status] ?? 0xe91e63)
    .setTitle(getTitleByStatus(event.status))
    .setDescription(getDescriptionByStatus(event.status))
    .addFields(
      { name: 'イベント名', value: event.eventName, inline: true },
      { name: '主催者', value: `<@${event.hostId}> (${event.hostName})`, inline: true },
      {
        name: '状態',
        value: EVENT_STATUS_LABELS[event.status] || event.status,
        inline: true,
      },
      { name: '現在の参加人数', value: countText, inline: true },
      {
        name: '参加者一覧',
        value: formatParticipantList(participants),
        inline: false,
      }
    )
    .setFooter({ text: `イベントID: ${event.id} ・ ${privacyLabel}` })
    .setTimestamp(new Date(event.updatedAt || event.createdAt));
}

/**
 * 結果発表用テキスト＆Embed を構築する
 */
export function buildResultEmbed(event, drawResult, { pngFileName = 'amida-result.png' } = {}) {
  const lines = drawResult.assignments.map((item) => {
    const base = `🎁 **${item.giverName}** → **${item.receiverName}**`;
    if (item.receiverNote && item.receiverNote.trim()) {
      return `${base}\n　└ ⚠️ 相手のアレルギー・メモ: ${item.receiverNote.trim()}`;
    }
    return base;
  });

  const cycleNotice = drawResult.validation?.isSingleCycle
    ? `全員（${drawResult.assignments.length}人）が1つの輪につながりました ✅`
    : '循環検証結果を確認してください';

  const description = [
    `**イベント名**: ${event.eventName}`,
    `**主催者**: <@${event.hostId}> (${event.hostName})`,
    `**検証結果**: ${cycleNotice}`,
    '',
    '【交換相手一覧】',
    '',
    ...lines,
  ].join('\n');

  const embed = new EmbedBuilder()
    .setColor(EMBED_COLORS[EVENT_STATUS.COMPLETED])
    .setTitle('🎁 プレゼント交換の相手が決まりました！')
    .setDescription(description.slice(0, 4090))
    .setFooter({
      text: `イベントID: ${event.id} ・ 横線数: ${drawResult.rungs.length}本 ・ あみだくじ経路一致検証済み`,
    })
    .setTimestamp();

  if (pngFileName) {
    embed.setImage(`attachment://${pngFileName}`);
  }

  return embed;
}
