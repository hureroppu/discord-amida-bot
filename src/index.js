import http from 'node:http';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { registerSlashCommands } from './commands/register.js';
import { loadConfig, validateBotConfig } from './config.js';
import { initDatabase } from './db/database.js';
import { EventRepository } from './db/eventRepository.js';
import { createInteractionHandler } from './discord/interactionHandler.js';
import { restoreActiveEventsOnStartup } from './discord/recovery.js';
import { ensureJapaneseFonts } from './renderer/fonts.js';

async function main() {
  const config = loadConfig();
  validateBotConfig(config);

  // 日本語フォントを事前登録
  ensureJapaneseFonts();

  // クラウド運用時など AUTO_REGISTER_COMMANDS=true の場合は起動時に自動登録
  if (config.autoRegisterCommands) {
    await registerSlashCommands(config);
  }

  // SQLite 初期化
  const db = initDatabase(config.databasePath);
  const repo = new EventRepository(db);
  console.log(`[SQLite] データベースを初期化しました: ${config.databasePath}`);

  // 一部クラウド環境（PORT指定時）向けの軽量ヘルスチェックサーバー
  let healthServer = null;
  if (config.healthPort > 0) {
    healthServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('OK');
    });
    healthServer.listen(config.healthPort, '0.0.0.0', () => {
      console.log(`[ヘルスチェック] ポート ${config.healthPort} で待機中`);
    });
  }

  // Discord Client 初期化（サーバー内スラッシュコマンド＋ボタン操作に必要な最小限のIntent）
  const client = new Client({
    intents: [GatewayIntentBits.Guilds],
  });

  const onInteractionCreate = createInteractionHandler({ repo, config });
  client.on(Events.InteractionCreate, onInteractionCreate);

  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[Bot起動] ログイン成功: ${readyClient.user.tag}`);
    await restoreActiveEventsOnStartup(readyClient, repo);
    console.log('[Bot起動] プレゼント交換あみだくじBotの待機を開始しました。');
  });

  // 安全な終了処理
  const shutdown = () => {
    console.log('\n[Bot終了] シャットダウン処理を実行しています...');
    try {
      if (healthServer) healthServer.close();
      client.destroy();
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await client.login(config.discordToken);
}

main().catch((err) => {
  console.error('[起動エラー]', err.message || err);
  process.exit(1);
});
