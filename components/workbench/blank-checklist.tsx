'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';

import type { BlankInput } from '@/lib/workbench/types';

export type BlankChecklistItem = {
  key: string;
  label: string;
  input: BlankInput;
  required: boolean;
  value: string;
  missing: boolean;
  /** 该 key 在模板中出现的次数（重复引用共享同一值）。 */
  occurrences: number;
};

export type BlankChecklistProps = {
  open: boolean;
  onToggle: () => void;
  items: BlankChecklistItem[];
  warnings: string[];
  onEdit: (key: string, anchor: { top: number; left: number }) => void;
};

const INPUT_LABELS: Record<BlankInput, string> = {
  short: '单行',
  long: '多行',
  select: '下拉',
};

/**
 * 编辑态「空位清单」（PLAN §3.4.4）：
 * 40px 折叠条 / 展开列出每个 blank 的 key、label、必填状态与错误。
 */
export function BlankChecklist({ open, onToggle, items, warnings, onEdit }: BlankChecklistProps) {
  const missingCount = items.filter((item) => item.missing).length;

  return (
    <div className="blank-checklist" data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="blank-checklist__toggle"
        aria-expanded={open}
        onClick={onToggle}
      >
        {open ? (
          <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <ChevronRight size={14} strokeWidth={1.5} aria-hidden="true" />
        )}
        <span>空位清单</span>
        <span className="blank-checklist__count">
          {items.length} 个空位
          {missingCount > 0 ? ` · ${missingCount} 个必填未填` : ''}
          {warnings.length > 0 ? ` · ${warnings.length} 项超限` : ''}
        </span>
      </button>
      {open ? (
        <div className="blank-checklist__body">
          {warnings.length > 0 ? (
            <ul className="blank-checklist__warnings" role="alert">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          {items.length === 0 ? (
            <p className="blank-checklist__empty">源码中还没有空位。输入 {'{{key}}'} 即可创建。</p>
          ) : (
            <ul className="blank-checklist__list" aria-label="空位列表">
              {items.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className="blank-checklist__row"
                    data-missing={item.missing ? 'true' : 'false'}
                    data-checklist-key={item.key}
                    aria-label={`编辑空位 ${item.key} 元数据`}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      onEdit(item.key, { top: rect.bottom, left: rect.left });
                    }}
                  >
                    <code className="token-chip">{`{{${item.key}}}`}</code>
                    <span className="blank-checklist__label">{item.label}</span>
                    <span className="blank-checklist__meta">
                      {item.required ? '必填' : '选填'} · {INPUT_LABELS[item.input]}
                      {item.occurrences > 1 ? ` · ×${item.occurrences}` : ''}
                    </span>
                    {item.missing ? <span className="blank-checklist__error">必填未填</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
