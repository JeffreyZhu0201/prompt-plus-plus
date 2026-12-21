'use client';

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';

import { findBlankTokens, tokenAt } from '@/lib/prompt/tokens';

export type TokenAnchor = { top: number; left: number };

export type SourceEditorProps = {
  value: string;
  onChange: (value: string) => void;
  onTokenClick?: (key: string, anchor: TokenAnchor) => void;
  onCompositionChange?: (composing: boolean) => void;
  ariaLabel?: string;
};

/**
 * CodeMirror 6 源码编辑器（PLAN §3.4.4 / §6.5）：
 * - 纯文本、lineWrapping，无 Markdown 语法高亮；
 * - 仅高亮 `{{key}}` token（`cm-blank-token` chip）；
 * - 点击 token 回传 key 与相对编辑区锚点，打开元数据浮层；
 * - IME 组合期（compositionstart→compositionend）不回调 onChange（暂停解析与自动保存）。
 *
 * 本模块只通过 `next/dynamic(..., { ssr:false })` 加载，不进入首屏 bundle。
 */

function buildDecorations(text: string): DecorationSet {
  const tokens = findBlankTokens(text);
  if (tokens.length === 0) return Decoration.none;
  const ranges = tokens.map((token) =>
    Decoration.mark({
      class: 'cm-blank-token',
      attributes: { 'data-blank-key': token.key },
    }).range(token.from, token.to),
  );
  return Decoration.set(ranges, true);
}

const blankTokenPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view.state.doc.toString());
    }

    update(update: ViewUpdate) {
      if (update.docChanged) {
        this.decorations = buildDecorations(update.state.doc.toString());
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

export function SourceEditor({
  value,
  onChange,
  onTokenClick,
  onCompositionChange,
  ariaLabel = '模板源码编辑器',
}: SourceEditorProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onTokenClickRef = useRef(onTokenClick);
  const onCompositionRef = useRef(onCompositionChange);
  const valueRef = useRef(value);
  onChangeRef.current = onChange;
  onTokenClickRef.current = onTokenClick;
  onCompositionRef.current = onCompositionChange;
  valueRef.current = value;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let composing = false;

    const extensions = [
      history(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({
        'aria-label': ariaLabel,
        'aria-multiline': 'true',
        spellcheck: 'false',
        autocapitalize: 'off',
      }),
      blankTokenPlugin,
      EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        if (composing) return;
        onChangeRef.current(update.state.doc.toString());
      }),
      EditorView.domEventHandlers({
        compositionstart() {
          composing = true;
          onCompositionRef.current?.(true);
        },
        compositionend(_event, view) {
          composing = false;
          onCompositionRef.current?.(false);
          onChangeRef.current(view.state.doc.toString());
        },
        mousedown(event, view) {
          if (event.button !== 0) return false;
          const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
          if (pos === null) return false;
          const token = tokenAt(findBlankTokens(view.state.doc.toString()), pos);
          if (!token || !onTokenClickRef.current) return false;

          const coords = view.coordsAtPos(token.from);
          const rootRect = root.getBoundingClientRect();
          const anchor = coords
            ? {
                top: coords.bottom - rootRect.top + 4,
                left: Math.max(0, coords.left - rootRect.left),
              }
            : { top: 8, left: 0 };
          event.preventDefault();
          onTokenClickRef.current(token.key, anchor);
          return true;
        },
      }),
    ];

    const state = EditorState.create({ doc: valueRef.current, extensions });
    const view = new EditorView({ state, parent: root });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // 仅挂载时创建一次 EditorView；回调与初始值经 ref 读取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
    });
  }, [value]);

  return <div ref={rootRef} className="source-editor" data-testid="source-editor" />;
}
