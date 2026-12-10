import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REST, Routes } from 'discord.js';
import { loadConfig, validateBotConfig } from '../config.js';
import { getAllCommandsJson } from './amida.js';

export async function registerSlashCommands(config = loadConfig()) {
  validateBotConfig(config);

  const rest = new REST({ version: '10' }).setToken(config.discordToken);
  const commands = getAllCommandsJson();

  if (config.discordGuildId) {
    console.log(
      `[コマンド登録] ギルド(${config.discordGuildId})にスラッシュコマンドを登録します...`
    );
    await rest.put(
      Routes.applicationGuildCommands(config.discordClientId, config.discordGuildId),
      { body: commands }
    );
    console.log('[コマンド登録] ギルドコマンドの登録が完了しました（即時反映）。');
  } else {
    console.log('[コマンド登録] グローバルスラッシュコマンドを登録します...');
    await rest.put(Routes.applicationCommands(config.discordClientId), {
      body: commands,
    });
    console.log(
      '[コマンド登録] グローバルコマンドの登録が完了しました（反映まで数分〜最大1時間かかる場合があります）。'
    );
  }
}

// 直接スクリプトとして実行された場合のみ実行（日本語パス対応）
const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]);

if (isDirectRun) {
  registerSlashCommands().catch((err) => {
    console.error('[コマンド登録エラー]', err);
    process.exitCode = 1;
  });
}
