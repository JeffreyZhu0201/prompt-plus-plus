'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils/cn';
import { LIMITS } from '@/lib/limits';
import type { BlankInput } from '@/lib/workbench/types';

export type BlankSettingsMeta = {
  label: string;
  hint?: string;
  input: BlankInput;
  options?: string[];
};

export type BlankSettingsPatch = Partial<{
  label: string;
  hint: string;
  input: BlankInput;
  options: string[];
}>;

type BlankSettingsPanelProps = {
  keyName: string;
  meta: BlankSettingsMeta;
  anchor: { top: number; left: number };
  onChange: (patch: BlankSettingsPatch) => void;
  onClose: () => void;
};

const INPUT_LABELS: Record<BlankInput, string> = {
  short: '单行',
  long: '多行',
  select: '下拉',
};

function parseOptions(text: string): string[] {
  const result: string[] = [];
  for (const line of text.split(/\n|[,，]/)) {
    const value = Array.from(line.trim()).slice(0, 40).join('');
    if (value && !result.includes(value)) result.push(value);
    if (result.length >= LIMITS.blankOptions) break;
  }
  return result;
}

/**
 * 空位「⋯」设置面板（2026-12-22 优化）：
 * 只包含 名称 / 提示 / 输入类型（以及 select 的选项）——不再有「必填」项。
 * 键盘：打开聚焦名称输入，Esc 或点击外部关闭并归还焦点。
 */
export function BlankSettingsPanel({
  keyName,
  meta,
  anchor,
  onChange,
  onClose,
}: BlankSettingsPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<Element | null>(null);
  const [optionsText, setOptionsText] = useState(() => (meta.options ?? []).join('\n'));

  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLElement>('input')?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      const previous = previousFocusRef.current;
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) onClose();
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
  }, [onClose]);

  return (
    <div
      ref={panelRef}
      className="blank-settings"
      role="dialog"
      aria-label={`空位 ${keyName} 设置`}
      style={{ top: anchor.top, left: anchor.left }}
    >
      <div className="blank-settings__head">
        <span className="blank-settings__key">{`{{${keyName}}}`}</span>
        <button
          type="button"
          className="icon-btn blank-settings__close"
          aria-label="关闭空位设置"
          title="关闭空位设置"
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
          maxLength={LIMITS.blankLabel}
          placeholder={keyName}
          onChange={(event) =>
            onChange({
              label: Array.from(event.target.value).slice(0, LIMITS.blankLabel).join(''),
            })
          }
        />
      </label>

      <label className="field">
        <span className="field__label">提示（hint）</span>
        <input
          type="text"
          className="field__input"
          value={meta.hint ?? ''}
          maxLength={LIMITS.blankHint}
          placeholder="填写时显示的辅助说明"
          onChange={(event) =>
            onChange({
              hint: Array.from(event.target.value).slice(0, LIMITS.blankHint).join(''),
            })
          }
        />
      </label>

      <div className="field">
        <span className="field__label">输入类型</span>
        <div className="blank-settings__types" role="group" aria-label="输入类型">
          {(['short', 'long', 'select'] as const).map((type) => (
            <button
              key={type}
              type="button"
              className={cn(
                'blank-settings__type',
                meta.input === type && 'blank-settings__type--active',
              )}
              aria-pressed={meta.input === type}
              onClick={() => onChange({ input: type })}
            >
              {INPUT_LABELS[type]}
            </button>
          ))}
        </div>
      </div>

      {meta.input === 'select' ? (
        <label className="field">
          <span className="field__label">选项（每行一个，最多 {LIMITS.blankOptions} 项）</span>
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

      <p className="blank-settings__note">同一 key 共享名称/提示/类型；修改后自动保存。</p>
    </div>
  );
}
