'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { BlankInput } from '@/lib/workbench/types';

/**
 * 空位元数据浮层（PLAN §3.4.4）：
 * 点击源码中的 `{{key}}` token 打开，编辑 label / hint / 必填 / 输入类型 / 下拉选项。
 * 同一 key 共享元数据；改动随模板自动保存（600ms 防抖）。
 */

export type BlankPopoverMeta = {
  label: string;
  hint?: string;
  input: BlankInput;
  required: boolean;
  options?: string[];
};

export type BlankPopoverProps = {
  open: boolean;
  anchor: { top: number; left: number };
  keyName: string;
  meta: BlankPopoverMeta;
  onChange: (patch: Partial<BlankPopoverMeta>) => void;
  onClose: () => void;
};

function parseOptions(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[\n,，]/)
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => Array.from(item).slice(0, 40).join('')),
    ),
  ).slice(0, 20);
}

export function BlankPopover({
  open,
  anchor,
  keyName,
  meta,
  onChange,
  onClose,
}: BlankPopoverProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const [optionsText, setOptionsText] = useState(() => (meta.options ?? []).join('\n'));

  // 打开时把焦点移入浮层，关闭时还给触发元素（键盘可达）
  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      const previous = previousFocusRef.current;
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus();
    };
  }, [open]);

  useEffect(() => {
    setOptionsText((meta.options ?? []).join('\n'));
    // 仅在切换 key 时同步选项文本，避免输入过程中被重新格式化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyName, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      className="blank-popover"
      role="dialog"
      aria-label={`编辑空位 ${keyName}`}
      style={{ top: anchor.top, left: anchor.left }}
    >
      <div className="blank-popover__head">
        <span className="blank-popover__key">{`{{${keyName}}}`}</span>
        <button
          type="button"
          className="icon-btn blank-popover__close"
          aria-label="关闭空位元数据"
          onClick={onClose}
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <label className="field">
        <span className="field__label">名称</span>
        <input
          type="text"
          className="field__input"
          value={meta.label}
          maxLength={24}
          placeholder={keyName}
          onChange={(event) =>
            onChange({ label: Array.from(event.target.value).slice(0, 24).join('') })
          }
        />
      </label>
      <label className="field">
        <span className="field__label">提示（hint）</span>
        <input
          type="text"
          className="field__input"
          value={meta.hint ?? ''}
          maxLength={80}
          placeholder="填写时显示的辅助说明"
          onChange={(event) =>
            onChange({ hint: Array.from(event.target.value).slice(0, 80).join('') })
          }
        />
      </label>
      <div className="blank-popover__row">
        <label className="field field--grow">
          <span className="field__label">输入类型</span>
          <select
            className="field__select"
            value={meta.input}
            onChange={(event) => onChange({ input: event.target.value as BlankInput })}
          >
            <option value="short">单行文本（short）</option>
            <option value="long">多行文本（long）</option>
            <option value="select">下拉选择（select）</option>
          </select>
        </label>
        <label className="blank-popover__check">
          <input
            type="checkbox"
            checked={meta.required}
            onChange={(event) => onChange({ required: event.target.checked })}
          />
          <span>必填</span>
        </label>
      </div>
      {meta.input === 'select' ? (
        <label className="field">
          <span className="field__label">选项（每行一个，最多 20 项）</span>
          <textarea
            className="field__textarea"
            rows={3}
            value={optionsText}
            onChange={(event) => {
              setOptionsText(event.target.value);
              onChange({ options: parseOptions(event.target.value) });
            }}
          />
        </label>
      ) : null}
      <p className="blank-popover__note">同一 key 共享元数据；修改后自动保存。</p>
    </div>
  );
}
