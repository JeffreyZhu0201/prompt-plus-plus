import { parseOrThrow } from '@/lib/api/error';
import { jsonResponse, readJson, route } from '@/lib/api/handler';
import { toWorkspaceDto } from '@/lib/api/dto';
import { requireUser } from '@/lib/auth/guards';
import { workspaceCreateSchema } from '@/lib/schemas/workspace';
import { createWorkspaceForUser, listWorkspacesForUser } from '@/lib/services/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/workspaces → {items:[{id,name,slug,role}]} */
export const GET = route(async () => {
  const user = await requireUser();
  return jsonResponse({ items: await listWorkspacesForUser(user.id) });
});

/** POST /api/v1/workspaces → 201 {workspace} */
export const POST = route(async (request) => {
  const user = await requireUser();
  const input = parseOrThrow(workspaceCreateSchema, await readJson(request));
  const { workspace, role } = await createWorkspaceForUser(user.id, input.name);
  return jsonResponse(
    {
      workspace: toWorkspaceDto(workspace),
      role,
    },
    201,
  );
});
