import { AttachmentBuilder } from 'discord.js';
import { PRIVACY_MODE } from '../constants.js';
import { buildResultEmbed } from './embeds.js';

/**
 * 結果発表通知モジュール。
 * 初期実装では全体公開モード（public）を使用しつつ、
 * 将来の個別DM通知モード（dm）をそのまま差し込める構成にしている。
 */
export async function announceDrawResult({
  channel,
  event,
  drawResult,
  pngBuffer,
  gifBuffer = null,
}) {
  if (event.privacyMode === PRIVACY_MODE.DM) {
    return announcePrivateDmMode({ channel, event, drawResult });
  }

  const pngFileName = `amida-result-${event.id}.png`;
  const files = [new AttachmentBuilder(pngBuffer, { name: pngFileName })];

  if (gifBuffer) {
    const gifFileName = `amida-animation-${event.id}.gif`;
    files.push(new AttachmentBuilder(gifBuffer, { name: gifFileName }));
  }

  const resultEmbed = buildResultEmbed(event, drawResult, { pngFileName });

  await channel.send({
    content: '🎁 プレゼント交換の相手が決まりました！',
    embeds: [resultEmbed],
    files,
  });

  return { mode: PRIVACY_MODE.PUBLIC, notifiedCount: drawResult.assignments.length };
}

/**
 * 将来拡張用：個別DM通知モードのフック
 */
async function announcePrivateDmMode({ channel, event, drawResult }) {
  const client = channel.client;
  const failedUsers = [];

  for (const item of drawResult.assignments) {
    try {
      const user = await client.users.fetch(item.giverId);
      const noteLine =
        item.receiverNote && item.receiverNote.trim()
          ? `\n⚠️ 相手のアレルギー・メモ: ${item.receiverNote.trim()}`
          : '';
      await user.send(
        `🎁 **${event.eventName}** の抽選結果です！\nあなたがプレゼントを贈る相手は **${item.receiverName}** さんです。${noteLine}`
      );
    } catch {
      failedUsers.push(item.giverId);
    }
  }

  const summary =
    failedUsers.length === 0
      ? `🎁 **${event.eventName}** の抽選が完了し、参加者全員へ個別にDMで結果を通知しました！`
      : `🎁 **${event.eventName}** の抽選が完了しました。一部の方へDM送信できませんでした（DM受信設定をご確認ください）: ${failedUsers.map((id) => `<@${id}>`).join(', ')}`;

  await channel.send({ content: summary });
  return {
    mode: PRIVACY_MODE.DM,
    notifiedCount: drawResult.assignments.length - failedUsers.length,
    failedUsers,
  };
}
