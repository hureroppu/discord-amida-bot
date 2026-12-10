import fs from 'node:fs';
import { GlobalFonts } from '@napi-rs/canvas';

let initialized = false;
let resolvedRegularFamily = 'sans-serif';
let resolvedBoldFamily = 'sans-serif';

const REGULAR_CANDIDATES = [
  // Windows 日本語フォント
  'C:/Windows/Fonts/meiryo.ttc',
  'C:/Windows/Fonts/BIZ-UDGothicR.ttc',
  'C:/Windows/Fonts/YuGothM.ttc',
  'C:/Windows/Fonts/YuGothR.ttc',
  'C:/Windows/Fonts/msgothic.ttc',
  'C:/Windows/Fonts/NotoSansJP-VF.ttf',
  // macOS
  '/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc',
  '/Library/Fonts/Arial Unicode.ttf',
  // Linux
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/fonts-japanese-gothic.ttf',
];

const BOLD_CANDIDATES = [
  // Windows 日本語フォント（太字）
  'C:/Windows/Fonts/meiryob.ttc',
  'C:/Windows/Fonts/BIZ-UDGothicB.ttc',
  'C:/Windows/Fonts/YuGothB.ttc',
  'C:/Windows/Fonts/meiryo.ttc',
  'C:/Windows/Fonts/NotoSansJP-VF.ttf',
  // macOS
  '/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc',
  // Linux
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc',
];

const EMOJI_CANDIDATES = [
  'C:/Windows/Fonts/seguiemj.ttf',
  '/System/Library/Fonts/Apple Color Emoji.ttc',
  '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
];

function registerFirstAvailable(candidates, alias) {
  for (const fontPath of candidates) {
    try {
      if (fs.existsSync(fontPath)) {
        const registered = GlobalFonts.registerFromPath(fontPath, alias);
        if (registered) {
          return alias;
        }
      }
    } catch {
      // 次の候補へフォールバック
    }
  }
  return null;
}

/**
 * 日本語描画用フォントを1回だけ登録し、Canvas で使用するフォントファミリー名を返す。
 */
export function ensureJapaneseFonts() {
  if (!initialized) {
    const reg = registerFirstAvailable(REGULAR_CANDIDATES, 'AmidaJPRegular');
    const bold = registerFirstAvailable(BOLD_CANDIDATES, 'AmidaJPBold');
    const emoji = registerFirstAvailable(EMOJI_CANDIDATES, 'AmidaEmoji');

    const emojiSuffix = emoji ? `, "${emoji}"` : '';
    resolvedRegularFamily = reg
      ? `"${reg}"${emojiSuffix}, "Meiryo", "Yu Gothic", sans-serif`
      : `"Meiryo", "Yu Gothic", sans-serif`;
    resolvedBoldFamily = bold
      ? `"${bold}"${emojiSuffix}, "${reg || 'Meiryo'}", "Yu Gothic", sans-serif`
      : resolvedRegularFamily;

    initialized = true;
  }

  return {
    regular: resolvedRegularFamily,
    bold: resolvedBoldFamily,
  };
}
