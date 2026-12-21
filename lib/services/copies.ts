import type { Types } from 'mongoose';

import { ApiError } from '@/lib/api/error';
import { connectDB } from '@/lib/db/mongoose';
import { CopyEvent, PromptTemplate, PromptVersion } from '@/lib/db/models';
import type { PromptDoc } from '@/lib/services/prompts';
import { compile } from '@/lib/prompt/compile';
import { normalize } from '@/lib/prompt/blocks';
import { contentHash as computeContentHash } from '@/lib/prompt/hash';
import type { Block, BlockContent } from '@/lib/prompt/types';
import { LIMITS } from '@/lib/limits';
import type { TenantContext } from '@/lib/auth/guards';
import type { CopyCreateInput } from '@/lib/schemas/prompt';

/**
 * 「存档并复制」服务端（PLAN §3.5.2 / §3.5.3 / §5.3，Q-07）。
 *
 * - 必须携带当前 `rev`（不匹配 → 409 REV_CONFLICT，须先保存最新模板）；
 * - 服务端重新编译，不信任 clientContentHash；
 * - 内容哈希与最新未删除版本相同 → 只插 CopyEvent + copyCount++，返回 200；
 * - 否则分配 versionNo（只增、可留空洞）、插入不可变 PromptVersion、更新
 *   lastVersionNo / copyCount / lastCopiedAt，返回 201；
 * - `clientRequestId` 提供 outbox 重试幂等：同模板重复提交回放首次结果；
 * - 版本数量：软上限 200（响应 softLimitReached 提示清理），硬上限 500 → 413；
 * - CopyEvent 只由本服务写入（「仅复制」不触达服务端）。
 */

export type CopyVersionInfo = {
  id: string;
  versionNo: number;
  createdAt: string | null;
  charCount: number;
};

export type CopyResultBody = {
  deduped: boolean;
  copyCount: number;
  copyId: string;
  version: CopyVersionInfo;
  charCount: number;
  softLimitReached: boolean;
  /** 幂等回放：本次请求未新增事件/计数。 */
  replayed?: boolean;
  /** 去重时命中的最新版本号。 */
  dedupeOfVersionNo?: number;
};

export type CopyResult = {
  status: 200 | 201;
  body: CopyResultBody;
};

function toVersionInfo(version: {
  _id: unknown;
  versionNo: number;
  createdAt?: Date | string | null;
  charCount: number;
}): CopyVersionInfo {
  const createdAt = version.createdAt
    ? version.createdAt instanceof Date
      ? version.createdAt.toISOString()
      : new Date(version.createdAt).toISOString()
    : null;
  return {
    id: String(version._id),
    versionNo: version.versionNo,
    createdAt,
    charCount: version.charCount,
  };
}

async function findActivePrompt(ctx: TenantContext, promptId: string): Promise<PromptDoc> {
  const prompt = (await PromptTemplate.findOne({
    _id: promptId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  }).lean()) as PromptDoc | null;
  if (!prompt) throw new ApiError(404, 'NOT_FOUND');
  return prompt;
}

async function replayByRequestId(
  ctx: TenantContext,
  prompt: PromptDoc,
  clientRequestId: string,
): Promise<CopyResult | null> {
  const event = await CopyEvent.findOne({
    templateId: (prompt as unknown as { _id: Types.ObjectId })._id,
    workspaceId: ctx.workspaceId,
    clientRequestId,
  }).lean();
  if (!event) return null;

  const version = event.versionId
    ? await PromptVersion.findOne({ _id: event.versionId, templateId: prompt._id }).lean()
    : await PromptVersion.findOne({
        templateId: prompt._id,
        workspaceId: ctx.workspaceId,
        deletedAt: null,
      })
        .sort({ versionNo: -1 })
        .lean();

  if (!version) throw new ApiError(404, 'NOT_FOUND');

  const fresh = await findActivePrompt(ctx, String(prompt._id));
  return {
    status: 200,
    body: {
      deduped: event.deduped,
      copyCount: fresh.copyCount ?? 0,
      copyId: String(event._id),
      version: toVersionInfo(version),
      charCount: version.charCount,
      softLimitReached: false,
      replayed: true,
      ...(event.deduped ? { dedupeOfVersionNo: version.versionNo } : {}),
    },
  };
}

function filterValues(
  blocks: Array<Block | BlockContent>,
  values: Record<string, string> | undefined,
): { values: Record<string, string>; allowedKeys: Set<string> } {
  const allowedKeys = new Set<string>();
  for (const block of blocks) {
    if (block.type === 'blank') allowedKeys.add(block.key);
  }
  const filtered: Record<string, string> = {};
  if (values) {
    for (const [key, value] of Object.entries(values)) {
      if (!allowedKeys.has(key)) continue;
      if (typeof value !== 'string' || value.length === 0) continue;
      filtered[key] = value;
    }
  }
  return { values: filtered, allowedKeys };
}

export async function createCopy(
  ctx: TenantContext,
  promptId: string,
  input: CopyCreateInput,
): Promise<CopyResult> {
  await connectDB();
  const prompt = await findActivePrompt(ctx, promptId);

  if (input.rev !== prompt.rev) throw new ApiError(409, 'REV_CONFLICT');

  if (input.clientRequestId) {
    const replay = await replayByRequestId(ctx, prompt, input.clientRequestId);
    if (replay) return replay;
  }

  const blocks = (prompt.blocks ?? []) as Block[];
  const { values } = filterValues(blocks, input.values);
  const compiled = compile(normalize(blocks as BlockContent[]), values);
  if (compiled.missing.length > 0) {
    const fields: Record<string, string> = {};
    for (const key of compiled.missing) fields[key] = '必填空位尚未填写';
    throw new ApiError(400, 'VALIDATION_FAILED', '必填空位尚未填写，未存档', { fields });
  }
  if (compiled.charCount > LIMITS.compiledText) {
    throw new ApiError(413, 'LIMIT_EXCEEDED', `提示词超过 ${LIMITS.compiledText} 字符`, {
      fields: { compiledText: '编译结果超出长度限制' },
    });
  }

  const contentHash = computeContentHash(compiled.compiledText);
  const promptObjectId = (prompt as unknown as { _id: Types.ObjectId })._id;
  const now = new Date();

  const latest = await PromptVersion.findOne({
    templateId: promptObjectId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  })
    .sort({ versionNo: -1 })
    .lean();

  /* —— 去重：与最新未删除版本内容相同 → 只计数 —— */
  if (latest && latest.contentHash === contentHash) {
    let event;
    try {
      event = await CopyEvent.create({
        workspaceId: ctx.workspaceId,
        templateId: promptObjectId,
        userId: ctx.userId,
        versionId: latest._id,
        deduped: true,
        contentHash,
        charCount: compiled.charCount,
        clientRequestId: input.clientRequestId ?? null,
        createdAt: now,
      });
    } catch (error) {
      if (input.clientRequestId && isDuplicateKeyError(error)) {
        const replay = await replayByRequestId(ctx, prompt, input.clientRequestId);
        if (replay) return replay;
      }
      throw error;
    }

    const updated = await PromptTemplate.findOneAndUpdate(
      {
        _id: promptObjectId,
        workspaceId: ctx.workspaceId,
        rev: input.rev,
        deletedAt: null,
      },
      { $inc: { copyCount: 1 }, $set: { lastCopiedAt: now } },
      { new: true },
    ).lean();

    if (!updated) {
      await CopyEvent.deleteOne({ _id: event._id }).catch(() => undefined);
      const exists = await PromptTemplate.exists({
        _id: promptObjectId,
        workspaceId: ctx.workspaceId,
        deletedAt: null,
      });
      if (!exists) throw new ApiError(404, 'NOT_FOUND');
      throw new ApiError(409, 'REV_CONFLICT');
    }

    return {
      status: 200,
      body: {
        deduped: true,
        copyCount: updated.copyCount ?? 0,
        copyId: String(event._id),
        version: toVersionInfo(latest),
        charCount: compiled.charCount,
        softLimitReached: false,
        dedupeOfVersionNo: latest.versionNo,
      },
    };
  }

  /* —— 新版本：检查硬上限、原子分配 versionNo、插入不可变快照 —— */
  const activeCount = await PromptVersion.countDocuments({
    templateId: promptObjectId,
    workspaceId: ctx.workspaceId,
    deletedAt: null,
  });
  if (activeCount >= LIMITS.versionsHard) {
    throw new ApiError(
      413,
      'LIMIT_EXCEEDED',
      `版本数量已达 ${LIMITS.versionsHard} 个上限，请删除旧版本后再复制`,
      { fields: { versions: `超出每模板 ${LIMITS.versionsHard} 个版本上限` } },
    );
  }

  const allocated = await PromptTemplate.findOneAndUpdate(
    {
      _id: promptObjectId,
      workspaceId: ctx.workspaceId,
      rev: input.rev,
      deletedAt: null,
    },
    { $inc: { versionCounter: 1 } },
    { new: true },
  ).lean();

  if (!allocated) {
    const exists = await PromptTemplate.exists({
      _id: promptObjectId,
      workspaceId: ctx.workspaceId,
      deletedAt: null,
    });
    if (!exists) throw new ApiError(404, 'NOT_FOUND');
    throw new ApiError(409, 'REV_CONFLICT');
  }

  const versionNo = allocated.versionCounter;
  const blocksSnapshot = JSON.parse(JSON.stringify(blocks)) as Block[];

  let version;
  try {
    version = await PromptVersion.create({
      workspaceId: ctx.workspaceId,
      templateId: promptObjectId,
      versionNo,
      blocks: blocksSnapshot,
      values: new Map(Object.entries(values)),
      compiledText: compiled.compiledText,
      contentHash,
      charCount: compiled.charCount,
      source: 'copy',
      createdBy: ctx.userId,
      createdAt: now,
    });
  } catch (error) {
    // 版本号可能留空洞（PLAN §3.5.3 允许）；不自动回收 versionCounter
    throw error;
  }

  const updated = await PromptTemplate.findOneAndUpdate(
    { _id: promptObjectId, workspaceId: ctx.workspaceId, deletedAt: null },
    {
      $set: { lastVersionNo: versionNo, lastCopiedAt: now },
      $inc: { copyCount: 1 },
    },
    { new: true },
  ).lean();
  if (!updated) throw new ApiError(404, 'NOT_FOUND');

  let event;
  try {
    event = await CopyEvent.create({
      workspaceId: ctx.workspaceId,
      templateId: promptObjectId,
      userId: ctx.userId,
      versionId: version._id,
      deduped: false,
      contentHash,
      charCount: compiled.charCount,
      clientRequestId: input.clientRequestId ?? null,
      createdAt: now,
    });
  } catch (error) {
    if (input.clientRequestId && isDuplicateKeyError(error)) {
      const replay = await replayByRequestId(ctx, prompt, input.clientRequestId);
      if (replay) return replay;
    }
    throw error;
  }

  return {
    status: 201,
    body: {
      deduped: false,
      copyCount: updated.copyCount ?? 0,
      copyId: String(event._id),
      version: toVersionInfo(version),
      charCount: compiled.charCount,
      softLimitReached: activeCount + 1 >= LIMITS.versionsSoft,
    },
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}
