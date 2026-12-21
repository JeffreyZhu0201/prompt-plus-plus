'use client';

import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import type { VersionSummary } from '@/lib/workbench/types';

export type VersionDeleteDialogProps = {
  version: VersionSummary;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** 删除快照确认对话框（懒加载，避免 Radix Dialog 进入首屏 chunk）。 */
export function VersionDeleteDialog({
  version,
  deleting,
  onCancel,
  onConfirm,
}: VersionDeleteDialogProps) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !deleting) onCancel();
      }}
    >
      <DialogContent
        title={`删除 V${version.versionNo} 快照？`}
        description="快照删除后不可恢复；当前模板与其他版本不受影响。"
      >
        <DialogFooter>
          <button type="button" className="btn-line" disabled={deleting} onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn-pill btn-pill--danger"
            disabled={deleting}
            onClick={onConfirm}
          >
            {deleting ? '删除中…' : '删除快照'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
