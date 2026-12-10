import { buildEventComponents } from './components.js';
import { buildEventEmbed } from './embeds.js';

/**
 * Bot 起動・再起動時に SQLite から進行中のイベントを復元し、
 * Discord メッセージの表示とボタン状態をDBと再同期する。
 */
export async function restoreActiveEventsOnStartup(client, repo) {
  const { recovered, activeEvents } = repo.recoverActiveEvents();

  if (recovered.length > 0) {
    console.log(
      `[再起動復元] 中断された抽選中イベントを安全に復旧しました: ${recovered
        .map((r) => `${r.eventId} -> ${r.restoredStatus}`)
        .join(', ')}`
    );
  }

  let syncedCount = 0;
  for (const { event, participants } of activeEvents) {
    if (!event.messageId) continue;
    try {
      const channel = await client.channels.fetch(event.channelId);
      if (!channel || !channel.isTextBased()) continue;
      const message = await channel.messages.fetch(event.messageId);
      if (!message) continue;

      await message.edit({
        embeds: [buildEventEmbed(event, participants)],
        components: buildEventComponents(event, participants),
      });
      syncedCount += 1;
    } catch (err) {
      console.warn(
        `[再起動復元] メッセージ再同期をスキップしました (eventId=${event.id}): ${err.message}`
      );
    }
  }

  console.log(
    `[再起動復元] 進行中イベント ${activeEvents.length}件を復元しました（メッセージ同期: ${syncedCount}件）。`
  );

  return { recovered, activeEvents, syncedCount };
}
