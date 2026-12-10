export const EVENT_STATUS = Object.freeze({
  CREATING: 'creating',
  RECRUITING: 'recruiting',
  CLOSED: 'closed',
  DRAWING: 'drawing',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
});

export const EVENT_STATUS_LABELS = Object.freeze({
  [EVENT_STATUS.CREATING]: '作成中',
  [EVENT_STATUS.RECRUITING]: '参加者募集中',
  [EVENT_STATUS.CLOSED]: '参加締め切り済み',
  [EVENT_STATUS.DRAWING]: '抽選中',
  [EVENT_STATUS.COMPLETED]: '抽選完了',
  [EVENT_STATUS.CANCELLED]: 'キャンセル済み',
});

export const PARTICIPANT_STATUS = Object.freeze({
  JOINED: 'joined',
  CANCELLED: 'cancelled',
});

export const PRIVACY_MODE = Object.freeze({
  PUBLIC: 'public',
  DM: 'dm',
});

export const BUTTON_ACTION = Object.freeze({
  JOIN: 'join',
  ADD_NOTE: 'add_note',
  LEAVE: 'leave',
  CLOSE: 'close',
  DRAW: 'draw',
  RESET: 'reset',
  CANCEL: 'cancel',
  NEW_EVENT: 'new_event',
});

export const MODAL_PREFIX = 'amida_modal:new_event';
export const JOIN_MODAL_PREFIX = 'amida_modal:join';
export const ADD_NOTE_MODAL_PREFIX = 'amida_modal:add_note';
export const BUTTON_PREFIX = 'amida';

export const LIMITS = Object.freeze({
  MIN_PARTICIPANTS: 2,
  MAX_PARTICIPANTS_HARD_LIMIT: 50,
  EVENT_NAME_MAX_LENGTH: 80,
  DISPLAY_NAME_MAX_LENGTH: 32,
  PARTICIPANT_NOTE_ADDITION_MAX_LENGTH: 150,
  PARTICIPANT_NOTE_MAX_LENGTH: 300,
  DEFAULT_MAX_ATTEMPTS: 500,
});

export const EMBED_COLORS = Object.freeze({
  [EVENT_STATUS.CREATING]: 0x95a5a6,
  [EVENT_STATUS.RECRUITING]: 0xe91e63,
  [EVENT_STATUS.CLOSED]: 0xf39c12,
  [EVENT_STATUS.DRAWING]: 0x9b59b6,
  [EVENT_STATUS.COMPLETED]: 0x2ecc71,
  [EVENT_STATUS.CANCELLED]: 0x7f8c8d,
});

/**
 * CustomId を組み立てる: amida:<action>:<eventId>
 */
export function buildButtonCustomId(action, eventId) {
  return `${BUTTON_PREFIX}:${action}:${eventId}`;
}

/**
 * CustomId をパースする
 */
export function parseButtonCustomId(customId) {
  if (typeof customId !== 'string') return null;
  const parts = customId.split(':');
  if (parts.length !== 3 || parts[0] !== BUTTON_PREFIX) return null;
  const [, action, eventId] = parts;
  if (!Object.values(BUTTON_ACTION).includes(action) || !eventId) return null;
  return { action, eventId };
}
