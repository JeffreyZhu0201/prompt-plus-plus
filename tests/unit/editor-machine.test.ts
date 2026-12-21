import { describe, expect, it } from 'vitest';

import {
  canToggleEditMode,
  editorReducer,
  formatSavedTime,
  initialEditorState,
  saveStatusLabel,
  type EditorEvent,
  type EditorState,
} from '@/lib/workbench/editor-machine';

function run(state: EditorState, ...events: EditorEvent[]): EditorState {
  return events.reduce((current, event) => editorReducer(current, event), state);
}

describe('editor state machine (PLAN §3.4.3)', () => {
  it('starts in FILL and enters EDIT only with permission', () => {
    const initial = initialEditorState(3);
    expect(initial).toMatchObject({ mode: 'FILL', dirty: false, rev: 3, conflict: false });

    expect(editorReducer(initial, { type: 'EDIT_ON', canEdit: false })).toBe(initial);
    const editing = editorReducer(initial, { type: 'EDIT_ON', canEdit: true });
    expect(editing).toMatchObject({ mode: 'EDIT', dirty: false });
    expect(editorReducer(editing, { type: 'EDIT_ON', canEdit: true })).toBe(editing);
  });

  it('tracks change → saving → saved (rev+1)', () => {
    let state = run(initialEditorState(1), { type: 'EDIT_ON', canEdit: true }, { type: 'CHANGE' });
    expect(state).toMatchObject({ mode: 'EDIT', dirty: true });
    expect(saveStatusLabel(state)).toBe('未保存');

    state = editorReducer(state, { type: 'SAVE_START' });
    expect(state.mode).toBe('SAVING');
    expect(saveStatusLabel(state)).toBe('保存中…');

    state = editorReducer(state, {
      type: 'SAVE_SUCCESS',
      rev: 2,
      savedAt: Date.UTC(2026, 11, 20, 6, 32),
    });
    expect(state).toMatchObject({ mode: 'EDIT', dirty: false, rev: 2 });
    expect(state.savedAt).not.toBeNull();
    // 保存期间又有新改动：仍停留在 EDIT 且 dirty
    const stillDirty = editorReducer(editorReducer(state, { type: 'CHANGE' }), {
      type: 'SAVE_SUCCESS',
      rev: 3,
      savedAt: 5,
      dirty: true,
    });
    expect(stillDirty).toMatchObject({ mode: 'EDIT', dirty: true, rev: 3 });
  });

  it('network failure keeps dirty in EDIT', () => {
    const saving = run(
      initialEditorState(1),
      { type: 'EDIT_ON', canEdit: true },
      { type: 'CHANGE' },
      { type: 'SAVE_START' },
    );
    expect(editorReducer(saving, { type: 'SAVE_ERROR' })).toMatchObject({
      mode: 'EDIT',
      dirty: true,
    });
    // CHANGE 在 FILL 不产生 dirty
    expect(editorReducer(initialEditorState(1), { type: 'CHANGE' }).dirty).toBe(false);
  });

  it('EDIT_OFF only allowed when clean', () => {
    const dirty = run(
      initialEditorState(1),
      { type: 'EDIT_ON', canEdit: true },
      { type: 'CHANGE' },
    );
    expect(editorReducer(dirty, { type: 'EDIT_OFF' })).toBe(dirty);

    const clean = run(initialEditorState(1), { type: 'EDIT_ON', canEdit: true });
    expect(editorReducer(clean, { type: 'EDIT_OFF' }).mode).toBe('FILL');
  });

  it('409 conflict from EDIT or FILL with resolution paths', () => {
    const fromEdit = run(
      initialEditorState(4),
      { type: 'EDIT_ON', canEdit: true },
      { type: 'CHANGE' },
      { type: 'SAVE_START' },
      { type: 'SAVE_CONFLICT' },
    );
    expect(fromEdit).toMatchObject({
      mode: 'CONFLICT',
      conflict: true,
      dirty: true,
      returnMode: 'EDIT',
    });
    expect(saveStatusLabel(fromEdit)).toBe('');

    const loaded = editorReducer(fromEdit, { type: 'LOAD_LATEST', rev: 5 });
    expect(loaded).toMatchObject({ mode: 'EDIT', dirty: false, conflict: false, rev: 5 });

    const duplicated = editorReducer(fromEdit, { type: 'DUPLICATE_RESOLVED' });
    expect(duplicated).toMatchObject({ mode: 'FILL', dirty: false, conflict: false });

    const discarded = editorReducer(fromEdit, { type: 'DISCARD_LOCAL' });
    expect(discarded).toMatchObject({ mode: 'FILL', dirty: false, conflict: false });

    const fromFill = editorReducer(initialEditorState(2), { type: 'SAVE_CONFLICT' });
    expect(fromFill).toMatchObject({
      mode: 'CONFLICT',
      returnMode: 'FILL',
      dirty: false,
    });
    expect(editorReducer(fromFill, { type: 'LOAD_LATEST', rev: 3 }).mode).toBe('FILL');
  });

  it('preview transitions preserve return mode and refuse dirty EDIT', () => {
    const fromFill = editorReducer(initialEditorState(1), { type: 'ENTER_PREVIEW' });
    expect(fromFill).toMatchObject({ mode: 'PREVIEW', returnMode: 'FILL' });
    expect(editorReducer(fromFill, { type: 'EXIT_PREVIEW' }).mode).toBe('FILL');

    const cleanEdit = run(initialEditorState(1), { type: 'EDIT_ON', canEdit: true });
    const preview = editorReducer(cleanEdit, { type: 'ENTER_PREVIEW' });
    expect(preview).toMatchObject({ mode: 'PREVIEW', returnMode: 'EDIT' });
    expect(editorReducer(preview, { type: 'EXIT_PREVIEW' }).mode).toBe('EDIT');

    const dirtyEdit = run(cleanEdit, { type: 'CHANGE' });
    expect(editorReducer(dirtyEdit, { type: 'ENTER_PREVIEW' })).toBe(dirtyEdit);

    const saving = editorReducer(dirtyEdit, { type: 'SAVE_START' });
    expect(editorReducer(saving, { type: 'ENTER_PREVIEW' })).toBe(saving);

    const conflict = editorReducer(dirtyEdit, { type: 'SAVE_CONFLICT' });
    expect(editorReducer(conflict, { type: 'ENTER_PREVIEW' })).toBe(conflict);
  });

  it('syncs server rev only when clean and resets on prompt change', () => {
    const fill = initialEditorState(1);
    expect(editorReducer(fill, { type: 'SYNC_SERVER', rev: 4 }).rev).toBe(4);

    const cleanEdit = run(initialEditorState(1), { type: 'EDIT_ON', canEdit: true });
    expect(editorReducer(cleanEdit, { type: 'SYNC_SERVER', rev: 4 }).rev).toBe(4);

    const dirtyEdit = editorReducer(cleanEdit, { type: 'CHANGE' });
    expect(editorReducer(dirtyEdit, { type: 'SYNC_SERVER', rev: 4 }).rev).toBe(1);

    const changed = editorReducer(dirtyEdit, { type: 'PROMPT_CHANGED', rev: 9 });
    expect(changed).toEqual(initialEditorState(9));
  });

  it('helpers: canToggleEditMode / saveStatusLabel / formatSavedTime', () => {
    expect(canToggleEditMode(true, 'active')).toBe(true);
    expect(canToggleEditMode(true, 'draft')).toBe(true);
    expect(canToggleEditMode(true, 'archived')).toBe(false);
    expect(canToggleEditMode(false, 'active')).toBe(false);

    expect(saveStatusLabel(initialEditorState(1))).toBe('');
    expect(saveStatusLabel({ ...initialEditorState(1), mode: 'SAVING' })).toBe('保存中…');
    const savedAt = new Date(2026, 11, 20, 14, 32, 10).getTime();
    expect(formatSavedTime(savedAt)).toBe('14:32');
    expect(saveStatusLabel({ ...initialEditorState(1), mode: 'EDIT', dirty: false, savedAt })).toBe(
      '已保存 14:32',
    );
  });
});
