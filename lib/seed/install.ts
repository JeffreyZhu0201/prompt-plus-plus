import { nanoid } from 'nanoid';
import type { Types } from 'mongoose';

import { Category, PromptTemplate } from '@/lib/db/models';
import { parse, render, toBlocks } from '@/lib/prompt/blocks';

import { SEED_TEMPLATES } from './templates';

export type SeedCategoryRef = {
  id: Types.ObjectId | string;
  name: string;
};

export type InstallBuiltinTemplatesInput = {
  workspaceId: Types.ObjectId | string;
  userId: Types.ObjectId | string;
  categories: SeedCategoryRef[];
};

export type InstallBuiltinTemplatesResult = {
  created: number;
  skipped: number;
  templateIds: Types.ObjectId[];
};

/**
 * 把 6 条内置示例模板写入指定 workspace（幂等：同 workspace 下同标题未删除则跳过）。
 *
 * - 注册时调用：模板复制到新用户自己的 workspace，`workspaceId` 归属该用户，
 *   不引入跨租户读取，也不新建全局共享 workspace；
 * - `db:seed` 调用：写入演示工作区；
 * - 写完后重算受影响分类的 `templateCount`。
 */
export async function installBuiltinTemplates(
  input: InstallBuiltinTemplatesInput,
): Promise<InstallBuiltinTemplatesResult> {
  const categoryByName = new Map(input.categories.map((item) => [item.name, item]));
  const templateIds: Types.ObjectId[] = [];
  const nextSortOrder = new Map<string, number>();
  let created = 0;
  let skipped = 0;

  for (const template of SEED_TEMPLATES) {
    const category = categoryByName.get(template.category);
    if (!category) throw new Error(`种子分类缺失：${template.category}`);

    const existing = await PromptTemplate.findOne({
      workspaceId: input.workspaceId,
      title: template.title,
      deletedAt: null,
    })
      .select('_id')
      .lean();
    if (existing) {
      skipped += 1;
      continue;
    }

    const content = parse(template.raw, { meta: template.meta });
    const categoryKey = String(category.id);
    let sortOrder = nextSortOrder.get(categoryKey);
    if (sortOrder === undefined) {
      const last = await PromptTemplate.findOne({
        workspaceId: input.workspaceId,
        categoryId: category.id,
        deletedAt: null,
      })
        .sort({ sortOrder: -1 })
        .select('sortOrder')
        .lean();
      sortOrder = (last?.sortOrder ?? 0) + 100;
    }
    nextSortOrder.set(categoryKey, sortOrder + 100);
    const doc = await PromptTemplate.create({
      workspaceId: input.workspaceId,
      categoryId: category.id,
      sortOrder,
      title: template.title,
      description: template.description,
      blocks: toBlocks(content, () => nanoid(12)),
      rawTemplate: render(content),
      tags: template.tags,
      createdBy: input.userId,
      updatedBy: input.userId,
    });
    templateIds.push(doc._id as Types.ObjectId);
    created += 1;
  }

  for (const category of input.categories) {
    const count = await PromptTemplate.countDocuments({
      workspaceId: input.workspaceId,
      categoryId: category.id,
      deletedAt: null,
    });
    await Category.updateOne({ _id: category.id }, { $set: { templateCount: count } });
  }

  return { created, skipped, templateIds };
}
