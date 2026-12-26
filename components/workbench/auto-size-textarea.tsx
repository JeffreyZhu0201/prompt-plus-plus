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
import {
  AUTO_SIZE_DEFAULTS,
  estimateAutoSize,
  type AutoSizeOptions,
} from '@/lib/workbench/autosize';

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
  /** 激活瞬间的实测尺寸（例如点击固定文字时触发元素的宽度），避免首帧跳动。 */
  initialSize?: { width?: number; height?: number } | null;
  style?: CSSProperties;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
};

/**
 * 行内自动尺寸编辑器（2026-12-22 优化 / 2026-12-26 尺寸与抖动修正）：
 * - 始终在文档流中占据真实宽高，不使用绝对定位覆盖相邻文字；
 * - 宽度随最长行增长（空值按 placeholder 估算），到达容器可用宽度后换行并增加高度；
 * - 可用宽度取自最近的 `[data-auto-size-container]`，并为块内「⋯」按钮预留宽度；
 * - 浏览器中通过隐藏镜像元素实测字体宽度，无法测量（jsdom）时使用纯函数估算；
 * - 自动聚焦使用 `preventScroll`，避免点击编辑时页面滚动跳动。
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
  initialSize,
  style,
  onBlur,
  onKeyDown,
  textareaRef,
}: AutoSizeTextareaProps) {
  const localRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorRef = useRef<HTMLSpanElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>(() => {
    const base = estimateAutoSize(value.length > 0 ? value : (placeholder ?? ''), {
      lineHeight: 24,
      minHeight: 24,
      ...sizeOptions,
    });
    if (!initialSize) return base;
    return {
      width: initialSize.width ?? base.width,
      height: initialSize.height ?? base.height,
    };
  });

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
    if (!element) return;
    const options: AutoSizeOptions = { lineHeight: 24, minHeight: 24, ...sizeOptions };
    const configuredMax = options.maxWidth ?? AUTO_SIZE_DEFAULTS.maxWidth;

    if (typeof window === 'undefined') {
      setSize(estimateAutoSize(value.length > 0 ? value : (placeholder ?? ''), options));
      return;
    }

    /* —— 可用宽度：取自文档流容器，而不是随内容收缩的父级包裹层 —— */
    let availableWidth = 0;
    const container = element.closest<HTMLElement>('[data-auto-size-container]');
    if (container) {
      const containerStyle = window.getComputedStyle(container);
      const padX =
        (parseFloat(containerStyle.paddingLeft) || 0) +
        (parseFloat(containerStyle.paddingRight) || 0);
      availableWidth = Math.max(0, container.clientWidth - padX);
    } else {
      const parent = element.parentElement;
      if (parent) {
        const parentStyle = window.getComputedStyle(parent);
        const padX =
          (parseFloat(parentStyle.paddingLeft) || 0) + (parseFloat(parentStyle.paddingRight) || 0);
        availableWidth = Math.max(0, parent.getBoundingClientRect().width - padX);
      }
    }
    const block = element.closest<HTMLElement>('.block--short, .block--select');
    if (block && availableWidth > 0) {
      const controls = Array.from(block.children).filter(
        (child) => child !== element.parentElement,
      );
      const controlsWidth = controls.reduce((total, child) => {
        const rect = child.getBoundingClientRect();
        return total + rect.width + 2;
      }, 0);
      availableWidth = Math.max(0, availableWidth - controlsWidth);
    }

    const effectiveMax =
      availableWidth > 0
        ? Math.min(configuredMax, Math.max(options.minWidth ?? 48, availableWidth))
        : configuredMax;
    options.maxWidth = effectiveMax;

    const mirror = mirrorRef.current;
    if (mirror) {
      const computed = window.getComputedStyle(element);
      const paddingX =
        (parseFloat(computed.paddingLeft) || 0) + (parseFloat(computed.paddingRight) || 0);
      const borderX =
        (parseFloat(computed.borderLeftWidth) || 0) + (parseFloat(computed.borderRightWidth) || 0);
      const borderY =
        (parseFloat(computed.borderTopWidth) || 0) + (parseFloat(computed.borderBottomWidth) || 0);
      mirror.style.fontFamily = computed.fontFamily;
      mirror.style.fontSize = computed.fontSize;
      mirror.style.fontWeight = computed.fontWeight;
      mirror.style.fontStyle = computed.fontStyle;
      mirror.style.letterSpacing = computed.letterSpacing;
      mirror.style.whiteSpace = 'pre';
      mirror.textContent = value.length > 0 ? value : (placeholder ?? ' ');
      const textWidth = mirror.getBoundingClientRect().width;
      if (textWidth > 0) {
        if (mode === 'block') {
          element.style.width = '100%';
          element.style.height = 'auto';
          const measuredHeight = element.scrollHeight + borderY;
          setSize({
            width: availableWidth || Math.max(160, configuredMax),
            height: Math.max(options.minHeight ?? 24, measuredHeight || 24),
          });
          return;
        }
        const minWidth = options.minWidth ?? AUTO_SIZE_DEFAULTS.minWidth;
        const maxWidth = Math.max(minWidth, effectiveMax);
        const width = Math.max(
          minWidth,
          Math.min(maxWidth, Math.ceil(textWidth + paddingX + borderX)),
        );
        element.style.width = `${width}px`;
        element.style.height = 'auto';
        const measuredHeight = element.scrollHeight + borderY;
        setSize({
          width,
          height: Math.max(options.minHeight ?? 24, measuredHeight || 24),
        });
        return;
      }
    }

    setSize(estimateAutoSize(value.length > 0 ? value : (placeholder ?? ''), options));
  }, [mode, placeholder, sizeOptions, value]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useLayoutEffect(() => {
    if (!autoFocus) return;
    localRef.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      const container = localRef.current?.closest('[data-auto-size-container]');
      if (container) {
        observer = new ResizeObserver(() => measure());
        observer.observe(container);
      }
    }
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
    };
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
