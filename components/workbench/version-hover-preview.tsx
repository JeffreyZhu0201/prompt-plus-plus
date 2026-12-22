'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { versionDetailQueryOptions } from '@/lib/query/client';
import type { VersionSummary } from '@/lib/workbench/types';

type VersionHoverLayerProps = {
  promptId: string;
  versions: VersionSummary[];
};

/**
 * 版本行悬停预览层（2026-12-22 优化，动态 chunk）：
 * - 在 #version-pane 上做事件委托（mouseover/focusin 防抖 350ms）；
 * - 悬停/聚焦版本行后 GET 快照详情并显示 compiledText 纯文字浮层；
 * - 不抢焦点、不产生写请求；Esc 关闭；指针离开版本行即关闭。
 */
export function VersionHoverLayer({ promptId, versions }: VersionHoverLayerProps) {
  const [hovered, setHovered] = useState<{
    version: VersionSummary;
    top: number;
    left: number;
  } | null>(null);
  const timerRef = useRef<number | null>(null);
  const currentRowRef = useRef<HTMLElement | null>(null);
  const versionsRef = useRef(versions);
  versionsRef.current = versions;

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setHovered(null);
  }, []);

  useEffect(() => {
    const root = document.getElementById('version-pane');
    if (!root) return;

    const schedule = (row: HTMLElement) => {
      if (currentRowRef.current === row) return;
      currentRowRef.current = row;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const id = row.getAttribute('data-version-id');
        const version = versionsRef.current.find((item) => item.id === id);
        if (!version || !document.contains(row)) return;
        const rect = row.getBoundingClientRect();
        const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
        const panelWidth = 288;
        const panelHeight = 200;
        // 版本列在右侧：预览浮层优先放在行左侧，边缘时收进视口
        const left =
          rect.left > panelWidth + 24
            ? rect.left - panelWidth - 8
            : Math.max(8, rect.right - panelWidth - 8);
        const top = Math.max(8, Math.min(rect.top, Math.max(8, viewportHeight - panelHeight - 8)));
        setHovered({ version, top, left });
      }, 350);
    };

    const leaveRow = () => {
      currentRowRef.current = null;
      clear();
    };

    const rowFromTarget = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null;
      const row = target.closest('[data-version-id]') as HTMLElement | null;
      return row && root.contains(row) ? row : null;
    };

    const onOver = (event: Event) => {
      const row = rowFromTarget(event.target);
      if (row) schedule(row);
    };
    const onOut = (event: MouseEvent) => {
      const row = currentRowRef.current;
      const related = event.relatedTarget as Node | null;
      if (row && related && row.contains(related)) return;
      leaveRow();
    };
    const onFocusIn = (event: FocusEvent) => {
      const row = rowFromTarget(event.target);
      if (row) schedule(row);
    };
    const onFocusOut = (event: FocusEvent) => {
      const row = currentRowRef.current;
      const related = event.relatedTarget as Node | null;
      if (row && related && row.contains(related)) return;
      leaveRow();
    };

    root.addEventListener('mouseover', onOver);
    root.addEventListener('mouseout', onOut);
    root.addEventListener('focusin', onFocusIn);
    root.addEventListener('focusout', onFocusOut);
    return () => {
      root.removeEventListener('mouseover', onOver);
      root.removeEventListener('mouseout', onOut);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('focusout', onFocusOut);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [clear]);

  useEffect(() => {
    if (!hovered) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      clear();
      currentRowRef.current = null;
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [hovered, clear]);

  useEffect(() => {
    clear();
  }, [promptId, clear]);

  const query = useQuery({
    ...versionDetailQueryOptions(promptId, hovered?.version.id ?? ''),
    enabled: Boolean(hovered),
    staleTime: 60_000,
  });

  return (
    <>
      <span data-version-hover-layer="true" hidden />
      {hovered ? (
        <div
          className="version-hover-preview"
          role="tooltip"
          aria-label={`V${hovered.version.versionNo} 快照预览`}
          style={{ top: hovered.top, left: hovered.left }}
        >
          <div className="version-hover-preview__head">
            <span className="preview-banner__chip">V{hovered.version.versionNo}</span>
            <span className="version-hover-preview__meta">{hovered.version.charCount} 字符</span>
          </div>
          {query.isPending ? (
            <p className="version-hover-preview__text version-hover-preview__text--muted">
              正在加载快照…
            </p>
          ) : query.isError ? (
            <p className="version-hover-preview__text version-hover-preview__text--muted">
              快照预览加载失败
            </p>
          ) : (
            <p className="version-hover-preview__text">
              {query.data?.compiledText || '（快照内容为空）'}
            </p>
          )}
        </div>
      ) : null}
    </>
  );
}
