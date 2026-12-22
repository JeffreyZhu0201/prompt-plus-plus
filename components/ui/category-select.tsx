'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils/cn';

export type CategorySelectOption = { id: string; label: string };

type CategorySelectProps = {
  id?: string;
  value: string;
  options: CategorySelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  disabled?: boolean;
  placeholder?: string;
};

/**
 * 侘寂风格分类下拉（2026-12-22 优化）：
 * 纸色 + 1px 线 + 2px 圆角，无原生 select；
 * 键盘 ↑↓ 移动、Enter 选择、Esc 关闭、Home/End、Tab 关闭并移动焦点；
 * 点击外部关闭；当前项带勾选标记与 aria-selected。
 */
export function CategorySelect({
  id,
  value,
  options,
  onChange,
  ariaLabel = '分类',
  ariaInvalid = false,
  ariaDescribedBy,
  disabled = false,
  placeholder = '请选择分类',
}: CategorySelectProps) {
  const autoId = useId();
  const selectId = id ?? `category-select-${autoId}`;
  const listId = `${selectId}-listbox`;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const selectedIndex = options.findIndex((option) => option.id === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  function openList() {
    if (disabled) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function closeList(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function selectIndex(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.id);
    closeList(true);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openList();
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (index + delta + options.length) % Math.max(1, options.length));
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      if (!open) return;
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? 0 : Math.max(0, options.length - 1));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!open) openList();
      else selectIndex(activeIndex);
      return;
    }
    if (event.key === 'Escape') {
      if (!open) return;
      event.preventDefault();
      event.stopPropagation();
      closeList(true);
      return;
    }
    if (event.key === 'Tab') {
      if (open) setOpen(false);
    }
  }

  const activeId = open && options[activeIndex] ? `${selectId}-option-${activeIndex}` : undefined;

  return (
    <div className="category-select" ref={rootRef}>
      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        aria-invalid={ariaInvalid || undefined}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        className={cn('input category-select__trigger', open && 'category-select__trigger--open')}
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={handleKeyDown}
      >
        <span
          className={cn(
            'category-select__value',
            !selected && 'category-select__value--placeholder',
          )}
        >
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
          className={cn('category-select__chevron', open && 'category-select__chevron--open')}
        />
      </button>
      {open ? (
        <ul className="category-select__list" id={listId} role="listbox" aria-label={ariaLabel}>
          {options.map((option, index) => {
            const isSelected = option.id === value;
            return (
              <li
                key={option.id}
                id={`${selectId}-option-${index}`}
                role="option"
                aria-selected={isSelected}
                className={cn(
                  'category-select__option',
                  index === activeIndex && 'category-select__option--active',
                  isSelected && 'category-select__option--selected',
                )}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectIndex(index)}
              >
                <span className="category-select__check" aria-hidden="true">
                  {isSelected ? <Check size={12} strokeWidth={2} /> : null}
                </span>
                <span className="category-select__label">{option.label}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
