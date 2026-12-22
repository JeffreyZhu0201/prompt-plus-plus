'use client';

import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type Ref,
} from 'react';

import { cn } from '@/lib/utils/cn';
import { estimateAutoSize, type AutoSizeOptions } from '@/lib/workbench/autosize';

export type AutoSizeTextareaProps = {
  value: string;
  onChange: (value: string) => void;
  /** inline：随内容扩宽、到达上限后换行；block：占满容器宽度、自动增高。 */
  mode?: 'inline' | 'block';
  className?: string;
  id?: string;
  placeholder?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  ariaInvalid?: boolean;
  ariaRequired?: boolean;
  title?: string;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  dataBlankKey?: string;
  rows?: number;
  sizeOptions?: AutoSizeOptions;
  style?: CSSProperties;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
};

/**
 * 行内自动尺寸编辑器（2026-12-22 优化 / 需求 6）：
 * - 始终在文档流中占据真实宽高，不使用绝对定位覆盖相邻文字；
 * - 宽度随最长行增长，达到上限后自动换行；高度随视觉行数增高；
 * - 浏览器中通过隐藏镜像元素实测字体宽度，无法测量（jsdom）时使用纯函数估算。
 */
export function AutoSizeTextarea({
  value,
  onChange,
  mode = 'inline',
  className,
  id,
  placeholder,
  ariaLabel,
  ariaDescribedBy,
  ariaInvalid,
  ariaRequired,
  title,
  maxLength,
  disabled,
  autoFocus,
  dataBlankKey,
  rows = 1,
  sizeOptions,
  style,
  onBlur,
  onKeyDown,
  textareaRef,
}: AutoSizeTextareaProps) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorRef = useRef<HTMLSpanElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>(() =>
    estimateAutoSize(value, { lineHeight: 24, minHeight: 24, ...sizeOptions }),
  );

  const assignRef = useCallback(
    (element: HTMLTextAreaElement | null) => {
      localRef.current = element;
      if (typeof textareaRef === 'function') textareaRef(element);
      else if (textareaRef && typeof textareaRef === 'object') {
        (textareaRef as { current: HTMLTextAreaElement | null }).current = element;
      }
    },
    [textareaRef],
  );

  const measure = useCallback(() => {
    const element = localRef.current;
    const mirror = mirrorRef.current;
    const options: AutoSizeOptions = { lineHeight: 24, minHeight: 24, ...sizeOptions };

    if (element && typeof window !== 'undefined') {
      const parent = element.parentElement;
      const parentWidth = parent?.getBoundingClientRect().width ?? 0;
      if (mode === 'inline' && parentWidth > 0) {
        options.maxWidth = Math.max(options.minWidth ?? 48, parentWidth);
      } else if (mode === 'block' && parentWidth > 0) {
        options.maxWidth = parentWidth;
      }

      if (mirror) {
        const computed = window.getComputedStyle(element);
        mirror.style.font = computed.font || computed.fontFamily;
        mirror.style.letterSpacing = computed.letterSpacing;
        mirror.textContent = value.length > 0 ? value : ' ';
        const textWidth = mirror.getBoundingClientRect().width;
        if (textWidth > 0) {
          const paddingX =
            (parseFloat(computed.paddingLeft) || 0) + (parseFloat(computed.paddingRight) || 0);
          const minWidth = options.minWidth ?? 48;
          const maxWidth = Math.max(minWidth, options.maxWidth ?? 520);
          const width = Math.max(minWidth, Math.min(maxWidth, Math.ceil(textWidth + paddingX + 2)));
          if (mode === 'block') {
            const blockWidth = Math.max(120, parentWidth || width);
            element.style.width = '100%';
            element.style.height = 'auto';
            const measured = element.scrollHeight;
            setSize({
              width: blockWidth,
              height: Math.max(options.minHeight ?? 24, measured || 24),
            });
            return;
          }
          element.style.width = `${width}px`;
          element.style.height = 'auto';
          const measuredHeight = element.scrollHeight;
          setSize({
            width,
            height: Math.max(options.minHeight ?? 24, measuredHeight || 24),
          });
          return;
        }
      }
    }

    setSize(estimateAutoSize(value, options));
  }, [mode, sizeOptions, value]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [measure]);

  const textareaStyle: CSSProperties = {
    ...style,
    width: mode === 'block' ? '100%' : size.width,
    height: size.height,
  };

  return (
    <span className={cn('auto-size', mode === 'block' && 'auto-size--block')}>
      <span ref={mirrorRef} className="auto-size__mirror" aria-hidden="true" />
      <textarea
        ref={assignRef}
        id={id}
        className={cn('auto-size__field', className)}
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid || undefined}
        aria-required={ariaRequired || undefined}
        title={title}
        maxLength={maxLength}
        disabled={disabled}
        autoFocus={autoFocus}
        data-blank-key={dataBlankKey}
        spellCheck={false}
        style={textareaStyle}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    </span>
  );
}
