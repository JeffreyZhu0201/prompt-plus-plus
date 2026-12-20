import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { nanoid } from 'nanoid';

import { ensureIndexes } from '../lib/db/indexes';
import { Category, Membership, PromptTemplate, User, Workspace } from '../lib/db/models';
import { parse, render, toBlocks } from '../lib/prompt/blocks';
import { loadEnvFile } from './lib/load-env';
import { SEED_TEMPLATES } from './seed-data';

loadEnvFile();

const SEED_EMAIL = process.env.SEED_EMAIL ?? 'seed@promptpp.local';
const SEED_PASSWORD = process.env.SEED_PASSWORD ?? 'promptpp-seed-2026';
const SEED_WORKSPACE_SLUG = 'ws-demo-seed';
const SEED_WORKSPACE_NAME = 'Prompt++ 示例空间';
const ROOT_CATEGORIES = [
  { name: '我的模板', sortOrder: 100 },
  { name: '写作', sortOrder: 200 },
  { name: '工作', sortOrder: 300 },
];

async function seed() {
  await ensureIndexes();

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
  const user = await User.findOneAndUpdate(
    { email: SEED_EMAIL },
    {
      $setOnInsert: {
        email: SEED_EMAIL,
        passwordHash,
        name: '示例用户',
        avatarColor: 'sage',
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  const workspace = await Workspace.findOneAndUpdate(
    { slug: SEED_WORKSPACE_SLUG },
    {
      $setOnInsert: {
        name: SEED_WORKSPACE_NAME,
        slug: SEED_WORKSPACE_SLUG,
        ownerId: user._id,
        isPersonal: true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  await Membership.updateOne(
    { workspaceId: workspace._id, userId: user._id },
    {
      $setOnInsert: {
        workspaceId: workspace._id,
        userId: user._id,
        role: 'owner',
      },
    },
    { upsert: true },
  );

  const categories = new Map<string, mongoose.Types.ObjectId>();
  for (const item of ROOT_CATEGORIES) {
    const existing = await Category.findOne({
      workspaceId: workspace._id,
      parentId: null,
      name: item.name,
      deletedAt: null,
    });
    if (existing) {
      categories.set(item.name, existing._id);
      continue;
    }
    const created = await Category.create({
      workspaceId: workspace._id,
      parentId: null,
      name: item.name,
      path: item.name,
      depth: 0,
      sortOrder: item.sortOrder,
      createdBy: user._id,
      updatedBy: user._id,
    });
    categories.set(item.name, created._id);
  }

  if (!workspace.settings.defaultCategoryId) {
    await Workspace.updateOne(
      { _id: workspace._id },
      { $set: { 'settings.defaultCategoryId': categories.get('我的模板') } },
    );
  }

  let inserted = 0;
  for (const template of SEED_TEMPLATES) {
    const existing = await PromptTemplate.findOne({
      workspaceId: workspace._id,
      title: template.title,
      deletedAt: null,
    });
    if (existing) continue;

    const categoryId = categories.get(template.category);
    if (!categoryId) throw new Error(`种子分类缺失：${template.category}`);

    const content = parse(template.raw, { meta: template.meta });
    await PromptTemplate.create({
      workspaceId: workspace._id,
      categoryId,
      title: template.title,
      description: template.description,
      blocks: toBlocks(content, () => nanoid(12)),
      rawTemplate: render(content),
      tags: template.tags,
      createdBy: user._id,
      updatedBy: user._id,
    });
    inserted += 1;
  }

  // 重算 templateCount，保证重复执行也收敛到真实值
  for (const [name, categoryId] of categories) {
    const count = await PromptTemplate.countDocuments({
      workspaceId: workspace._id,
      categoryId,
      deletedAt: null,
    });
    await Category.updateOne({ _id: categoryId }, { $set: { templateCount: count } });
    console.log(`  ${name}: ${count} 个模板`);
  }

  console.log(
    [
      '',
      '✓ 种子数据就绪（可重复执行，不重复插入）',
      `  用户：${SEED_EMAIL}（密码由 SEED_PASSWORD 决定；默认值见 README）`,
      `  工作区：${workspace.name} (${workspace.slug})`,
      `  分类：${ROOT_CATEGORIES.map((item) => item.name).join(' / ')}`,
      `  模板：${SEED_TEMPLATES.length} 条（本次新增 ${inserted} 条）`,
    ].join('\n'),
  );
}

seed()
  .catch((error: unknown) => {
    console.error('✗ db:seed 失败：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect().catch(() => undefined);
  });
