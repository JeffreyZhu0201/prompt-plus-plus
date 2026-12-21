/**
 * `{{key}}` token 扫描（与 lib/prompt/blocks.ts 的 parse 规则一致）：
 * - `\{{` 为转义字面量，不产生 token；
 * - token 为 `{{key}}`，key 满足 `^[a-zA-Z][a-zA-Z0-9_-]{1,23}$`。
 *
 * 供 CodeMirror 高亮、点击命中与 UI 提示复用；不依赖 DOM。
 */

export type BlankToken = { from: number; to: number; key: string };

const KEY_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{1,23}$/;

export function findBlankTokens(text: string): BlankToken[] {
  const tokens: BlankToken[] = [];
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (char === '\\') {
      const next = text[index + 1];
      if (next === '\\') {
        index += 2;
        continue;
      }
      if (next === '{' && text[index + 2] === '{') {
        index += 3;
        continue;
      }
      index += 1;
      continue;
    }

    if (char === '{' && text[index + 1] === '{') {
      const close = text.indexOf('}}', index + 2);
      if (close !== -1) {
        const key = text.slice(index + 2, close);
        if (KEY_PATTERN.test(key)) {
          tokens.push({ from: index, to: close + 2, key });
          index = close + 2;
          continue;
        }
      }
      index += 2;
      continue;
    }

    index += 1;
  }

  return tokens;
}

export function tokenAt(tokens: BlankToken[], position: number): BlankToken | null {
  for (const token of tokens) {
    if (position >= token.from && position < token.to) return token;
  }
  return null;
}
