import { describe, expect, it } from 'vitest';

import { BLANK_KEY_PATTERN } from '@/lib/db/models/constants';
import { compile } from '@/lib/prompt/compile';
import { parse, render } from '@/lib/prompt/blocks';
import { SEED_TEMPLATES } from '@/lib/seed/templates';

describe('M4 内置 6 条示例模板', () => {
  it('covers 周报 / 商品文案 / 邮件润色 / 会议纪要 / 面试题 / 小红书文案', () => {
    expect(SEED_TEMPLATES.map((item) => item.title)).toEqual([
      '周报生成',
      '商品文案',
      '邮件润色',
      '会议纪要',
      '面试题',
      '小红书文案',
    ]);
  });

  it.each(SEED_TEMPLATES.map((item) => [item.title, item] as const))(
    '%s：blocks 合法、空位元数据完整且可编译',
    (_title, template) => {
      expect(['我的模板', '写作', '工作']).toContain(template.category);
      expect(template.description.length).toBeGreaterThan(0);
      expect(template.tags.length).toBeGreaterThan(0);
      expect(template.raw.trim().length).toBeGreaterThan(0);

      const content = parse(template.raw, { meta: template.meta });
      expect(render(content)).toBe(template.raw);
      const blanks = content.filter((block) => block.type === 'blank');
      expect(blanks.length).toBeGreaterThan(0);
      const text = content.filter((block) => block.type === 'text');
      expect(text.length).toBeGreaterThan(0);

      const keys = new Set(blanks.map((block) => block.key));
      for (const key of keys) {
        expect(key).toMatch(BLANK_KEY_PATTERN);
        const meta = template.meta[key];
        expect(meta).toBeTruthy();
        expect(meta.label && meta.label.length > 0).toBe(true);
        expect(meta.label!.length).toBeLessThanOrEqual(24);
        expect(['short', 'long', 'select']).toContain(meta.input);
        if (meta.input === 'select') {
          expect(meta.options?.length ?? 0).toBeGreaterThan(0);
        }
      }

      const values: Record<string, string> = {};
      for (const block of blanks) {
        const meta = template.meta[block.key];
        values[block.key] = block.defaultValue ?? meta.options?.[0] ?? meta.label ?? block.key;
      }
      const result = compile(content, values);
      expect(result.missing).toEqual([]);
      expect(result.compiledText.trim().length).toBeGreaterThan(0);
    },
  );
});
