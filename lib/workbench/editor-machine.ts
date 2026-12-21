/**
 * 编辑模式状态机（PLAN §3.4.3）。
 *
 * 纯函数，无 React / DOM 依赖；EditorPane 的 useReducer 直接使用，
 * 单测覆盖全部迁移与守卫。
 */

export type EditorMode = 'FILL' | 'EDIT' | 'SAVING' | 'CONFLICT' | 'PREVIEW';

export type EditorReturnMode = 'FILL' | 'EDIT';

export type EditorState = {
  mode: EditorMode;
  /** 编辑态是否有未保存改动（FILL 下恒为 false）。 */
  dirty: boolean;
  /** 乐观锁版本号（最近一次已知服务端 rev）。 */
  rev: number;
  /** 最近一次保存成功时间（毫秒）。 */
  savedAt: number | null;
  /** 是否处于 409 冲突态。 */
  conflict: boolean;
  /** 进入预览或冲突前的模式，用于恢复。 */
  returnMode: EditorReturnMode;
};

export type EditorEvent =
  | { type: 'EDIT_ON'; canEdit: boolean }
  | { type: 'EDIT_OFF' }
  | { type: 'CHANGE' }
  | { type: 'SAVE_START' }
  | { type: 'SAVE_SUCCESS'; rev: number; savedAt: number; dirty?: boolean }
  | { type: 'SAVE_ERROR' }
  | { type: 'SAVE_CONFLICT' }
  | { type: 'ENTER_PREVIEW' }
  | { type: 'EXIT_PREVIEW' }
  | { type: 'LOAD_LATEST'; rev: number }
  | { type: 'DUPLICATE_RESOLVED' }
  | { type: 'DISCARD_LOCAL' }
  | { type: 'SYNC_SERVER'; rev: number }
  | { type: 'PROMPT_CHANGED'; rev: number };

export function initialEditorState(rev: number): EditorState {
  return {
    mode: 'FILL',
    dirty: false,
    rev,
    savedAt: null,
    conflict: false,
    returnMode: 'FILL',
  };
}

/** 无编辑权限（viewer）或 archived 模板禁用编辑模式开关（PLAN §3.4.1）。 */
export function canToggleEditMode(canEdit: boolean, status: string): boolean {
  return canEdit && status !== 'archived';
}

export function editorReducer(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'PROMPT_CHANGED':
      return initialEditorState(event.rev);

    case 'EDIT_ON':
      if (state.mode !== 'FILL' || !event.canEdit) return state;
      return { ...state, mode: 'EDIT', dirty: false };

    case 'EDIT_OFF':
      // 只有无改动（或已 flush 成功）才允许回到填写态；未保存改动由调用方先 flush 或二次确认
      if ((state.mode === 'EDIT' || state.mode === 'SAVING') && !state.dirty) {
        return { ...state, mode: 'FILL', dirty: false };
      }
      return state;

    case 'CHANGE':
      if (state.mode === 'EDIT' || state.mode === 'SAVING') {
        return state.dirty ? state : { ...state, dirty: true };
      }
      return state;

    case 'SAVE_START':
      if ((state.mode === 'EDIT' || state.mode === 'SAVING') && state.dirty) {
        return state.mode === 'SAVING' ? state : { ...state, mode: 'SAVING' };
      }
      return state;

    case 'SAVE_SUCCESS':
      if (state.mode !== 'SAVING' && state.mode !== 'EDIT') return state;
      return {
        ...state,
        mode: 'EDIT',
        rev: event.rev,
        savedAt: event.savedAt,
        dirty: event.dirty ?? false,
        conflict: false,
      };

    case 'SAVE_ERROR':
      if (state.mode !== 'SAVING') return state;
      return { ...state, mode: 'EDIT', dirty: true };

    case 'SAVE_CONFLICT':
      if (state.mode === 'FILL' || state.mode === 'EDIT' || state.mode === 'SAVING') {
        return {
          ...state,
          mode: 'CONFLICT',
          conflict: true,
          dirty: state.mode === 'FILL' ? state.dirty : true,
          returnMode: state.mode === 'FILL' ? 'FILL' : 'EDIT',
        };
      }
      return state;

    case 'ENTER_PREVIEW':
      if (state.mode === 'FILL') {
        return { ...state, mode: 'PREVIEW', returnMode: 'FILL' };
      }
      if (state.mode === 'EDIT' && !state.dirty) {
        return { ...state, mode: 'PREVIEW', returnMode: 'EDIT' };
      }
      return state;

    case 'EXIT_PREVIEW':
      if (state.mode !== 'PREVIEW') return state;
      return { ...state, mode: state.returnMode };

    case 'LOAD_LATEST':
      if (state.mode !== 'CONFLICT') return state;
      return {
        ...state,
        mode: state.returnMode,
        rev: event.rev,
        dirty: false,
        conflict: false,
        savedAt: null,
      };

    case 'DUPLICATE_RESOLVED':
    case 'DISCARD_LOCAL':
      if (state.mode !== 'CONFLICT') return state;
      return {
        ...state,
        mode: 'FILL',
        returnMode: 'FILL',
        dirty: false,
        conflict: false,
      };

    case 'SYNC_SERVER':
      if (state.mode === 'FILL' || (state.mode === 'EDIT' && !state.dirty)) {
        if (state.mode === 'EDIT' && !state.dirty) {
          return { ...state, rev: event.rev };
        }
        return { ...state, rev: event.rev };
      }
      return state;

    default:
      return state;
  }
}

/** 保存状态文案（PLAN §3.4.3 SAVING → EDIT 显示「已保存 14:32」）。 */
export function formatSavedTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function saveStatusLabel(state: EditorState): string {
  if (state.mode === 'SAVING') return '保存中…';
  if (state.mode === 'EDIT') {
    if (state.dirty) return '未保存';
    if (state.savedAt) return `已保存 ${formatSavedTime(state.savedAt)}`;
  }
  return '';
}
