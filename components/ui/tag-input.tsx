'use client';

import { X } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';

import { cn } from '@/lib/utils/cn';
import { LIMITS } from '@/lib/limits';
import { addTagsFromText } from '@/lib/workbench/tags';

type TagInputProps = {
  id: string;
  tags: string[];
  text: string;
  onTagsChange: (tags: string[]) => void;
  onTextChange: (text: string) => void;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  disabled?: boolean;
  onError?: (message: string | null) => void;
};

/**
 * 标签 chip 输入（2026-12-22 优化）：
 * - 输入文字后按 Tab/Enter/逗号 → 生成 chip 并清空输入框；
 * - 输入为空时 Tab 正常移动焦点；Backspace 在空输入时删除最后一个标签；
 * - chip 上 × 可删除；去重、长度与数量限额沿用 schema 常量并给中文提示。
 */
export function TagInput({
  id,
  tags,
  text,
  onTagsChange,
  onTextChange,
  ariaInvalid = false,
  ariaDescribedBy,
  disabled = false,
  onError,
}: TagInputProps) {
  const [internalError, setInternalError] = useState<string | null>(null);
  const error = onError ? null : internalError;

  function reportError(message: string | null) {
    setInternalError(message);
    onError?.(message);
  }

  function commit(): 'empty' | 'ok' | 'error' {
    if (text.trim().length === 0) return 'empty';
    const result = addTagsFromText(tags, text);
    if (result.error) {
      reportError(result.error);
      return 'error';
    }
    reportError(null);
    if (result.changed) onTagsChange(result.tags);
    if (!result.keepText) onTextChange('');
    return 'ok';
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Tab') {
      // 空输入时让 Tab 正常移动焦点
      if (text.trim().length === 0) return;
      const outcome = commit();
      if (outcome !== 'empty') event.preventDefault();
      return;
    }
    if (event.key === 'Enter') {
      if (text.trim().length === 0) return;
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === ',' || event.key === '，') {
      if (text.trim().length === 0) return;
      event.preventDefault();
      commit();
      return;
    }
    if (event.key === 'Backspace' && text.length === 0 && tags.length > 0) {
      event.preventDefault();
      onTagsChange(tags.slice(0, -1));
      reportError(null);
    }
  }

  function removeTag(tag: string) {
    onTagsChange(tags.filter((item) => item !== tag));
    reportError(null);
  }

  return (
    <div className="tag-input-wrap">
      <div
        className={cn(
          'tag-input',
          ariaInvalid && 'tag-input--invalid',
          disabled && 'tag-input--disabled',
        )}
      >
        {tags.length > 0 ? (
          <ul className="tag-input__chips" aria-label="已添加的标签">
            {tags.map((tag) => (
              <li key={tag} className="tag-chip tag-chip--editable">
                <span className="tag-chip__text">#{tag}</span>
                <button
                  type="button"
                  className="tag-chip__remove"
                  aria-label={`移除标签 ${tag}`}
                  title={`移除标签 ${tag}`}
                  disabled={disabled}
                  onClick={() => removeTag(tag)}
                >
                  <X size={11} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <input
          id={id}
          className="tag-input__field"
          type="text"
          aria-label="标签"
          value={text}
          placeholder={
            tags.length === 0 ? '输入标签后按 Tab，或点 × 移除已有标签' : '继续输入后按 Tab'
          }
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={ariaInvalid || Boolean(error)}
          aria-describedby={ariaDescribedBy}
          aria-errormessage={error ? `${id}-error` : undefined}
          onChange={(event) => {
            onTextChange(event.target.value);
            if (internalError || ariaInvalid) reportError(null);
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            // 失焦时若有待提交文字则并入标签（校验失败保留文字并提示）
            if (text.trim().length > 0) commit();
          }}
        />
      </div>
      {error ? (
        <p className="field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export const TAG_INPUT_LIMITS = { maxTags: LIMITS.tags, maxLength: LIMITS.tagLength } as const;
