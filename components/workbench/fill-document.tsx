'use client';

import { useEffect } from 'react';

import { cn } from '@/lib/utils/cn';
import type { PromptBlock, PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type FillDocumentProps = {
  prompt: PromptDetail;
  userId: string;
};

/**
 * 填写态正文（M2 简化版，PLAN §6.5）：
 * - 固定文本只读（serif 16/28，保留换行与空格）；
 * - `short` / `select` 空位在行内渲染，`long` 空位为块级 textarea；
 * - 同 key 空位共享一个值；值保存在 Zustand 草稿 + localStorage（`pp:draft:{promptId}:{userId}`）。
 * M3 再接入自动保存、必填校验与 CodeMirror 编辑态。
 */
export function FillDocument({ prompt, userId }: FillDocumentProps) {
  const values = useWorkbenchStore((state) => state.drafts[prompt.id]);
  const ensureDraftLoaded = useWorkbenchStore((state) => state.ensureDraftLoaded);
  const setDraftValue = useWorkbenchStore((state) => state.setDraftValue);

  useEffect(() => {
    ensureDraftLoaded(prompt.id, userId);
  }, [prompt.id, userId, ensureDraftLoaded]);

  const draft = values ?? {};

  function valueOf(block: Extract<PromptBlock, { type: 'blank' }>): string {
    if (Object.prototype.hasOwnProperty.call(draft, block.key)) return draft[block.key] ?? '';
    return block.defaultValue ?? '';
  }

  function changeValue(block: Extract<PromptBlock, { type: 'blank' }>, value: string) {
    setDraftValue(prompt.id, userId, block.key, value);
  }

  function inlineWidth(block: Extract<PromptBlock, { type: 'blank' }>, value: string): string {
    const valueLen = Array.from(value).length;
    const labelLen = Array.from(block.label).length + (block.required ? 2 : 0);
    const chars = Math.max(6, Math.min(Math.max(valueLen, labelLen) + 2, 24));
    return `${Math.min(320, Math.max(96, chars * 14 + 24))}px`;
  }

  if (prompt.blocks.length === 0) {
    return (
      <div className="editor-text">
        {prompt.rawTemplate ? (
          <p className="editor-paragraph">{prompt.rawTemplate}</p>
        ) : (
          <p className="editor-paragraph editor-paragraph--muted">这个模板还没有正文。</p>
        )}
      </div>
    );
  }

  return (
    <div className="editor-text editor-flow">
      {prompt.blocks.map((block, index) => {
        const key = block.id ?? `${block.type}-${index}`;
        if (block.type === 'text') {
          return (
            <span key={key} className="editor-flow__text">
              {block.text}
            </span>
          );
        }

        const value = valueOf(block);
        const requiredLabel = `${block.label}${block.required ? ' *' : ''}`;
        const describedBy = block.hint ? `${key}-hint` : undefined;

        if (block.input === 'long') {
          return (
            <div key={key} className="blank-block" data-blank-key={block.key}>
              <label className="blank-block__label" htmlFor={`blank-${key}`}>
                {requiredLabel}
              </label>
              {block.hint ? (
                <span id={`${key}-hint`} className="blank-block__hint">
                  {block.hint}
                </span>
              ) : null}
              <textarea
                id={`blank-${key}`}
                className="blank-block__input"
                rows={3}
                value={value}
                placeholder={block.hint || `填写${block.label}`}
                aria-describedby={describedBy}
                aria-required={block.required}
                maxLength={block.maxLength}
                onChange={(event) => changeValue(block, event.target.value)}
              />
            </div>
          );
        }

        if (block.input === 'select') {
          return (
            <select
              key={key}
              className="blank-inline blank-select"
              aria-label={requiredLabel}
              aria-required={block.required}
              title={block.hint ?? block.label}
              value={value}
              onChange={(event) => changeValue(block, event.target.value)}
            >
              <option value="">{requiredLabel}</option>
              {(block.options ?? []).map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          );
        }

        return (
          <input
            key={key}
            type="text"
            className={cn('blank-inline', 'blank-input')}
            style={{ width: inlineWidth(block, value) }}
            aria-label={requiredLabel}
            aria-required={block.required}
            aria-describedby={describedBy}
            title={block.hint ?? block.label}
            placeholder={requiredLabel}
            value={value}
            maxLength={block.maxLength}
            onChange={(event) => changeValue(block, event.target.value)}
          />
        );
      })}
    </div>
  );
}
