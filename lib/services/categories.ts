import { nanoid } from 'nanoid';

import { ApiError } from '@/lib/api/error';
import { toCategoryDto, type CategoryDto } from '@/lib/api/dto';
import { connectDB } from '@/lib/db/mongoose';
import { Category, PromptTemplate, Workspace } from '@/lib/db/models';
import type { ICategory } from '@/lib/db/models';
import { LIMITS } from '@/lib/limits';

import type { CategoryReorderInput } from '@/lib/schemas/category';
import type { TenantContext } from '@/lib/auth/guards';
import { requireMembership } from '@/lib/auth/guards';

export type CategoryDoc = ICategory & { _id: { toString(): string } };

const MAX_DEPTH = LIMITS.categoryDepth;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function subtreeFilter(workspaceId: string, category: { _id: unknown; path: string }) {
  return {
    workspaceId,
    deletedAt: null,
    $or: [{ _id: category._id }, { path: { $regex: `^${escapeRegex(category.path)}/` } }],
  };
}

export async function listCategoryTree(workspaceId: string): Promise<CategoryDto[]> {
  await connectDB();
  const categories = await Category.find({ workspaceId, deletedAt: null })
    .sort({ sortOrder: 1, name: 1 })
    .lean();

  const nodes = new Map<string, CategoryDto>();
  for (const category of categories) {
    nodes.set(category._id.toString(), { ...toCategoryDto(category), children: [] });
  }

  const roots: CategoryDto[] = [];
  for (const category of categories) {
    const node = nodes.get(category._id.toString())!;
    const parentId = category.parentId?.toString();
    const parent = parentId ? nodes.get(parentId) : undefined;
    if (parent) parent.children!.push(node);
    else roots.push(node);
  }
  return roots;
}

/** 分类自身 + 所有层级的子分类 id。 */
export async function collectCategoryIds(
  workspaceId: string,
  category: { _id: unknown; path: string },
): Promise<string[]> {
  await connectDB();
  const categories = await Category.find(subtreeFilter(workspaceId, category)).select('_id').lean();
  return categories.map((item) => item._id.toString());
}

async function findCategory(workspaceId: string, categoryId: string): Promise<CategoryDoc> {
  const category = (await Category.findOne({
    _id: categoryId,
    workspaceId,
    deletedAt: null,
  }).lean()) as CategoryDoc | null;
  if (!category) throw new ApiError(404, 'NOT_FOUND');
  return category;
}

async function resolveParent(
  workspaceId: string,
  parentId: string | null | undefined,
): Promise<{ parentId: string | null; depth: number; pathPrefix: string }> {
  if (parentId === null || parentId === undefined) {
    return { parentId: null, depth: -1, pathPrefix: '' };
  }
  const parent = await Category.findOne({ _id: parentId, workspaceId, deletedAt: null }).lean();
  if (!parent) throw new ApiError(404, 'NOT_FOUND');
  if (parent.depth + 1 > MAX_DEPTH) {
    throw new ApiError(413, 'LIMIT_EXCEEDED', `分类层级最多 ${MAX_DEPTH + 1} 级`);
  }
  return { parentId: parent._id.toString(), depth: parent.depth, pathPrefix: parent.path };
}

async function assertNameAvailable(
  workspaceId: string,
  parentId: string | null,
  name: string,
  exceptId?: string,
): Promise<void> {
  const existing = await Category.findOne({
    workspaceId,
    parentId,
    name,
    deletedAt: null,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .select('_id')
    .lean();
  if (existing) throw new ApiError(409, 'CATEGORY_NAME_TAKEN');
}

function isDuplicateCategoryName(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

export async function createCategory(
  ctx: TenantContext,
  input: { workspaceId: string; parentId?: string | null; name: string; sortOrder?: number },
): Promise<CategoryDto> {
  await connectDB();
  const parent = await resolveParent(ctx.workspaceId, input.parentId);
  await assertNameAvailable(ctx.workspaceId, parent.parentId, input.name);

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const last = await Category.findOne({
      workspaceId: ctx.workspaceId,
      parentId: parent.parentId,
      deletedAt: null,
    })
      .sort({ sortOrder: -1 })
      .select('sortOrder')
      .lean();
    sortOrder = (last?.sortOrder ?? 0) + 10;
  }

  const path = parent.pathPrefix ? `${parent.pathPrefix}/${input.name}` : input.name;

  try {
    const category = await Category.create({
      workspaceId: ctx.workspaceId,
      parentId: parent.parentId,
      name: input.name,
      path,
      depth: parent.depth + 1,
      sortOrder,
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    });
    return toCategoryDto(category.toObject());
  } catch (error) {
    if (isDuplicateCategoryName(error)) throw new ApiError(409, 'CATEGORY_NAME_TAKEN');
    throw error;
  }
}

/**
 * 将分类（含子树）挂到新父级，更新 depth/path，并校验层级与同级重名。
 * patchCategory 与删除分类时的 relparent 共用。
 */
async function relocateCategory(
  ctx: TenantContext,
  category: CategoryDoc,
  target: { parentId: string | null; depth: number; pathPrefix: string },
): Promise<void> {
  const descendants = await Category.find({
    workspaceId: ctx.workspaceId,
    deletedAt: null,
    path: { $regex: `^${escapeRegex(category.path)}/` },
  })
    .select('_id path depth')
    .lean();

  const maxDescendantDepth = descendants.reduce(
    (max, item) => Math.max(max, item.depth),
    category.depth,
  );
  const newDepth = target.depth + 1;
  const delta = newDepth - category.depth;
  if (maxDescendantDepth + delta > MAX_DEPTH) {
    throw new ApiError(413, 'LIMIT_EXCEEDED', `分类层级最多 ${MAX_DEPTH + 1} 级`);
  }

  const newPath = target.pathPrefix ? `${target.pathPrefix}/${category.name}` : category.name;

  if (descendants.length > 0) {
    const operations = descendants.map((item) => ({
      updateOne: {
        filter: { _id: item._id, workspaceId: ctx.workspaceId },
        update: {
          $set: {
            depth: item.depth + delta,
            path: `${newPath}/${item.path.slice(category.path.length + 1)}`,
            updatedAt: new Date(),
          },
        },
      },
    }));
    await Category.bulkWrite(operations);
  }

  await Category.updateOne(
    { _id: category._id, workspaceId: ctx.workspaceId },
    {
      $set: {
        parentId: target.parentId,
        depth: newDepth,
        path: newPath,
        updatedAt: new Date(),
        updatedBy: ctx.userId,
      },
    },
  );
}

export async function patchCategory(
  ctx: TenantContext,
  categoryId: string,
  input: { name?: string; parentId?: string | null; sortOrder?: number },
): Promise<CategoryDto> {
  await connectDB();
  const category = await findCategory(ctx.workspaceId, categoryId);

  const currentParentId = category.parentId ? category.parentId.toString() : null;
  const parentChanged =
    input.parentId !== undefined && (input.parentId ?? null) !== currentParentId;
  const name = input.name ?? category.name;

  let target = {
    parentId: currentParentId,
    depth: category.depth - 1,
    pathPrefix: category.path.includes('/')
      ? category.path.slice(0, category.path.lastIndexOf('/'))
      : '',
  };

  if (parentChanged) {
    target = await resolveParent(ctx.workspaceId, input.parentId);

    if (target.parentId === category._id.toString()) {
      throw new ApiError(400, 'VALIDATION_FAILED', '不能将分类移到自己下面');
    }
    // 新父级不能位于当前分类的子树中
    if (category.path && target.pathPrefix.startsWith(`${category.path}/`)) {
      throw new ApiError(400, 'VALIDATION_FAILED', '不能将分类移到自己的子分类下');
    }
  }

  if (parentChanged || name !== category.name) {
    await assertNameAvailable(
      ctx.workspaceId,
      target.parentId,
      name,
      parentChanged ? undefined : category._id.toString(),
    );
  }

  try {
    if (parentChanged) {
      await relocateCategory(ctx, { ...category, name }, target);
    } else if (name !== category.name) {
      // 仅改名：同步更新自身与子树的 path
      const descendants = await Category.find({
        workspaceId: ctx.workspaceId,
        deletedAt: null,
        path: { $regex: `^${escapeRegex(category.path)}/` },
      })
        .select('_id path')
        .lean();
      const newPath = `${target.pathPrefix ? `${target.pathPrefix}/` : ''}${name}`;
      if (descendants.length > 0) {
        await Category.bulkWrite(
          descendants.map((item) => ({
            updateOne: {
              filter: { _id: item._id, workspaceId: ctx.workspaceId },
              update: {
                $set: {
                  path: `${newPath}/${item.path.slice(category.path.length + 1)}`,
                  updatedAt: new Date(),
                },
              },
            },
          })),
        );
      }
      await Category.updateOne(
        { _id: category._id, workspaceId: ctx.workspaceId },
        { $set: { name, path: newPath, updatedAt: new Date(), updatedBy: ctx.userId } },
      );
    }

    if (input.sortOrder !== undefined && input.sortOrder !== category.sortOrder) {
      await Category.updateOne(
        { _id: category._id, workspaceId: ctx.workspaceId },
        { $set: { sortOrder: input.sortOrder, updatedAt: new Date(), updatedBy: ctx.userId } },
      );
    }
  } catch (error) {
    if (isDuplicateCategoryName(error)) throw new ApiError(409, 'CATEGORY_NAME_TAKEN');
    throw error;
  }

  const updated = await Category.findOne({
    _id: category._id,
    workspaceId: ctx.workspaceId,
  }).lean();
  return toCategoryDto(updated!);
}

export type DeleteCategoryResult = { movedTemplates: number; deletedId: string };

export async function deleteCategory(
  ctx: TenantContext,
  categoryId: string,
  strategy?: 'reparent' | 'archive',
): Promise<DeleteCategoryResult> {
  await connectDB();
  const category = await findCategory(ctx.workspaceId, categoryId);
  const subtree = subtreeFilter(ctx.workspaceId, category);

  const categories = await Category.find(subtree).select('_id path depth parentId').lean();
  const categoryIds = categories.map((item) => item._id);
  const templateCount = await PromptTemplate.countDocuments({
    workspaceId: ctx.workspaceId,
    categoryId: { $in: categoryIds },
    deletedAt: null,
  });

  const directChildren = categories.filter(
    (item) => item.parentId?.toString() === category._id.toString(),
  );
  if (!strategy && (templateCount > 0 || directChildren.length > 0)) {
    throw new ApiError(409, 'CATEGORY_NOT_EMPTY');
  }
  if (strategy === 'reparent') {
    let fallback = category.parentId?.toString() ?? null;
    if (!fallback || categoryIds.some((id) => id.toString() === fallback)) {
      const workspace = await Workspace.findById(ctx.workspaceId).lean();
      const defaultCategoryId = workspace?.settings?.defaultCategoryId?.toString() ?? null;
      const defaultIsUsable =
        defaultCategoryId !== null &&
        !categoryIds.some((id) => id.toString() === defaultCategoryId);
      if (defaultIsUsable) {
        fallback = defaultCategoryId;
      } else {
        // 默认分类本身在被删子树中：退到子树外的第一个根分类
        const otherRoot = await Category.findOne({
          workspaceId: ctx.workspaceId,
          parentId: null,
          deletedAt: null,
          _id: { $nin: categoryIds },
        })
          .sort({ sortOrder: 1 })
          .select('_id')
          .lean();
        fallback = otherRoot?._id.toString() ?? null;
      }
    }

    if (templateCount > 0) {
      if (!fallback) {
        // 根分类且没有其他可落点：不丢模板
        throw new ApiError(409, 'CATEGORY_NOT_EMPTY', '没有可接收模板的上级分类');
      }
      await PromptTemplate.updateMany(
        { workspaceId: ctx.workspaceId, categoryId: { $in: categoryIds }, deletedAt: null },
        {
          $set: {
            categoryId: fallback,
            updatedAt: new Date(),
            updatedBy: ctx.userId,
          },
          $inc: { rev: 1 },
        },
      );
    }

    // 子分类上移到被删分类的父级（或默认分类）；无落点时提升为顶级
    const target = await resolveParent(ctx.workspaceId, fallback);
    for (const child of directChildren) {
      const childDoc = await findCategory(ctx.workspaceId, child._id.toString());
      await relocateCategory(ctx, childDoc, target);
    }
  }

  if (strategy === 'archive') {
    const now = new Date();
    await PromptTemplate.updateMany(
      { workspaceId: ctx.workspaceId, categoryId: { $in: categoryIds }, deletedAt: null },
      { $set: { deletedAt: now, updatedAt: now, updatedBy: ctx.userId }, $inc: { rev: 1 } },
    );
    await Category.updateMany(
      { _id: { $in: categoryIds }, workspaceId: ctx.workspaceId },
      { $set: { deletedAt: now, updatedAt: now, updatedBy: ctx.userId } },
    );
  } else {
    await Category.updateOne(
      { _id: category._id, workspaceId: ctx.workspaceId },
      { $set: { deletedAt: new Date(), updatedAt: new Date(), updatedBy: ctx.userId } },
    );
  }

  await refreshTemplateCounts(ctx.workspaceId);
  return {
    movedTemplates: templateCount,
    deletedId: category._id.toString(),
  };
}

/** 按未删除模板数重算全部分类的 templateCount（避免增量计数漂移）。 */
export async function refreshTemplateCounts(workspaceId: string): Promise<void> {
  await connectDB();
  const counts = await PromptTemplate.aggregate<{ _id: string; count: number }>([
    { $match: { workspaceId, deletedAt: null } },
    { $group: { _id: '$categoryId', count: { $sum: 1 } } },
  ]);
  const countByCategory = new Map(counts.map((item) => [item._id.toString(), item.count]));

  const categories = await Category.find({ workspaceId, deletedAt: null }).select('_id').lean();
  if (categories.length === 0) return;

  await Category.bulkWrite(
    categories.map((category) => ({
      updateOne: {
        filter: { _id: category._id },
        update: { $set: { templateCount: countByCategory.get(category._id.toString()) ?? 0 } },
      },
    })),
  );
}

/** 给测试与 M3 使用：跨租户读取分类一律 404（含格式非法）。 */
export async function findCategoryForMember(
  ctx: TenantContext,
  categoryId: string,
): Promise<CategoryDoc> {
  return findCategory(ctx.workspaceId, categoryId);
}

export function newBlockId(): string {
  return nanoid(12);
}

/**
 * 从分类 id 反查租户并校验成员身份；非成员/不存在一律 404。
 * PATCH/DELETE /categories/:id 不带 workspaceId，靠它拿到上下文。
 */
export async function categoryContext(categoryId: string): Promise<TenantContext> {
  await connectDB();
  const category = await Category.findOne({ _id: categoryId, deletedAt: null })
    .select('workspaceId')
    .lean();
  if (!category) throw new ApiError(404, 'NOT_FOUND');
  return requireMembership(category.workspaceId.toString());
}

/**
 * POST /api/v1/categories/reorder（editor+）：
 * 同一父级下全部未删除分类的批量手动排序；`orderedIds` 必须恰好覆盖该父级全部分类。
 * 成功后将 sortOrder 写为 (index + 1) * 100（不改动 name/path/depth）。
 */
export async function reorderCategories(
  ctx: TenantContext,
  input: CategoryReorderInput,
): Promise<{ items: Array<{ id: string; sortOrder: number }> }> {
  await connectDB();
  const parentId = input.parentId ?? null;
  if (parentId) {
    const parent = await Category.findOne({
      _id: parentId,
      workspaceId: ctx.workspaceId,
      deletedAt: null,
    })
      .select('_id')
      .lean();
    if (!parent) throw new ApiError(404, 'NOT_FOUND');
  }

  const unique = new Set(input.orderedIds);
  if (unique.size !== input.orderedIds.length) {
    throw new ApiError(400, 'VALIDATION_FAILED', '排序列表包含重复分类', {
      fields: { orderedIds: '排序列表包含重复分类' },
    });
  }

  const siblings = await Category.find({
    workspaceId: ctx.workspaceId,
    parentId: parentId ?? null,
    deletedAt: null,
  })
    .select('_id')
    .lean();

  if (
    siblings.length !== input.orderedIds.length ||
    !siblings.every((item) => unique.has(item._id.toString()))
  ) {
    throw new ApiError(400, 'VALIDATION_FAILED', '排序列表必须包含同级全部分类', {
      fields: { orderedIds: '排序列表必须包含同级全部分类' },
    });
  }

  const items = input.orderedIds.map((id, index) => ({ id, sortOrder: (index + 1) * 100 }));
  const now = new Date();
  await Category.bulkWrite(
    items.map((item) => ({
      updateOne: {
        filter: { _id: item.id, workspaceId: ctx.workspaceId, deletedAt: null },
        update: {
          $set: {
            sortOrder: item.sortOrder,
            updatedAt: now,
            updatedBy: ctx.userId,
          },
        },
      },
    })) as unknown as Parameters<typeof Category.bulkWrite>[0],
  );
  return { items };
}
