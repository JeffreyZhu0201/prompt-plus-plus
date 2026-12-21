'use client';

import { MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import type { KeyboardEvent, MouseEvent } from 'react';

import {
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/ui/menu';
import { cn } from '@/lib/utils/cn';
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/workbench/format';
import type { PromptSummary } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type TemplateRowProps = {
  prompt: PromptSummary;
  selected: boolean;
  canEdit: boolean;
  tabStop: boolean;
  onSelect: (id: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>, id: string) => void;
  registerRef: (id: string, element: HTMLDivElement | null) => void;
};

/** 第 2 列列表行：44px，标题 + 标签 / 描述摘要 + 更新时间（PLAN §3.2 / §7.5）。 */
export function TemplateRow({
  prompt,
  selected,
  canEdit,
  tabStop,
  onSelect,
  onKeyDown,
  registerRef,
}: TemplateRowProps) {
  const openPromptDialog = useWorkbenchStore((state) => state.openPromptDialog);
  const tags = prompt.tags.slice(0, 2);
  const extraTags = prompt.tags.length - tags.length;

  function handleClick(event: MouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return;
    onSelect(prompt.id);
  }

  return (
    <div
      ref={(element) => registerRef(prompt.id, element)}
      className={cn('list-row template-row', selected && 'list-row--selected')}
      role="option"
      aria-selected={selected}
      tabIndex={tabStop ? 0 : -1}
      data-prompt-id={prompt.id}
      onClick={handleClick}
      onKeyDown={(event) => onKeyDown(event, prompt.id)}
    >
      <span className="template-row__head">
        <span className="list-row__title template-row__title">{prompt.title}</span>
        {tags.map((tag) => (
          <span key={tag} className="template-row__tag" title={`#${tag}`}>
            #{tag}
          </span>
        ))}
        {extraTags > 0 ? (
          <span
            className="template-row__tag template-row__tag--more"
            title={prompt.tags.join('、')}
          >
            +{extraTags}
          </span>
        ) : null}
      </span>
      <span className="list-row__meta template-row__meta">
        <span className="template-row__desc">{prompt.description || '—'}</span>
        <time
          className="template-row__time"
          dateTime={prompt.updatedAt ?? undefined}
          title={
            prompt.updatedAt ? `更新于 ${formatAbsoluteTime(prompt.updatedAt)}` : '更新时间未知'
          }
          suppressHydrationWarning
        >
          {formatRelativeTime(prompt.updatedAt)}
        </time>
      </span>

      {canEdit ? (
        <DropdownMenu>
          <DropdownTrigger asChild>
            <button
              type="button"
              className="row-menu-btn template-row__menu"
              aria-label={`${prompt.title} 的操作`}
              title="模板操作"
              tabIndex={selected ? 0 : -1}
              onClick={(event) => event.stopPropagation()}
            >
              <MoreHorizontal size={15} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </DropdownTrigger>
          <DropdownContent align="start">
            <DropdownItem
              icon={<Pencil size={14} strokeWidth={1.5} aria-hidden="true" />}
              onSelect={() => openPromptDialog({ type: 'edit', prompt })}
            >
              编辑信息
            </DropdownItem>
            <DropdownSeparator />
            <DropdownItem
              danger
              icon={<Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />}
              onSelect={() => openPromptDialog({ type: 'delete', prompt })}
            >
              删除模板
            </DropdownItem>
          </DropdownContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
