'use client';

import type { FlushOutcome } from '@/lib/workbench/copy-actions';

/**
 * 当前挂载编辑器的 flush 句柄（供工作台切模板/分类/进入预览前调用）。
 * 组件卸载或切换模板后自动注销，不进入 React 状态，避免重复渲染。
 */
export type ActiveEditorController = {
  promptId: string;
  isDirty: () => boolean;
  flush: () => Promise<FlushOutcome>;
  toggleEdit?: () => Promise<void>;
};

let active: ActiveEditorController | null = null;

export function registerEditorController(controller: ActiveEditorController): () => void {
  active = controller;
  return () => {
    if (active === controller) active = null;
  };
}

export function hasDirtyEditor(): boolean {
  return Boolean(active && active.isDirty());
}

export function activeEditorPromptId(): string | null {
  return active?.promptId ?? null;
}

export async function flushActiveEditor(): Promise<FlushOutcome> {
  if (!active) return { ok: true, rev: 0, blocks: [] };
  return active.flush();
}

export async function toggleActiveEditor(): Promise<void> {
  if (!active?.toggleEdit) return;
  await active.toggleEdit();
}
