import { ApiError } from './error';

/**
 * Cursor 分页（PLAN §5.1）：`base64url(排序值|_id)`。
 *
 * 默认按 `updatedAt` 倒序；也支持 createdAt / title / copyCount。
 * 用 base64url 避免 URL 中的 `+` `/` 需要二次编码。
 */
export type Cursor = { value: string; id: string };

export function encodeCursor(value: string, id: string): string {
  return Buffer.from(`${value}|${id}`, 'utf8').toString('base64url');
}

export function decodeCursor(cursor: string): Cursor {
  let decoded: string;
  try {
    decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  } catch {
    throw new ApiError(400, 'VALIDATION_FAILED', 'cursor 无效', {
      fields: { cursor: 'cursor 无效' },
    });
  }
  const index = decoded.lastIndexOf('|');
  if (index <= 0 || index === decoded.length - 1) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'cursor 无效', {
      fields: { cursor: 'cursor 无效' },
    });
  }
  return { value: decoded.slice(0, index), id: decoded.slice(index + 1) };
}
