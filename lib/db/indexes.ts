import type { Model } from 'mongoose';

import { connectDB } from './mongoose';
import {
  Category,
  CopyEvent,
  Membership,
  PromptTemplate,
  PromptVersion,
  User,
  Workspace,
} from './models';

/**
 * 索引清单与 §4.4 一一对应；生产环境 `autoIndex: false`，
 * 索引只由 `npm run db:indexes` 显式创建。
 */
type ExpectedIndex = {
  name: string;
  unique?: boolean;
  partial?: boolean;
};

const MODELS: Array<{ model: Model<unknown>; expected: ExpectedIndex[] }> = [
  {
    model: User as Model<unknown>,
    expected: [{ name: 'users_email_unique', unique: true }],
  },
  {
    model: Workspace as Model<unknown>,
    expected: [{ name: 'workspaces_slug_unique', unique: true }],
  },
  {
    model: Membership as Model<unknown>,
    expected: [
      { name: 'memberships_user_workspace_unique', unique: true },
      { name: 'memberships_workspace_role' },
    ],
  },
  {
    model: Category as Model<unknown>,
    expected: [
      { name: 'categories_workspace_parent_sort' },
      { name: 'categories_workspace_path' },
      { name: 'categories_workspace_parent_name_unique', unique: true, partial: true },
    ],
  },
  {
    model: PromptTemplate as Model<unknown>,
    expected: [
      { name: 'prompttemplates_workspace_category_updated' },
      { name: 'prompttemplates_workspace_category_sort' },
      { name: 'prompttemplates_workspace_status_updated' },
      { name: 'prompttemplates_workspace_title' },
      { name: 'prompttemplates_search' },
    ],
  },
  {
    model: PromptVersion as Model<unknown>,
    expected: [
      { name: 'promptversions_template_version_unique', unique: true },
      { name: 'promptversions_template_created' },
      { name: 'promptversions_template_hash' },
      { name: 'promptversions_template_deleted_created' },
    ],
  },
  {
    model: CopyEvent as Model<unknown>,
    expected: [
      { name: 'copyevents_template_created' },
      { name: 'copyevents_workspace_user_created' },
      { name: 'copyevents_template_request_unique', unique: true, partial: true },
    ],
  },
];

export type IndexReport = {
  collection: string;
  created: string[];
  indexes: Array<{
    name: string;
    key: Record<string, unknown>;
    unique: boolean;
    partial: boolean;
  }>;
  missing: string[];
};

/**
 * 幂等地创建并校验索引（`npm run db:indexes`）。
 *
 * - `createIndexes()` 对同名同定义的索引是 no-op；
 * - 创建后逐项核对名称、唯一性与 partial 标记；
 * - 任何缺失都抛错，避免脚本“看起来成功”。
 */
export async function ensureIndexes(): Promise<IndexReport[]> {
  await connectDB();
  const reports: IndexReport[] = [];

  for (const { model, expected } of MODELS) {
    const collection = model.collection;
    await model.createIndexes();
    const listed = await collection.indexes();

    const byName = new Map(listed.map((index) => [index.name, index]));
    const missing: string[] = [];

    for (const item of expected) {
      const found = byName.get(item.name);
      if (!found) {
        missing.push(item.name);
        continue;
      }
      if (item.unique && found.unique !== true) missing.push(`${item.name} (unique)`);
      if (item.partial && !('partialFilterExpression' in found)) {
        missing.push(`${item.name} (partial)`);
      }
    }

    reports.push({
      collection: collection.collectionName,
      created: listed.map((index) => index.name ?? '(unnamed)'),
      indexes: listed.map((index) => ({
        name: index.name ?? '(unnamed)',
        key: index.key as unknown as Record<string, unknown>,
        unique: index.unique === true,
        partial: 'partialFilterExpression' in index,
      })),
      missing,
    });
  }

  const failures = reports.flatMap((report) =>
    report.missing.map((name) => `${report.collection}: ${name}`),
  );
  if (failures.length > 0) {
    throw new Error(`索引校验失败：\n- ${failures.join('\n- ')}`);
  }

  return reports;
}

export function printIndexReport(
  reports: IndexReport[],
  log: (line: string) => void = console.log,
) {
  for (const report of reports) {
    log(`\n[${report.collection}]`);
    for (const index of report.indexes) {
      const flags = [index.unique ? 'unique' : null, index.partial ? 'partial' : null]
        .filter(Boolean)
        .join(', ');
      log(`  ${index.name}  ${JSON.stringify(index.key)}${flags ? `  (${flags})` : ''}`);
    }
  }
}
