import { ApiError, parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route, type RouteContext } from '@/lib/api/handler';
import { toWorkspaceDto } from '@/lib/api/dto';
import { assertOwner, requireMembership } from '@/lib/auth/guards';
import { connectDB } from '@/lib/db/mongoose';
import { Category, Membership, Workspace } from '@/lib/db/models';
import { workspacePatchSchema } from '@/lib/schemas/workspace';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Params = { id: string };

/** GET /api/v1/workspaces/:id → {workspace, role, memberCount} */
export const GET = route<Params>(async (_request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await requireMembership(id);

  await connectDB();
  const [workspace, memberCount] = await Promise.all([
    Workspace.findOne({ _id: id, archivedAt: null }).lean(),
    Membership.countDocuments({ workspaceId: id }),
  ]);
  if (!workspace) throw new ApiError(404, 'NOT_FOUND');

  return jsonResponse({
    workspace: toWorkspaceDto(workspace),
    role: ctx.role,
    memberCount,
  });
});

/** PATCH /api/v1/workspaces/:id（owner）→ {workspace} */
export const PATCH = route<Params>(async (request, context: RouteContext<Params>) => {
  const { id } = await context.params;
  const ctx = await requireMembership(id);
  assertOwner(ctx.role);

  const input = parseOrThrow(workspacePatchSchema, await readJson(request));
  await connectDB();

  const updates: Record<string, unknown> = {};
  if (input.name !== undefined) updates.name = input.name;
  if (input.settings?.defaultCategoryId !== undefined) {
    const categoryId = input.settings.defaultCategoryId;
    if (categoryId !== null) {
      const category = await Category.exists({
        _id: categoryId,
        workspaceId: id,
        deletedAt: null,
      });
      if (!category) throw new ApiError(404, 'NOT_FOUND');
    }
    updates['settings.defaultCategoryId'] = categoryId;
  }

  const workspace = await Workspace.findOneAndUpdate(
    { _id: id, archivedAt: null },
    { $set: updates },
    { new: true },
  ).lean();
  if (!workspace) throw new ApiError(404, 'NOT_FOUND');

  return jsonResponse({ workspace: toWorkspaceDto(workspace) });
});
