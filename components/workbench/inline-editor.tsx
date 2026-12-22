'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { AutoSizeTextarea } from '@/components/workbench/auto-size-textarea';
import {
  BlankSettingsPanel,
  type BlankSettingsMeta,
  type BlankSettingsPatch,
} from '@/components/workbench/blank-settings-panel';
import { LIMITS } from '@/lib/limits';
import type { PromptBlock } from '@/lib/workbench/types';

type InlineEditorProps = {
  blocks: PromptBlock[];
  values: Record<string, string>;
  editableText?: boolean;
  showBlankMenu?: boolean;
  onTextChange?: (blockId: string, text: string) => void;
  onBlankMetaChange?: (key: string, patch: BlankSettingsPatch) => void;
  onValueChange: (key: string, value: string) => void;
  /** 失焦/回车/退出编辑时的立即保存（防抖保存之外）。 */
  onFlush?: () => void;
  ariaLabel?: string;
};

function valueOfBlock(
  block: Extract<PromptBlock, { type: 'blank' }>,
  values: Record<string, string>,
): string {
  if (Object.prototype.hasOwnProperty.call(values, block.key)) return values[block.key] ?? '';
  return block.defaultValue ?? '';
}

function metaOfBlock(block: Extract<PromptBlock, { type: 'blank' }>): BlankSettingsMeta {
  return {
    label: block.label,
    hint: block.hint,
    input: block.input,
    options: block.options,
  };
}

/**
 * 行内编辑视图（2026-12-22 优化 / 需求 5、6）：
 * - 与填写态相同的版式（固定文本 + 空位），不再用源码大文本框；
 * - 固定文字显示下划实线，点击/回车就地出现自动扩宽的编辑框；
 *   失焦、回车（Shift+Enter 换行）或 600ms 防抖自动保存；Esc 撤销本次文字改动；
 * - 空位保持可填写；右侧「⋯」按钮打开设置面板（名称 / 提示 / 输入类型，无必填项）；
 * - 空位输入与文字编辑框均在文档流中自动扩宽/换行/增高，不遮挡相邻文字。
 */
export function InlineEditor({
  blocks,
  values,
  editableText = true,
  showBlankMenu = false,
  onTextChange,
  onBlankMetaChange,
  onValueChange,
  onFlush,
  ariaLabel = '行内编辑器',
}: InlineEditorProps) {
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const activeOriginalRef = useRef<{ id: string; text: string } | null>(null);
  const [menu, setMenu] = useState<{
    key: string;
    top: number;
    left: number;
  } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  // 切模板/外部块被删除时关闭就地编辑与菜单
  useEffect(() => {
    if (activeTextId && !blocks.some((block) => block.id === activeTextId)) {
      setActiveTextId(null);
      activeOriginalRef.current = null;
    }
    if (menu && !blocks.some((block) => block.type === 'blank' && block.key === menu.key)) {
      setMenu(null);
    }
  }, [blocks, activeTextId, menu]);

  function activateText(blockId: string, text: string) {
    if (!editableText || !onTextChange) return;
    activeOriginalRef.current = { id: blockId, text };
    setActiveTextId(blockId);
  }

  function closeTextEditor(flush: boolean) {
    setActiveTextId(null);
    activeOriginalRef.current = null;
    if (flush) onFlush?.();
  }

  function handleTextKeyDown(event: KeyboardEvent<HTMLTextAreaElement>, blockId: string) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      closeTextEditor(true);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const original = activeOriginalRef.current;
      if (original && original.id === blockId) onTextChange?.(blockId, original.text);
      closeTextEditor(true);
    }
  }

  function openMenu(key: string, button: HTMLButtonElement) {
    menuButtonRef.current = button;
    const rect = button.getBoundingClientRect();
    const panelWidth = 264;
    const panelHeight = 268;
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 768;
    const left = Math.max(8, Math.min(rect.left, Math.max(8, viewportWidth - panelWidth - 8)));
    const fitsBelow = rect.bottom + 6 + panelHeight <= viewportHeight;
    const top = fitsBelow ? rect.bottom + 6 : Math.max(8, rect.top - panelHeight - 6);
    setMenu({ key, top, left });
  }

  function closeMenu() {
    setMenu(null);
    const trigger = menuButtonRef.current;
    if (trigger && document.contains(trigger)) trigger.focus();
  }

  const menuBlock = menu
    ? blocks.find(
        (block): block is Extract<PromptBlock, { type: 'blank' }> =>
          block.type === 'blank' && block.key === menu.key,
      )
    : null;

  return (
    <div
      className="editor-text editor-flow inline-editor"
      data-testid="inline-editor"
      aria-label={ariaLabel}
    >
      {blocks.map((block, index) => {
        const domKey = block.id ?? `${block.type}-${index}`;
        if (block.type === 'text') {
          const blockId = block.id ?? domKey;
          if (!editableText || !onTextChange) {
            return (
              <span key={domKey} className="editor-flow__text">
                {block.text}
              </span>
            );
          }
          if (activeTextId === blockId) {
            return (
              <AutoSizeTextarea
                key={domKey}
                mode="inline"
                className="editor-inline-input"
                value={block.text}
                autoFocus
                ariaLabel="编辑固定文字"
                sizeOptions={{
                  charWidth: 16,
                  lineHeight: 28,
                  paddingX: 6,
                  paddingY: 4,
                  minWidth: 40,
                  minHeight: 28,
                  maxWidth: 520,
                }}
                onChange={(value) => onTextChange(blockId, value)}
                onBlur={() => closeTextEditor(true)}
                onKeyDown={(event) => handleTextKeyDown(event, blockId)}
              />
            );
          }
          return (
            <span
              key={domKey}
              className="editor-flow__text editor-text-editable"
              role="button"
              tabIndex={0}
              aria-label={`编辑固定文字：${block.text.slice(0, 24) || '空'}`}
              onClick={() => activateText(blockId, block.text)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  activateText(blockId, block.text);
                }
              }}
            >
              {block.text.length > 0 ? block.text : '\u00a0'}
            </span>
          );
        }

        const value = valueOfBlock(block, values);
        const blankDomId = `blank-${domKey}`;
        const hintId = block.hint ? `${domKey}-hint` : undefined;
        const menuButton =
          showBlankMenu && onBlankMetaChange ? (
            <button
              type="button"
              className="blank-menu-btn"
              aria-label={`${block.label} 空位设置`}
              title="空位设置（名称 / 提示 / 输入类型）"
              aria-haspopup="dialog"
              aria-expanded={menu?.key === block.key}
              onClick={(event) => {
                event.stopPropagation();
                if (menu?.key === block.key) setMenu(null);
                else openMenu(block.key, event.currentTarget);
              }}
            >
              <span aria-hidden="true">⋯</span>
            </button>
          ) : null;

        if (block.input === 'long') {
          return (
            <div
              key={domKey}
              className="blank-block blank-block--inline-edit"
              data-blank-block={block.key}
            >
              <div className="blank-block__head">
                <label className="blank-block__label" htmlFor={blankDomId}>
                  {block.label}
                </label>
                {menuButton}
              </div>
              {block.hint ? (
                <span id={hintId} className="blank-block__hint">
                  {block.hint}
                </span>
              ) : null}
              <AutoSizeTextarea
                mode="block"
                id={blankDomId}
                className="blank-block__input blank-block__input--auto"
                value={value}
                placeholder={block.hint || `填写${block.label}`}
                ariaDescribedBy={hintId}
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
                onChange={(next) => onValueChange(block.key, next)}
              />
            </div>
          );
        }

        if (block.input === 'select') {
          return (
            <span key={domKey} className="blank-inline-wrap">
              <select
                id={blankDomId}
                className="blank-inline blank-select"
                data-blank-key={block.key}
                aria-label={block.label}
                title={block.hint ?? block.label}
                value={value}
                onChange={(event) => onValueChange(block.key, event.target.value)}
              >
                <option value="">{block.label}</option>
                {(block.options ?? []).map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
              {menuButton}
            </span>
          );
        }

        return (
          <span key={domKey} className="blank-inline-wrap">
            <AutoSizeTextarea
              id={blankDomId}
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
              onChange={(next) => onValueChange(block.key, next)}
            />
            {menuButton}
          </span>
        );
      })}

      {menu && menuBlock && onBlankMetaChange ? (
        <BlankSettingsPanel
          keyName={menu.key}
          meta={metaOfBlock(menuBlock)}
          anchor={{ top: menu.top, left: menu.left }}
          onChange={(patch) => onBlankMetaChange(menu.key, patch)}
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}

export const INLINE_EDITOR_LIMITS = { blankLabel: LIMITS.blankLabel } as const;
