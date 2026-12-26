'use client';

import { useEffect } from 'react';

import { AutoSizeTextarea } from '@/components/workbench/auto-size-textarea';
import { Block } from '@/components/workbench/block';
import type { PromptBlock, PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type FillDocumentProps = {
  prompt: PromptDetail;
  userId: string;
};

function valueOfBlock(
  block: Extract<PromptBlock, { type: 'blank' }>,
  values: Record<string, string>,
): string {
  if (Object.prototype.hasOwnProperty.call(values, block.key)) return values[block.key] ?? '';
  return block.defaultValue ?? '';
}

/**
 * 填写态正文（PLAN §6.5 / 2026-12-22 优化）：
 * - 固定文本只读（serif 16/28，保留换行与空格）；
 * - `short` / `select` 空位在行内渲染，`long` 空位为块级 textarea；
 * - 2026-12-22：取消必填标记与校验（`required` 字段仅为数据兼容保留）；
 * - 短空位使用自动扩宽、到达上限后换行、自动增高的行内 textarea，不遮挡相邻文字；
 * - 同 key 空位共享一个值；值保存在 Zustand 草稿 + localStorage（`pp:draft:{promptId}:{userId}`）。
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
    return valueOfBlock(block, draft);
  }

  function changeValue(block: Extract<PromptBlock, { type: 'blank' }>, value: string) {
    setDraftValue(prompt.id, userId, block.key, value);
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
    <div className="editor-text editor-flow" data-auto-size-container>
      {prompt.blocks.map((block, index) => {
        const key = block.id ?? `${block.type}-${index}`;
        if (block.type === 'text') {
          return (
            <Block key={key} kind="text" blockId={key} className="editor-flow__text">
              {block.text}
            </Block>
          );
        }

        const value = valueOf(block);
        const describedBy = block.hint ? `${key}-hint` : undefined;

        if (block.input === 'long') {
          return (
            <Block key={key} kind="long" blockId={key} className="blank-block">
              <label className="blank-block__label" htmlFor={`blank-${key}`}>
                {block.label}
              </label>
              {block.hint ? (
                <span id={`${key}-hint`} className="blank-block__hint">
                  {block.hint}
                </span>
              ) : null}
              <AutoSizeTextarea
                mode="block"
                id={`blank-${key}`}
                className="blank-block__input blank-block__input--auto"
                value={value}
                placeholder={block.hint || `填写${block.label}`}
                ariaDescribedBy={describedBy}
                maxLength={block.maxLength}
                dataBlankKey={block.key}
                sizeOptions={{
                  charWidth: 9,
                  lineHeight: 24,
                  paddingX: 18,
                  paddingY: 18,
                  minWidth: 160,
                  minHeight: 68,
                  maxWidth: 640,
                }}
                onChange={(next) => changeValue(block, next)}
              />
            </Block>
          );
        }

        if (block.input === 'select') {
          return (
            <Block key={key} kind="select" blockId={key}>
              <select
                className="blank-inline blank-select"
                data-blank-key={block.key}
                aria-label={block.label}
                title={block.hint ?? block.label}
                value={value}
                onChange={(event) => changeValue(block, event.target.value)}
              >
                <option value="">{block.label}</option>
                {(block.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </Block>
          );
        }

        return (
          <Block key={key} kind="short" blockId={key}>
            <AutoSizeTextarea
              mode="inline"
              className="blank-inline blank-inline--auto"
              value={value}
              ariaLabel={block.label}
              title={block.hint ?? block.label}
              placeholder={block.label}
              maxLength={block.maxLength}
              dataBlankKey={block.key}
              sizeOptions={{
                charWidth: 14,
                lineHeight: 24,
                paddingX: 10,
                paddingY: 4,
                minWidth: 96,
                minHeight: 28,
                maxWidth: 520,
              }}
              onChange={(next) => changeValue(block, next)}
            />
          </Block>
        );
      })}
    </div>
  );
}

type FillDocumentReadOnlyProps = {
  blocks: PromptBlock[];
  values: Record<string, string>;
};

/**
 * 只读快照渲染（PLAN §3.4.5 / §6.5 预览态）：
 * 复用填写态版式；空位显示快照中保存的值，缺失显示灰色「（未填写）」；
 * 不可聚焦、不可编辑，不触发任何写请求。
 */
export function FillDocumentReadOnly({ blocks, values }: FillDocumentReadOnlyProps) {
  return (
    <div className="editor-text editor-flow editor-flow--readonly" data-auto-size-container>
      {blocks.map((block, index) => {
        const key = block.id ?? `${block.type}-${index}`;
        if (block.type === 'text') {
          return (
            <Block key={key} kind="text" blockId={key} className="editor-flow__text">
              {block.text}
            </Block>
          );
        }
        const value = valueOfBlock(block, values);
        const label = block.label;
        const empty = value.length === 0;

        if (block.input === 'long') {
          return (
            <Block
              key={key}
              kind="long"
              blockId={key}
              className="blank-block blank-block--readonly"
            >
              <span className="blank-block__label">{label}</span>
              <div className="blank-readonly blank-readonly--long">
                {empty ? <span className="blank-readonly__empty">（未填写）</span> : value}
              </div>
            </Block>
          );
        }

        return (
          <Block key={key} kind={block.input === 'select' ? 'select' : 'short'} blockId={key}>
            <span
              className="blank-readonly blank-readonly--inline"
              data-blank-key={block.key}
              aria-label={`${block.label}：${empty ? '未填写' : value}`}
              title={block.label}
            >
              {empty ? <span className="blank-readonly__empty">（未填写）</span> : value}
            </span>
          </Block>
        );
      })}
    </div>
  );
}
