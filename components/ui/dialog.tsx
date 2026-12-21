'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils/cn';

/** Radix Dialog 的统一外观：宽 480、paper-000、1px 线、2px 圆角、shadow-float（PLAN §7.6）。 */

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

type DialogContentProps = {
  title: string;
  description?: string;
  children: ReactNode;
  size?: 'md' | 'lg';
};

export function DialogContent({ title, description, children, size = 'md' }: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="modal-overlay" />
      <DialogPrimitive.Content
        className={cn('modal-content', size === 'lg' && 'modal-content--lg')}
      >
        <header className="modal-header">
          <DialogPrimitive.Title className="type-heading modal-title">
            {title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Close className="icon-btn modal-close" aria-label="关闭">
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </DialogPrimitive.Close>
        </header>
        {description ? (
          <DialogPrimitive.Description className="type-body modal-desc">
            {description}
          </DialogPrimitive.Description>
        ) : null}
        <div className="modal-body">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

type DialogFooterProps = {
  children: ReactNode;
};

export function DialogFooter({ children }: DialogFooterProps) {
  return <footer className="modal-footer">{children}</footer>;
}
