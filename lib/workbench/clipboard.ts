/**
 * 剪贴板写入（PLAN §3.5.4）：
 * - 非安全上下文（HTTP 局域网）直接走兜底弹层；
 * - API 不可用或被拒绝返回原因，由调用方打开手动复制弹层；
 * - 不使用任何网络请求。
 */

export type ClipboardFailureReason = 'insecure' | 'unavailable' | 'denied';

export type ClipboardWriteResult = { ok: true } | { ok: false; reason: ClipboardFailureReason };

export type ClipboardEnvironment = {
  isSecureContext?: boolean;
  clipboard?: { writeText?: (text: string) => Promise<void> };
};

export async function writeClipboardText(
  text: string,
  env: ClipboardEnvironment = {},
): Promise<ClipboardWriteResult> {
  const isSecureContext =
    env.isSecureContext ?? (typeof window !== 'undefined' ? window.isSecureContext : undefined);
  if (isSecureContext === false) return { ok: false, reason: 'insecure' };

  const clipboard =
    env.clipboard ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { clipboard?: Clipboard }).clipboard
      : undefined);

  if (!clipboard || typeof clipboard.writeText !== 'function') {
    return { ok: false, reason: 'unavailable' };
  }

  try {
    await clipboard.writeText(text);
    return { ok: true };
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      return { ok: false, reason: 'denied' };
    }
    return { ok: false, reason: 'denied' };
  }
}

export function clipboardFailureMessage(reason: ClipboardFailureReason): string {
  if (reason === 'insecure') return '当前页面非 HTTPS，请手动复制';
  if (reason === 'unavailable') return '当前浏览器不支持自动复制，请手动复制';
  return '浏览器拒绝了自动复制，请手动复制';
}
