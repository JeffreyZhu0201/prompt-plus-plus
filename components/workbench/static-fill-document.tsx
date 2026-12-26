'use client';

import { useEffect } from 'react';

import { Block } from '@/components/workbench/block';
import type { PromptDetail } from '@/lib/workbench/types';
import { useWorkbenchStore } from '@/stores/workbench-store';

type StaticFillDocumentProps = {
  prompt: PromptDetail;
  userId: string;
};

/**
 * 首屏/异步编辑器 chunk 就绪前的轻量填写态（2026-12-22）：
 * 与 FillDocument 相同的视觉与草稿行为，但不引入自动尺寸组件，
 * 以把首屏 JS 保持在 ≤180KB gzip；异步 chunk 挂载后由 FillDocument/InlineEditor 接管。
 */
export function StaticFillDocument({ prompt, userId }: StaticFillDocumentProps) {
  const values = useWorkbenchStore((state) => state.drafts[prompt.id]);
  const ensureDraftLoaded = useWorkbenchStore((state) => state.ensureDraftLoaded);
  const setDraftValue = useWorkbenchStore((state) => state.setDraftValue);

  useEffect(() => {
    ensureDraftLoaded(prompt.id, userId);
  }, [prompt.id, userId, ensureDraftLoaded]);

  const draft = values ?? {};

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
        const value = Object.hasOwn(draft, block.key)
          ? (draft[block.key] ?? '')
          : (block.defaultValue ?? '');

        if (block.input === 'long') {
          return (
            <Block key={key} kind="long" blockId={key} className="blank-block">
              <label className="blank-block__label" htmlFor={`blank-${key}`}>
                {block.label}
              </label>
              <textarea
                id={`blank-${key}`}
                className="blank-block__input"

                rows={3}
                value={value}
                placeholder={block.hint || `填写${block.label}`}
                maxLength={block.maxLength}
                onChange={(event) =>
                  setDraftValue(prompt.id, userId, block.key, event.target.value)
                }
              />
            </Block>
          );
        }

        if (block.input === 'select') {
          return (
            <Block key={key} kind="select" blockId={key}>
              <select
                className="blank-inline blank-select"

                aria-label={block.label}
                value={value}
                onChange={(event) =>
                  setDraftValue(prompt.id, userId, block.key, event.target.value)
                }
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
            <input
              type="text"
              className="blank-inline blank-input"

              style={{
                width: Math.min(
                  320,
                  Math.max(
                    96,
                    (Math.max(Array.from(value).length, Array.from(block.label).length) + 2) * 14 +
                      24,
                  ),
                ),
              }}
              aria-label={block.label}
              placeholder={block.label}
              value={value}
              maxLength={block.maxLength}
              onChange={(event) => setDraftValue(prompt.id, userId, block.key, event.target.value)}
            />
          </Block>
        );
      })}
    </div>
  );
}
