// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SourceEditor } from '@/components/workbench/source-editor';

afterEach(() => {
  cleanup();
});

describe('SourceEditor (CodeMirror 6)', () => {
  it('renders content, highlights {{key}} tokens and skips escaped braces', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <SourceEditor value={'请为 {{product}} 写 {{tone}}，字面量 \\{{raw}}'} onChange={onChange} />,
    );
    await waitFor(() => {
      expect(container.querySelector('.cm-editor')).toBeTruthy();
    });
    const tokens = Array.from(container.querySelectorAll('.cm-blank-token'));
    expect(tokens.map((node) => node.textContent)).toEqual(['{{product}}', '{{tone}}']);
    expect(container.querySelector('[aria-label="模板源码编辑器"]')).toBeTruthy();
  });

  it('pauses onChange during IME composition and emits on compositionend', async () => {
    const onChange = vi.fn();
    const { container } = render(<SourceEditor value="hello" onChange={onChange} />);
    await waitFor(() => expect(container.querySelector('.cm-editor')).toBeTruthy());
    const content = container.querySelector('.cm-content') as HTMLElement;
    content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    // compositionend 时回传当前文档
    expect(onChange).toHaveBeenCalledWith('hello');
  });
});
