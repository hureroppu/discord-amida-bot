import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { LIMITS } from './constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(projectRoot, '.env') });

function parseBoolean(value, defaultValue) {
  if (value === undefined || value === '') return defaultValue;
  return String(value).toLowerCase() === 'true';
}

function parsePositiveInt(value, defaultValue) {
  const num = Number.parseInt(value, 10);
  return Number.isFinite(num) && num > 0 ? num : defaultValue;
}

export function loadConfig(env = process.env) {
  const rawDbPath = env.DATABASE_PATH || './data/amida.db';
  const databasePath = path.isAbsolute(rawDbPath)
    ? rawDbPath
    : path.resolve(projectRoot, rawDbPath);

  return {
    discordToken: (env.DISCORD_TOKEN || '').trim(),
    discordClientId: (env.DISCORD_CLIENT_ID || '').trim(),
    discordGuildId: (env.DISCORD_GUILD_ID || '').trim(),
    databasePath,
    maxAttempts: parsePositiveInt(env.AMIDA_MAX_ATTEMPTS, LIMITS.DEFAULT_MAX_ATTEMPTS),
    enableAnimationGif: parseBoolean(env.ENABLE_ANIMATION_GIF, true),
    autoRegisterCommands: parseBoolean(env.AUTO_REGISTER_COMMANDS, false),
    healthPort: env.PORT ? parsePositiveInt(env.PORT, 0) : 0,
    projectRoot,
  };
}

export function validateBotConfig(config) {
  const missing = [];
  if (!config.discordToken || config.discordToken === 'your_bot_token_here') {
    missing.push('DISCORD_TOKEN');
  }
  if (!config.discordClientId || config.discordClientId === 'your_client_id_here') {
    missing.push('DISCORD_CLIENT_ID');
  }
  if (missing.length > 0) {
    throw new Error(
      `環境変数が設定されていません: ${missing.join(', ')}\n` +
        `.env.example を .env にコピーして値を設定してください。`
    );
  }
}
