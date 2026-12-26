'use client';

import { Plus, TextCursorInput, Type } from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { AutoSizeTextarea } from '@/components/workbench/auto-size-textarea';
import { Block } from '@/components/workbench/block';
import {
  BlankSettingsPanel,
  type BlankSettingsMeta,
  type BlankSettingsPatch,
} from '@/components/workbench/blank-settings-panel';
import { DropdownContent, DropdownItem, DropdownMenu, DropdownTrigger } from '@/components/ui/menu';
import { LIMITS } from '@/lib/limits';
import type { InsertAnchor, InsertBlockKind } from '@/lib/workbench/block-ops';
import type { PromptBlock } from '@/lib/workbench/types';

type InlineEditorProps = {
  blocks: PromptBlock[];
  values: Record<string, string>;
  editableText?: boolean;
  showBlankMenu?: boolean;
  onTextChange?: (blockId: string, text: string) => void;
  onBlankMetaChange?: (key: string, patch: BlankSettingsPatch) => void;
  onValueChange: (key: string, value: string) => void;
  /** 编辑模式下的块间「＋」：返回新块 id（受限或只读时返回 null）。 */
  onInsertBlock?: (anchor: InsertAnchor, kind: InsertBlockKind) => string | null;
  /** 新建的文字块未填写就失焦/取消时移除，避免留下空块。 */
  onRemoveBlock?: (blockId: string) => void;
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

function blockSummary(block: PromptBlock): string {
  if (block.type === 'text') {
    const trimmed = block.text.replace(/\s+/g, ' ').trim();
    if (!trimmed) return '空文字块';
    return `“${trimmed.slice(0, 12)}${trimmed.length > 12 ? '…' : ''}”`;
  }
  return `“${block.label || block.key}”`;
}

function insertBoundaryLabel(blocks: PromptBlock[], atIndex: number): string {
  if (blocks.length === 0) return '插入第一个新块';
  if (atIndex <= 0) return `在${blockSummary(blocks[0])}前插入新块`;
  if (atIndex >= blocks.length) return `在${blockSummary(blocks[blocks.length - 1])}后插入新块`;
  return `在${blockSummary(blocks[atIndex - 1])}与${blockSummary(blocks[atIndex])}之间插入新块`;
}

/**
 * 行内编辑视图（2026-12-22 优化 / 2026-12-26 公共 block 与块间插入）：
 * - 与填写态相同的版式（固定文本 + 空位），不再用源码大文本框；
 * - 所有块都包在公共 `Block` 中，并共用 `.block` 样式；
 * - 块间「＋」（每块前后各有一个边界按钮）可插入文字块或空位，新块立即聚焦；
 * - 固定文字显示下划实线，点击/回车就地出现与触发元素等宽等高的编辑框，
 *   失焦、回车（Shift+Enter 换行）或 600ms 防抖自动保存；Esc 撤销本次文字改动；
 * - 空位保持可填写；右侧「⋯」按钮打开设置面板（名称 / 提示 / 输入类型，无必填项）；
 * - 行内输入与文字编辑框均在文档流中自动扩宽/换行/增高，不遮挡相邻文字。
 */
export function InlineEditor({
  blocks,
  values,
  editableText = true,
  showBlankMenu = false,
  onTextChange,
  onBlankMetaChange,
  onValueChange,
  onInsertBlock,
  onRemoveBlock,
  onFlush,
  ariaLabel = '行内编辑器',
}: InlineEditorProps) {
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const [initialSize, setInitialSize] = useState<{ width?: number; height?: number } | null>(null);
  const [focusBlockId, setFocusBlockId] = useState<string | null>(null);
  const activeOriginalRef = useRef<{ id: string; text: string } | null>(null);
  const skipFocusReturnRef = useRef(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<{
    key: string;
    top: number;
    left: number;
  } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  // 切模板/外部块被删除时关闭就地编辑与菜单
  useEffect(() => {
    if (
      activeTextId &&
      !blocks.some((block, index) => (block.id ?? `${block.type}-${index}`) === activeTextId)
    ) {
      setActiveTextId(null);
      setInitialSize(null);
      activeOriginalRef.current = null;
    }
    if (menu && !blocks.some((block) => block.type === 'blank' && block.key === menu.key)) {
      setMenu(null);
    }
  }, [blocks, activeTextId, menu]);

  // 插入空位后聚焦其输入控件（不滚动页面，减少画面抖动）
  useEffect(() => {
    if (!focusBlockId) return;
    const root = rootRef.current;
    if (!root) return;
    const target = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]')).find(
      (element) => element.getAttribute('data-block-id') === focusBlockId,
    );
    const field = target?.querySelector<HTMLElement>('textarea, select, input');
    field?.focus({ preventScroll: true });
    setFocusBlockId(null);
  }, [focusBlockId, blocks]);

  function activateText(blockId: string, text: string, trigger?: HTMLElement | null) {
    if (!editableText || !onTextChange) return;
    activeOriginalRef.current = { id: blockId, text };
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      setInitialSize(rect.width > 0 ? { width: Math.ceil(rect.width) } : null);
    } else {
      setInitialSize(null);
    }
    setActiveTextId(blockId);
  }

  function closeTextEditor(flush: boolean) {
    setActiveTextId(null);
    setInitialSize(null);
    activeOriginalRef.current = null;
    if (flush) onFlush?.();
  }

  function removeEmptyText(blockId: string, block: PromptBlock) {
    if (block.type === 'text' && block.text.length === 0) onRemoveBlock?.(blockId);
  }

  function handleTextKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>,
    blockId: string,
    block: PromptBlock,
  ) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      removeEmptyText(blockId, block);
      closeTextEditor(true);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      const original = activeOriginalRef.current;
      if (original && original.id === blockId) {
        onTextChange?.(blockId, original.text);
        if (original.text.length === 0) onRemoveBlock?.(blockId);
      }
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

  function handleInsert(anchor: InsertAnchor, kind: InsertBlockKind) {
    if (!onInsertBlock) return;
    const id = onInsertBlock(anchor, kind);
    if (!id) return;
    skipFocusReturnRef.current = true;
    if (kind === 'text') {
      activeOriginalRef.current = { id, text: '' };
      setInitialSize(null);
      setActiveTextId(id);
    } else {
      setFocusBlockId(id);
    }
  }

  function renderInsertBoundary(atIndex: number) {
    if (!editableText || !onInsertBlock) return null;
    const anchor: InsertAnchor = {
      prevId: atIndex > 0 ? (blocks[atIndex - 1]?.id ?? null) : null,
      nextId: atIndex < blocks.length ? (blocks[atIndex]?.id ?? null) : null,
    };
    const label = insertBoundaryLabel(blocks, atIndex);
    return (
      <DropdownMenu key={`insert-${atIndex}`}>
        <DropdownTrigger asChild>
          <button type="button" className="block-insert" aria-label={label} title="插入新块">
            <Plus size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </DropdownTrigger>
        <DropdownContent
          align="start"
          side="bottom"
          onCloseAutoFocus={(event) => {
            if (skipFocusReturnRef.current) {
              skipFocusReturnRef.current = false;
              event.preventDefault();
            }
          }}
        >
          <DropdownItem
            icon={<Type size={14} strokeWidth={1.5} aria-hidden="true" />}
            onSelect={() => handleInsert(anchor, 'text')}
          >
            文字块
          </DropdownItem>
          <DropdownItem
            icon={<TextCursorInput size={14} strokeWidth={1.5} aria-hidden="true" />}
            onSelect={() => handleInsert(anchor, 'blank')}
          >
            空位
          </DropdownItem>
        </DropdownContent>
      </DropdownMenu>
    );
  }

  const menuBlock = menu
    ? blocks.find(
        (block): block is Extract<PromptBlock, { type: 'blank' }> =>
          block.type === 'blank' && block.key === menu.key,
      )
    : null;

  return (
    <div
      ref={rootRef}
      className="editor-text editor-flow inline-editor"
      data-testid="inline-editor"
      data-auto-size-container
      aria-label={ariaLabel}
    >
      {blocks.map((block, index) => {
        const domKey = block.id ?? `${block.type}-${index}`;
        const blockId = block.id ?? domKey;

        if (block.type === 'text') {
          const isActive = activeTextId === blockId;
          return (
            <Fragment key={domKey}>
              {renderInsertBoundary(index)}
              {!editableText || !onTextChange ? (
                <Block kind="text" blockId={blockId} className="editor-flow__text">
                  {block.text}
                </Block>
              ) : isActive ? (
                <Block kind="text" blockId={blockId}>
                  <AutoSizeTextarea
                    mode="inline"
                    className="editor-inline-input"
                    value={block.text}
                    placeholder="输入固定文字…"
                    autoFocus
                    ariaLabel="编辑固定文字"
                    sizeOptions={{
                      charWidth: 16,
                      lineHeight: 28,
                      paddingX: 4,
                      paddingY: 0,
                      minWidth: 40,
                      maxWidth: 520,
                    }}
                    initialSize={initialSize}
                    onChange={(value) => onTextChange(blockId, value)}
                    onBlur={() => {
                      removeEmptyText(blockId, block);
                      closeTextEditor(true);
                    }}
                    onKeyDown={(event) => handleTextKeyDown(event, blockId, block)}
                  />
                </Block>
              ) : (
                <Block kind="text" blockId={blockId}>
                  <span
                    className="editor-flow__text editor-text-editable"
                    role="button"
                    tabIndex={0}
                    aria-label={`编辑固定文字：${block.text.slice(0, 24) || '空'}`}
                    onClick={(event) => activateText(blockId, block.text, event.currentTarget)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        activateText(blockId, block.text, event.currentTarget);
                      }
                    }}
                  >
                    {block.text.length > 0 ? block.text : '\u00a0'}
                  </span>
                </Block>
              )}
            </Fragment>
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
            <Fragment key={domKey}>
              {renderInsertBoundary(index)}
              <Block kind="long" blockId={blockId} className="blank-block blank-block--inline-edit">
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
              </Block>
            </Fragment>
          );
        }

        if (block.input === 'select') {
          return (
            <Fragment key={domKey}>
              {renderInsertBoundary(index)}
              <Block kind="select" blockId={blockId}>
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
              </Block>
            </Fragment>
          );
        }

        return (
          <Fragment key={domKey}>
            {renderInsertBoundary(index)}
            <Block kind="short" blockId={blockId}>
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
            </Block>
          </Fragment>
        );
      })}

      {renderInsertBoundary(blocks.length)}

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
