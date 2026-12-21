'use client';

import { create } from 'zustand';

/**
 * 轻量 toast（PLAN §7.6）：底部居中、最大宽 320、paper-000 + 1px 线 + shadow-float，3s 自动消失。
 * 不依赖 Radix Toast，以控制工作台首屏 JS 预算；`pushToast` 可在任意客户端模块调用。
 */

export type ToastTone = 'info' | 'success' | 'error';

export type ToastItem = {
  id: number;
  message: string;
  tone: ToastTone;
};

type ToastStore = {
  toasts: ToastItem[];
  push: (message: string, tone: ToastTone) => number;
  dismiss: (id: number) => void;
};

let nextToastId = 1;

const useToastStore = create<ToastStore>()((set) => ({
  toasts: [],
  push: (message, tone) => {
    const id = nextToastId++;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, message, tone }] }));
    setTimeout(() => {
      useToastStore.getState().dismiss(id);
    }, 3200);
    return id;
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) })),
}));

export function pushToast(message: string, tone: ToastTone = 'info'): number {
  return useToastStore.getState().push(message, tone);
}

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);

  return (
    <div className="toast-viewport" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="toast-root"
          data-tone={toast.tone}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-atomic="true"
        >
          <span className="toast-message">{toast.message}</span>
        </div>
      ))}
    </div>
  );
}
