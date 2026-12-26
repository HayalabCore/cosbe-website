import {
  Prisma,
  type Article as DbArticle,
  type Author as DbAuthor,
} from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  extractYoutubeId,
  generateTOC,
  pickUniqueSlug,
  sanitizeSlug,
} from '@/lib/article-utils';
import type {
  Article,
  ArticleListItem,
  ContentBlock,
  TOCItem,
  ContentCategory,
  ArticleStatus,
  AuthorReference,
  ArticleSEO,
  CaseStudyCardItem,
  VideoItem,
} from '@/types';

/** Bilingual case-study card copy, stored as plain nullable text columns. */
const CASE_STUDY_TEXT_FIELDS = [
  'mainChallengesEn',
  'industry',
  'industryEn',
  'uniqueValue',
  'uniqueValueEn',
  'solution',
  'solutionEn',
  'result',
  'resultEn',
] as const;

function caseStudyFromRow(
  row: {
    clientName: string | null;
    clientLocation: string | null;
    clientUrl: string | null;
    aiModels: string[];
    mainChallenges: string | null;
  } & Record<(typeof CASE_STUDY_TEXT_FIELDS)[number], string | null>
): import('@/types').CaseStudyMeta | undefined {
  if (
    !row.clientName &&
    !row.clientLocation &&
    !row.clientUrl &&
    !row.aiModels.length &&
    !row.mainChallenges &&
    CASE_STUDY_TEXT_FIELDS.every((f) => !row[f])
  ) {
    return undefined;
  }
  const meta: import('@/types').CaseStudyMeta = {
    clientName: row.clientName ?? undefined,
    clientLocation: row.clientLocation ?? undefined,
    clientUrl: row.clientUrl ?? undefined,
    aiModels: row.aiModels,
    mainChallenges: row.mainChallenges ?? undefined,
  };
  for (const f of CASE_STUDY_TEXT_FIELDS) meta[f] = row[f] ?? undefined;
  return meta;
}

function caseStudyTextColumns(
  meta: import('@/types').CaseStudyMeta | undefined
) {
  return Object.fromEntries(
    CASE_STUDY_TEXT_FIELDS.map((f) => [f, meta?.[f]?.trim() || null])
  ) as Record<(typeof CASE_STUDY_TEXT_FIELDS)[number], string | null>;
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

function asBlocks(v: unknown): ContentBlock[] {
  return Array.isArray(v) ? (v as ContentBlock[]) : [];
}

function asToc(v: unknown): TOCItem[] {
  return Array.isArray(v) ? (v as TOCItem[]) : [];
}

function authorToRef(a: DbAuthor): AuthorReference {
  return {
    id: a.id,
    name: a.name,
    designation: a.designation,
    avatarUrl: a.avatarUrl ?? undefined,
  };
}

function asSeo(v: unknown): ArticleSEO | undefined {
  if (v && typeof v === 'object') return v as ArticleSEO;
  return undefined;
}

// Full article row with author joined
type ArticleWithAuthor = DbArticle & { author: DbAuthor };

/**
 * Minimal projection for list views — omits heavy JSON columns (blocks, toc, seo)
 * that are not needed until an article is opened for reading or editing.
 */
const listItemSelect = {
  id: true,
  slug: true,
  title: true,
  titleEn: true,
  excerpt: true,
  excerptEn: true,
  featuredImage: true,
  sourceUrl: true,
  category: true,
  tags: true,
  author: true,
  publishedAt: true,
  createdAt: true,
  status: true,
  clientName: true,
} as const satisfies Prisma.ArticleSelect;

type ArticleListRow = Prisma.ArticleGetPayload<{
  select: typeof listItemSelect;
}>;

function mapRow(row: ArticleWithAuthor): Article {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    titleEn: row.titleEn ?? undefined,
    excerpt: row.excerpt ?? undefined,
    excerptEn: row.excerptEn ?? undefined,
    featuredImage: row.featuredImage ?? undefined,
    showFeaturedImage: row.showFeaturedImage,
    sourceUrl: row.sourceUrl ?? undefined,
    status: row.status as ArticleStatus,
    category: row.category as ContentCategory,
    tags: row.tags ?? [],
    author: authorToRef(row.author),
    blocks: asBlocks(row.blocks),
    toc: asToc(row.toc),
    seo: asSeo(row.seo),
    relatedArticleIds: row.relatedArticleIds?.length
      ? row.relatedArticleIds
      : undefined,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    viewCount: row.viewCount,
    caseStudy: caseStudyFromRow(row),
  };
}

function toListItem(row: ArticleListRow): ArticleListItem {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    titleEn: row.titleEn ?? undefined,
    excerpt: row.excerpt ?? undefined,
    excerptEn: row.excerptEn ?? undefined,
    featuredImage: row.featuredImage ?? undefined,
    sourceUrl: row.sourceUrl ?? undefined,
    category: row.category as ContentCategory,
    tags: row.tags ?? [],
    author: authorToRef(row.author),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    status: row.status as ArticleStatus,
    clientName: row.clientName ?? undefined,
  };
}

/** Newest articles that were imported from the legacy site (have a sourceUrl). */
export async function getRecentlyImported(
  limit = 10
): Promise<ArticleListItem[]> {
  const rows = await prisma.article.findMany({
    where: { sourceUrl: { not: null } },
    select: listItemSelect,
    orderBy: { createdAt: 'desc' },
    take: limit,
  });
  return rows.map(toListItem);
}

export async function getArticleById(
  id: string,
  includeDrafts = false
): Promise<Article | null> {
  const row = await prisma.article.findUnique({
    where: { id },
    include: { author: true },
  });
  if (!row) return null;
  if (!includeDrafts && row.status !== 'published') return null;
  return mapRow(row);
}

export async function getArticleByIdAdmin(id: string): Promise<Article | null> {
  const row = await prisma.article.findUnique({
    where: { id },
    include: { author: true },
  });
  return row ? mapRow(row) : null;
}

export async function getArticleSlugCategoryById(id: string): Promise<{
  slug: string;
  category: ContentCategory;
  status: ArticleStatus;
} | null> {
  const row = await prisma.article.findUnique({
    where: { id },
    select: { slug: true, category: true, status: true },
  });
  if (!row) return null;
  return {
    slug: row.slug,
    category: row.category as ContentCategory,
    status: row.status as ArticleStatus,
  };
}

export async function getArticleMetasByIds(ids: string[]): Promise<
  {
    id: string;
    slug: string;
    category: ContentCategory;
    status: ArticleStatus;
  }[]
> {
  if (ids.length === 0) return [];
  const rows = await prisma.article.findMany({
    where: { id: { in: ids } },
    select: { id: true, slug: true, category: true, status: true },
  });
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    category: row.category as ContentCategory,
    status: row.status as ArticleStatus,
  }));
}

export async function allocateUniqueSlug(
  desired: string,
  excludeId?: string,
  db: Prisma.TransactionClient = prisma
): Promise<string> {
  const base = sanitizeSlug(desired);
  const candidates = base
    ? [base, ...Array.from({ length: 49 }, (_, i) => `${base}-${i + 2}`)]
    : [];
  const rows =
    candidates.length === 0
      ? []
      : await db.article.findMany({
          where: { slug: { in: candidates } },
          select: { id: true, slug: true },
        });
  const taken = new Set(
    rows.filter((row) => row.id !== excludeId).map((row) => row.slug)
  );
  return pickUniqueSlug(desired, taken);
}

export async function getArticleBySlug(
  slug: string,
  includeDrafts = false
): Promise<Article | null> {
  const row = await prisma.article.findUnique({
    where: { slug },
    include: { author: true },
  });
  if (!row) return null;
  if (!includeDrafts && row.status !== 'published') return null;
  return mapRow(row);
}

export interface GetArticlesOptions {
  category?: ContentCategory;
  status?: ArticleStatus;
  /** Admin lists: match any of these statuses (status IN). Takes precedence over `status`. */
  statuses?: ArticleStatus[];
  tag?: string;
  limitCount?: number;
  excludeId?: string;
  page?: number;
  pageSize?: number;
  /** Case-insensitive match on Japanese or English title (admin lists). */
  search?: string;
}

function buildArticleWhere(
  options: Pick<
    GetArticlesOptions,
    'category' | 'status' | 'statuses' | 'tag' | 'excludeId' | 'search'
  >,
  admin: boolean
): Prisma.ArticleWhereInput {
  const conditions: Prisma.ArticleWhereInput[] = [];

  if (options.excludeId) {
    conditions.push({ NOT: { id: options.excludeId } });
  }

  if (!admin) {
    conditions.push({ status: 'published' });
  } else if (options.statuses?.length) {
    conditions.push({ status: { in: options.statuses } });
  } else if (options.status) {
    conditions.push({ status: options.status });
  }

  if (options.category) {
    conditions.push({ category: options.category });
  }

  if (options.tag) {
    conditions.push({ tags: { has: options.tag } });
  }

  if (options.search?.trim()) {
    const q = options.search.trim();
    conditions.push({
      OR: [
        { title: { contains: q, mode: 'insensitive' } },
        { titleEn: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
      ],
    });
  }

  if (conditions.length === 0) return {};
  if (conditions.length === 1) return conditions[0]!;
  return { AND: conditions };
}

export async function getArticles(
  options: GetArticlesOptions = {},
  admin = false
): Promise<ArticleListItem[]> {
  const where = buildArticleWhere(options, admin);

  const pageSize = options.pageSize ?? options.limitCount;
  const skip =
    options.page && pageSize ? (options.page - 1) * pageSize : undefined;

  const rows = await prisma.article.findMany({
    where,
    select: listItemSelect,
    // Admin lists are ordered by creation (drafts have a null publishedAt and
    // would otherwise sort unpredictably); public lists by publish date.
    orderBy: admin ? { createdAt: 'desc' } : { publishedAt: 'desc' },
    take: pageSize,
    skip,
  });

  return rows.map(toListItem);
}

/** Latest published case studies with the copy their summary cards need. */
export async function getCaseStudyCards(
  limit = 3
): Promise<CaseStudyCardItem[]> {
  const rows = await prisma.article.findMany({
    where: buildArticleWhere({ category: 'case-study' }, false),
    select: {
      id: true,
      slug: true,
      title: true,
      titleEn: true,
      excerpt: true,
      excerptEn: true,
      tags: true,
      mainChallenges: true,
      mainChallengesEn: true,
      industry: true,
      industryEn: true,
      uniqueValue: true,
      uniqueValueEn: true,
      solution: true,
      solutionEn: true,
      result: true,
      resultEn: true,
    },
    orderBy: { publishedAt: 'desc' },
    take: limit,
  });

  return rows.map(({ id, slug, title, titleEn, tags, ...copy }) => ({
    id,
    slug,
    title,
    titleEn: titleEn ?? undefined,
    tags,
    ...(Object.fromEntries(
      Object.entries(copy).map(([k, v]) => [k, v ?? undefined])
    ) as Omit<CaseStudyCardItem, 'id' | 'slug' | 'title' | 'titleEn' | 'tags'>),
  }));
}

/** Latest published videos that have a YouTube embed, newest first. */
export async function getLatestVideos(limit = 5): Promise<VideoItem[]> {
  const rows = await prisma.article.findMany({
    where: buildArticleWhere({ category: 'video' }, false),
    select: {
      id: true,
      slug: true,
      title: true,
      titleEn: true,
      featuredImage: true,
      blocks: true,
    },
    orderBy: { publishedAt: 'desc' },
    // Some videos may lack an embed; over-fetch so `limit` still fills.
    take: limit * 2,
  });

  const items: VideoItem[] = [];
  for (const row of rows) {
    const embed = asBlocks(row.blocks).find(
      (b) => b.type === 'embed' && b.embedType === 'youtube' && b.url
    );
    const youtubeId =
      embed?.type === 'embed' ? extractYoutubeId(embed.url) : null;
    if (!youtubeId) continue;
    items.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      titleEn: row.titleEn ?? undefined,
      featuredImage: row.featuredImage ?? undefined,
      youtubeId,
    });
    if (items.length === limit) break;
  }
  return items;
}

export async function countArticles(
  options: Pick<
    GetArticlesOptions,
    'category' | 'status' | 'statuses' | 'tag' | 'search'
  > = {},
  admin = false
): Promise<number> {
  const where = buildArticleWhere(options, admin);
  return prisma.article.count({ where });
}

export interface ArticleStatusCounts {
  total: number;
  published: number;
  draft: number;
  archived: number;
}

/**
 * Per-status article counts in a single `groupBy` query (replaces four separate
 * `count` calls). Always operates over all statuses, so it is admin-only.
 */
export async function getArticleStatusCounts(): Promise<ArticleStatusCounts> {
  const grouped = await prisma.article.groupBy({
    by: ['status'],
    _count: { _all: true },
  });

  const counts: ArticleStatusCounts = {
    total: 0,
    published: 0,
    draft: 0,
    archived: 0,
  };

  for (const g of grouped) {
    const n = g._count._all;
    counts.total += n;
    if (g.status in counts) {
      counts[g.status as keyof Omit<ArticleStatusCounts, 'total'>] = n;
    }
  }

  return counts;
}

export async function getRelatedArticles(
  articleId: string,
  relatedIds: string[]
): Promise<ArticleListItem[]> {
  if (!relatedIds.length) return [];

  const ids = relatedIds.slice(0, 6).filter((id) => id !== articleId);
  if (!ids.length) return [];

  const rows = await prisma.article.findMany({
    where: { id: { in: ids }, status: 'published' },
    select: listItemSelect,
  });

  // Re-order results to match the caller's specified order
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toListItem(row)] : [];
  });
}

export async function getAuthors(): Promise<DbAuthor[]> {
  return prisma.author.findMany({ orderBy: { name: 'asc' } });
}

/**
 * Find-or-create an author by name + designation.
 *
 * `avatarUrl` is tri-state on purpose: `undefined` leaves the stored avatar
 * untouched (so bulk imports and saves from clients that don't know about the
 * field can't wipe it), an empty string clears it, and any other value sets it.
 * The avatar lives on the shared Author row, so a change here applies to every
 * article by that author.
 */
export async function upsertAuthor(
  name: string,
  designation: string,
  avatarUrl?: string,
  db: Prisma.TransactionClient = prisma
): Promise<string> {
  const avatarPatch =
    avatarUrl === undefined ? {} : { avatarUrl: avatarUrl.trim() || null };
  const row = await db.author.upsert({
    where: {
      name_designation: { name, designation },
    },
    create: { name, designation, ...avatarPatch },
    update: avatarPatch,
  });
  return row.id;
}

export async function createArticleRecord(
  data: Omit<Article, 'id' | 'createdAt' | 'updatedAt'>,
  db: Prisma.TransactionClient = prisma
): Promise<string> {
  const toc = generateTOC(data.blocks);
  // Upsert the author so inline name/designation changes persist
  const authorId = await upsertAuthor(
    data.author.name,
    data.author.designation,
    data.author.avatarUrl,
    db
  );

  const row = await db.article.create({
    data: {
      slug: data.slug,
      title: data.title,
      titleEn: data.titleEn ?? null,
      excerpt: data.excerpt ?? null,
      excerptEn: data.excerptEn ?? null,
      featuredImage: data.featuredImage?.trim() || null,
      showFeaturedImage: data.showFeaturedImage ?? true,
      sourceUrl: data.sourceUrl?.trim() || null,
      status: data.status,
      category: data.category,
      tags: data.tags ?? [],
      authorId,
      blocks: toJson(data.blocks),
      toc: toJson(toc),
      seo: data.seo != null ? toJson(data.seo) : Prisma.JsonNull,
      relatedArticleIds: data.relatedArticleIds ?? [],
      viewCount: data.viewCount ?? 0,
      publishedAt: data.publishedAt ? new Date(data.publishedAt) : null,
      clientName: data.caseStudy?.clientName?.trim() || null,
      clientLocation: data.caseStudy?.clientLocation?.trim() || null,
      clientUrl: data.caseStudy?.clientUrl?.trim() || null,
      aiModels: data.caseStudy?.aiModels ?? [],
      mainChallenges: data.caseStudy?.mainChallenges?.trim() || null,
      ...caseStudyTextColumns(data.caseStudy),
    },
  });
  return row.id;
}

export async function updateArticleRecord(
  id: string,
  data: Partial<Omit<Article, 'id' | 'createdAt'>>
): Promise<void> {
  const patch: Prisma.ArticleUpdateInput = {};

  if (data.slug !== undefined) patch.slug = data.slug;
  if (data.title !== undefined) patch.title = data.title;
  if (data.titleEn !== undefined) patch.titleEn = data.titleEn ?? null;
  if (data.excerpt !== undefined) patch.excerpt = data.excerpt ?? null;
  if (data.excerptEn !== undefined) patch.excerptEn = data.excerptEn ?? null;
  if (data.featuredImage !== undefined)
    patch.featuredImage = data.featuredImage?.trim() || null;
  if (data.showFeaturedImage !== undefined)
    patch.showFeaturedImage = data.showFeaturedImage;
  if (data.status !== undefined) patch.status = data.status;
  if (data.category !== undefined) patch.category = data.category;
  if (data.tags !== undefined) patch.tags = data.tags;
  if (data.author !== undefined) {
    // Upsert the author and update the FK relation
    const authorId = await upsertAuthor(
      data.author.name,
      data.author.designation,
      data.author.avatarUrl
    );
    patch.author = { connect: { id: authorId } };
  }
  if (data.blocks !== undefined) {
    patch.blocks = toJson(data.blocks);
    patch.toc = toJson(generateTOC(data.blocks));
  }
  if (data.toc !== undefined) patch.toc = toJson(data.toc);
  if (data.seo !== undefined) {
    patch.seo = data.seo != null ? toJson(data.seo) : Prisma.JsonNull;
  }
  if (data.relatedArticleIds !== undefined)
    patch.relatedArticleIds = data.relatedArticleIds ?? [];
  if (data.viewCount !== undefined) patch.viewCount = data.viewCount;
  if (data.publishedAt !== undefined) {
    patch.publishedAt = data.publishedAt ? new Date(data.publishedAt) : null;
  }
  if (data.caseStudy !== undefined) {
    patch.clientName = data.caseStudy?.clientName?.trim() || null;
    patch.clientLocation = data.caseStudy?.clientLocation?.trim() || null;
    patch.clientUrl = data.caseStudy?.clientUrl?.trim() || null;
    patch.aiModels = data.caseStudy?.aiModels ?? [];
    patch.mainChallenges = data.caseStudy?.mainChallenges?.trim() || null;
    Object.assign(patch, caseStudyTextColumns(data.caseStudy));
  }

  await prisma.article.update({ where: { id }, data: patch });
}

export async function deleteArticleRecord(id: string): Promise<void> {
  await prisma.article.delete({ where: { id } });
}

export async function archiveArticleRecord(id: string): Promise<void> {
  await prisma.article.update({
    where: { id },
    data: { status: 'archived' },
  });
}

export async function publishArticleRecord(id: string): Promise<void> {
  await updateArticleRecord(id, {
    status: 'published',
    publishedAt: new Date().toISOString(),
  });
}

export async function unpublishArticleRecord(id: string): Promise<void> {
  await updateArticleRecord(id, {
    status: 'draft',
    publishedAt: null,
  });
}

/** Batch publish: stamp publishedAt only where it's not already set, then mark published. */
export async function publishArticlesRecord(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.article.updateMany({
    where: { id: { in: ids }, publishedAt: null },
    data: { publishedAt: new Date() },
  });
  await prisma.article.updateMany({
    where: { id: { in: ids } },
    data: { status: 'published' },
  });
}

export async function unpublishArticlesRecord(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.article.updateMany({
    where: { id: { in: ids } },
    data: { status: 'draft', publishedAt: null },
  });
}

export async function archiveArticlesRecord(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.article.updateMany({
    where: { id: { in: ids } },
    data: { status: 'archived' },
  });
}

export async function deleteArticlesRecord(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.article.deleteMany({ where: { id: { in: ids } } });
}

export async function logArticleView(id: string): Promise<void> {
  // One statement, so the connection is held for a single round trip. Raw SQL
  // also leaves `updated_at` alone: a view is not an edit.
  await prisma.$executeRaw`
    WITH viewed AS (
      INSERT INTO article_views (article_id) VALUES (${id}::uuid)
      RETURNING article_id
    )
    UPDATE articles SET view_count = view_count + 1
    FROM viewed
    WHERE articles.id = viewed.article_id AND articles.status = 'published'
  `;
}
