import { InteractionContextType, SlashCommandBuilder } from 'discord.js';
import { LIMITS } from '../constants.js';

export const amidaCommandData = new SlashCommandBuilder()
  .setName('amida')
  .setDescription('プレゼント交換用のあみだくじイベントを作成します')
  .setContexts(InteractionContextType.Guild)
  .addStringOption((option) =>
    option
      .setName('event_name')
      .setDescription('イベント名（例：クリスマスプレゼント交換）')
      .setRequired(true)
      .setMaxLength(LIMITS.EVENT_NAME_MAX_LENGTH)
  )
  .addIntegerOption((option) =>
    option
      .setName('max_participants')
      .setDescription('参加人数上限（任意・2〜50人）')
      .setRequired(false)
      .setMinValue(LIMITS.MIN_PARTICIPANTS)
      .setMaxValue(LIMITS.MAX_PARTICIPANTS_HARD_LIMIT)
  );

export function getAllCommandsJson() {
  return [amidaCommandData.toJSON()];
}
