'use client';

import { useEffect, useRef } from 'react';

import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { clipboardFailureMessage, type ClipboardFailureReason } from '@/lib/workbench/clipboard';

export type CopyFallbackDialogProps = {
  open: boolean;
  text: string;
  reason: ClipboardFailureReason;
  onOpenChange: (open: boolean) => void;
};

/**
 * 剪贴板不可用/被拒绝时的手动复制兜底弹层（PLAN §3.5.4）：
 * 只读 textarea 全选，提示按 ⌘C / Ctrl+C；不产生任何网络请求。
 */
export function CopyFallbackDialog({ open, text, reason, onOpenChange }: CopyFallbackDialogProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const node = textareaRef.current;
      if (!node) return;
      node.focus();
      node.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, text]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DialogContent title="手动复制文本" description={clipboardFailureMessage(reason)}>
          <p className="fallback-hint">
            文本已全选，请按 <kbd className="kbd">⌘C</kbd> / <kbd className="kbd">Ctrl+C</kbd>{' '}
            复制，再关闭此窗口。
          </p>
          <textarea
            ref={textareaRef}
            className="fallback-textarea"
            readOnly
            value={text}
            aria-label="待复制文本"
            onFocus={(event) => event.currentTarget.select()}
          />
          <DialogFooter>
            <button type="button" className="btn-line" onClick={() => onOpenChange(false)}>
              关闭
            </button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
