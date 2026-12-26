import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

export type BlockKind = 'text' | 'short' | 'long' | 'select';

type BlockProps = {
  kind: BlockKind;
  /** 稳定的块锚点（block.id），供插入后聚焦与测试定位使用。 */
  blockId?: string;
  className?: string;
  children: ReactNode;
};

/**
 * 第 3 列所有内容块的公共类型（2026-12-26）：
 * 固定文字、单行空位、多行空位与下拉空位共用 `.block` 外壳与
 * `data-block-kind` / `data-block-id`，宽度随内容自适应并在容器内换行。
 */
export function Block({ kind, blockId, className, children }: BlockProps) {
  const Tag = kind === 'long' ? 'div' : 'span';
  return (
    <Tag
      className={cn('block', `block--${kind}`, className)}
      data-block-kind={kind}
      data-block-id={blockId}
    >
      {children}
    </Tag>
  );
}
