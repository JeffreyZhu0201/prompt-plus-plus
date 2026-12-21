import { describe, expect, it } from 'vitest';

import { parse, render, normalize } from '@/lib/prompt/blocks';
import { contentHash, normalizeForHash, sha256Hex } from '@/lib/prompt/hash';
import { findBlankTokens, tokenAt } from '@/lib/prompt/tokens';
import { LIMITS } from '@/lib/limits';
import {
  deriveDraftBlocks,
  metaFromBlocks,
  templateLimitMessages,
  toBlocksReusing,
} from '@/components/workbench/use-prompt-editor';
import type { PromptBlock } from '@/lib/workbench/types';
import type { Block } from '@/lib/prompt/types';

describe('content hash (PLAN §3.5.3)', () => {
  it('matches SHA-256 vectors and normalizes CRLF/trim only', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('中文🎉')).toHaveLength(64);
    expect(normalizeForHash('  a\r\nb  ')).toBe('a\nb');
    expect(contentHash('  a\r\nb  ')).toBe(contentHash('a\nb'));
    // 不做 Unicode 归一化：全角与半角不同
    expect(contentHash('Ａ')).not.toBe(contentHash('A'));
  });

  it('is deterministic across server/client shared implementation', () => {
    const text = '请为 咖啡 写一段介绍。';
    expect(contentHash(text)).toBe(contentHash(`${text}\r\n`.trim()));
    expect(contentHash(text)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('findBlankTokens / tokenAt (PLAN §3.4.4 / §6.5)', () => {
  it('finds tokens and their offsets', () => {
    const text = '请为 {{product}} 写 {{style}}。';
    const tokens = findBlankTokens(text);
    expect(tokens.map((token) => token.key)).toEqual(['product', 'style']);
    expect(text.slice(tokens[0].from, tokens[0].to)).toBe('{{product}}');
    expect(tokenAt(tokens, tokens[1].from + 1)?.key).toBe('style');
    expect(tokenAt(tokens, 0)).toBeNull();
  });

  it('skips escaped literal braces and invalid keys', () => {
    expect(findBlankTokens('\\{{not}} and {{ok}}')).toEqual([{ from: 13, to: 19, key: 'ok' }]);
    expect(findBlankTokens('\\\\{{ok}}').map((token) => token.key)).toEqual(['ok']);
    expect(findBlankTokens('{{1bad}} {{a}} {{unterminated')).toEqual([]);
    expect(findBlankTokens('{{key_1-ab}}').map((token) => token.key)).toEqual(['key_1-ab']);
  });
});

describe('draft blocks derivation & metadata', () => {
  it('keeps stable ids when content is edited', () => {
    const blocks: PromptBlock[] = [
      { id: 't1', type: 'text', text: '请为 ' },
      { id: 'b1', type: 'blank', key: 'product', label: '产品', input: 'short', required: true },
      { id: 't2', type: 'text', text: ' 写介绍' },
    ];
    const meta = metaFromBlocks(blocks);
    const derived = deriveDraftBlocks('请为 {{product}} 写介绍', meta, blocks);
    expect(derived.map((block) => block.id)).toEqual(['t1', 'b1', 't2']);

    const appended = deriveDraftBlocks('请为 {{product}} 写介绍 {{tone}}', meta, derived);
    expect(appended[0].id).toBe('t1');
    expect(appended[1].id).toBe('b1');
    const tone = appended.find((block) => block.type === 'blank' && block.key === 'tone');
    expect(tone).toMatchObject({ label: 'tone', input: 'short', required: true });
    expect(tone?.id).toBeTruthy();
  });

  it('toBlocksReusing reuses matching text/key blocks', () => {
    const previous: PromptBlock[] = [
      { id: 'oldBlank', type: 'blank', key: 'name', label: '名称', input: 'short', required: true },
    ];
    const content = normalize(parse('你好 {{name}}'));
    const blocks = toBlocksReusing(content, previous);
    expect(blocks.map((block) => block.type)).toEqual(['text', 'blank']);
    expect(blocks[1].id).toBe('oldBlank');
  });

  it('normalizes blanks: label defaults to key, metadata survives round-trip', () => {
    const meta = {
      product: { label: '产品名称', hint: '如 Notion', input: 'short' as const, required: true },
      notes: { label: '备注', input: 'long' as const, required: false },
    };
    const blocks = deriveDraftBlocks('{{product}} 的 {{notes}}，再提 {{product}}', meta, []);
    const blanks = blocks.filter(
      (block): block is Extract<PromptBlock, { type: 'blank' }> => block.type === 'blank',
    );
    expect(blanks).toHaveLength(3);
    expect(blanks[0]).toMatchObject({ key: 'product', label: '产品名称', hint: '如 Notion' });
    expect(blanks[1]).toMatchObject({ key: 'notes', input: 'long', required: false });
    expect(blanks[2].key).toBe('product');
    // 再次解析同一源码时复用上一轮 id
    const again = deriveDraftBlocks('{{product}} 的 {{notes}}，再提 {{product}}', meta, blocks);
    expect(again.map((block) => block.id)).toEqual(blocks.map((block) => block.id));
    const stored = blocks as unknown as Block[];
    expect(render(parse(render(stored), { meta: metaFromBlocks(blocks) }))).toBe(render(stored));
  });

  it('reports raw/block/blank limit warnings', () => {
    expect(templateLimitMessages('短', [])).toEqual([]);
    expect(templateLimitMessages(' a'.repeat(LIMITS.rawTemplate), [])[0]).toContain('32,768');
    const manyBlanks: PromptBlock[] = Array.from({ length: LIMITS.blanks + 1 }, (_, i) => ({
      id: `b${i}`,
      type: 'blank' as const,
      key: `k${i}`,
      label: `k${i}`,
      input: 'short' as const,
      required: false,
    }));
    expect(templateLimitMessages('x', manyBlanks).join()).toContain('50');
    const manyBlocks: PromptBlock[] = Array.from({ length: LIMITS.blocks + 1 }, (_, i) => ({
      id: `t${i}`,
      type: 'text' as const,
      text: 'x',
    }));
    expect(templateLimitMessages('x', manyBlocks).join()).toContain('200');
  });
});
