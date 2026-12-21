import { dehydrate, HydrationBoundary } from '@tanstack/react-query';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { WorkbenchShell } from '@/components/workbench/workbench-shell';
import { toUserDto, type CategoryDto, type PromptDto } from '@/lib/api/dto';
import { isApiError } from '@/lib/api/error';
import type { TenantContext } from '@/lib/auth/guards';
import { getSessionUser } from '@/lib/auth/session';
import { connectDB } from '@/lib/db/mongoose';
import { Membership, User, Workspace } from '@/lib/db/models';
import {
  categoriesQueryOptions,
  makeQueryClient,
  meQueryOptions,
  promptQueryOptions,
  promptsInfiniteQueryOptions,
  versionsQueryOptions,
  type PromptInfiniteData,
} from '@/lib/query/client';
import { listCategoryTree } from '@/lib/services/categories';
import { getPrompt, listPrompts } from '@/lib/services/prompts';
import { listVersionsForMember } from '@/lib/services/versions';
import { listWorkspacesForUser } from '@/lib/services/workspaces';
import { findCategory, resolveCategory } from '@/lib/workbench/category-tree';
import type {
  CategoryNode,
  MeResponse,
  PromptDetail,
  PromptSummary,
  Role,
} from '@/lib/workbench/types';
import {
  SORT_ORDER,
  buildWorkbenchSearch,
  parseWorkbenchUrl,
  type WorkbenchUrlState,
} from '@/lib/workbench/url-state';

export const metadata: Metadata = { title: '工作台 · Prompt++' };
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

type WorkbenchPageProps = {
  params: Promise<{ workspaceSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function toCategoryNodes(nodes: CategoryDto[]): CategoryNode[] {
  return nodes.map((node) => ({
    id: node.id,
    parentId: node.parentId,
    name: node.name,
    path: node.path,
    depth: node.depth,
    sortOrder: node.sortOrder,
    templateCount: node.templateCount,
    children: toCategoryNodes(node.children ?? []),
  }));
}

/**
 * 工作台（PLAN §2.3 / §6.6 / §9.4）。
 *
 * 服务端：
 * 1. 校验会话、workspace slug 与成员身份（非成员 404，不泄露存在性）；
 * 2. 解析 URL query（c/p/q/sort/scope）并应用缺省：无效深链回退并提示；
 * 3. 用与客户端相同的 query key 写入初始数据（分类树、模板列表首页、模板详情、版本、me）；
 * 4. 通过 HydrationBoundary 交给客户端，后续切换只发客户端请求。
 */
export default async function WorkbenchPage({ params, searchParams }: WorkbenchPageProps) {
  const [{ workspaceSlug }, rawSearch] = await Promise.all([params, searchParams]);

  const user = await getSessionUser();
  if (!user) notFound();

  await connectDB();
  const workspace = await Workspace.findOne({ slug: workspaceSlug, archivedAt: null })
    .select('_id name slug settings')
    .lean();
  if (!workspace) notFound();

  const workspaceId = workspace._id.toString();
  const membership = await Membership.findOne({ workspaceId: workspace._id, userId: user.id })
    .select('role')
    .lean();
  if (!membership) notFound();

  const role = membership.role as Role;
  const ctx: TenantContext = { user, userId: user.id, workspaceId, role };
  const defaultCategoryId = workspace.settings?.defaultCategoryId?.toString() ?? null;

  const [userDoc, workspaces, rawTree] = await Promise.all([
    User.findById(user.id).lean(),
    listWorkspacesForUser(user.id),
    listCategoryTree(workspaceId),
  ]);
  if (!userDoc) notFound();
  const tree = toCategoryNodes(rawTree);

  const urlState: WorkbenchUrlState = parseWorkbenchUrl(rawSearch);
  let notice: 'stale' | null = null;

  // 先尝试解析 URL 中的模板（深链），再决定分类回退
  let prompt: PromptDto | null = null;
  if (urlState.p) {
    try {
      prompt = await getPrompt(ctx, urlState.p);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        notice = 'stale';
      } else {
        throw error;
      }
    }
  }

  let category: CategoryNode | null;
  if (urlState.c) {
    const found = findCategory(tree, urlState.c);
    if (found) {
      category = found;
    } else {
      notice = 'stale';
      category = resolveCategory(tree, null, defaultCategoryId).category;
    }
  } else if (prompt) {
    category =
      findCategory(tree, prompt.categoryId) ??
      resolveCategory(tree, null, defaultCategoryId).category;
  } else {
    category = resolveCategory(tree, null, defaultCategoryId).category;
  }

  const listParams = {
    workspaceId,
    categoryId: urlState.q ? null : (category?.id ?? null),
    q: urlState.q,
    sort: urlState.sort,
    includeChildren: urlState.scope === 'children',
  };

  const listResult = await listPrompts(ctx, {
    workspaceId,
    ...(listParams.categoryId ? { categoryId: listParams.categoryId } : {}),
    ...(listParams.q ? { q: listParams.q } : {}),
    includeChildren: listParams.includeChildren,
    sort: listParams.sort,
    order: SORT_ORDER[listParams.sort],
    limit: 20,
  });

  if (!prompt) {
    const first = listResult.items[0];
    if (first) {
      try {
        prompt = await getPrompt(ctx, first.id);
      } catch (error) {
        if (!(isApiError(error) && error.status === 404)) throw error;
      }
    }
  }

  const promptDetail = prompt ? (prompt as unknown as PromptDetail) : null;
  const listSummary = {
    items: listResult.items as PromptSummary[],
    nextCursor: listResult.nextCursor,
  };

  const queryClient = makeQueryClient();
  const meData: MeResponse = {
    user: toUserDto(userDoc),
    workspaces,
    preferences: { theme: userDoc.theme, bodySize: userDoc.bodySize },
  };
  queryClient.setQueryData(meQueryOptions().queryKey, meData);
  queryClient.setQueryData(categoriesQueryOptions(workspaceId).queryKey, tree);
  const infiniteData: PromptInfiniteData = {
    pages: [listSummary],
    pageParams: [null],
  };
  queryClient.setQueryData(promptsInfiniteQueryOptions(listParams).queryKey, infiniteData);

  if (promptDetail) {
    queryClient.setQueryData(promptQueryOptions(promptDetail.id).queryKey, promptDetail);
    const versions = await listVersionsForMember(ctx, promptDetail.id, { limit: 50 });
    queryClient.setQueryData(versionsQueryOptions(promptDetail.id).queryKey, versions);
  }

  const dehydratedState = dehydrate(queryClient);

  return (
    <HydrationBoundary state={dehydratedState}>
      <WorkbenchShell
        key={workspaceId}
        workspace={{ id: workspaceId, name: workspace.name, slug: workspace.slug }}
        role={role}
        userId={user.id}
        defaultCategoryId={defaultCategoryId}
        initialQueryString={buildWorkbenchSearch(urlState)}
        initialNotice={notice}
      />
    </HydrationBoundary>
  );
}
