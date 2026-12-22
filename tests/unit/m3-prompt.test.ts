import { describe, expect, it } from 'vitest';

import { LIMITS } from '@/lib/limits';
import { contentHash, normalizeForHash, sha256Hex } from '@/lib/prompt/hash';
import {
  cloneDraftBlocks,
  sanitizeBlocksForSave,
  templateLimitMessages,
} from '@/components/workbench/use-prompt-editor';
import type { PromptBlock } from '@/lib/workbench/types';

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

describe('行内编辑 blocks 规范化（2026-12-22 优化）', () => {
  it('cloneDraftBlocks 深拷贝并补齐缺失 id', () => {
    const blocks: PromptBlock[] = [
      { type: 'text', text: '你好 ' },
      {
        type: 'blank',
        key: 'name',
        label: '名称',
        input: 'select',
        options: ['甲', '乙'],
        required: true,
      },
    ];
    const cloned = cloneDraftBlocks(blocks);
    expect(cloned).not.toBe(blocks);
    expect(cloned.every((block) => typeof block.id === 'string' && block.id.length > 0)).toBe(true);
    const clonedBlank = cloned[1] as Extract<PromptBlock, { type: 'blank' }>;
    expect(clonedBlank.options).not.toBe(
      (blocks[1] as Extract<PromptBlock, { type: 'blank' }>).options,
    );
  });

  it('sanitizeBlocksForSave 丢弃空文本、合并相邻文本并移除 required 语义', () => {
    const blocks: PromptBlock[] = [
      { id: 't1', type: 'text', text: '请为 ' },
      { id: 't2', type: 'text', text: '' },
      { id: 't3', type: 'text', text: '产品 ' },
      { id: 'b1', type: 'blank', key: 'product', label: '', input: 'short', required: true },
      {
        id: 'b2',
        type: 'blank',
        key: 'style',
        label: '风格',
        input: 'long',
        maxLength: 4000,
        required: true,
      },
      {
        id: 'b3',
        type: 'blank',
        key: 'tone',
        label: '语气',
        input: 'select',
        options: ['克制', '活泼'],
        required: true,
      },
    ];
    const cleaned = sanitizeBlocksForSave(blocks);
    expect(cleaned).toHaveLength(4);
    expect(cleaned[0]).toMatchObject({ type: 'text', text: '请为 产品 ' });
    expect(cleaned[1]).toMatchObject({
      type: 'blank',
      key: 'product',
      label: 'product',
      required: false,
      maxLength: 200,
    });
    expect(cleaned[2]).toMatchObject({ type: 'blank', key: 'style', required: false });
    expect(cleaned[3]).toMatchObject({
      type: 'blank',
      key: 'tone',
      options: ['克制', '活泼'],
      required: false,
    });
    // 必填字段仍保留在数据层以兼容旧数据/服务端 schema
    expect((cleaned[1] as Extract<PromptBlock, { type: 'blank' }>).required).toBe(false);
  });

  it('报告 raw/block/blank 限额提示', () => {
    expect(templateLimitMessages('短', [])).toEqual([]);
    const tooLongRaw = ' a'.repeat(LIMITS.rawTemplate);
    expect(templateLimitMessages(tooLongRaw, [])[0]).toContain('32,768');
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
