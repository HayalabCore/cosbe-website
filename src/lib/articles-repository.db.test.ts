import { afterEach, describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  archiveArticleRecord,
  archiveArticlesRecord,
  createArticleRecord,
  deleteArticleRecord,
  deleteArticlesRecord,
  logArticleView,
  publishArticlesRecord,
  unpublishArticlesRecord,
  updateArticleRecord,
} from './articles-repository';
import { createPayload } from '@/test/fixtures/articles';

const slugPrefix = `db-test-${Date.now()}-`;

afterEach(async () => {
  await prisma.article.deleteMany({
    where: { slug: { startsWith: 'db-test-' } },
  });
});

describe('articles-repository db', () => {
  it('rejects a duplicate slug', async () => {
    const slug = `${slugPrefix}dup`;
    await createArticleRecord(createPayload({ slug, title: 'A' }));
    await expect(
      createArticleRecord(createPayload({ slug, title: 'B' }))
    ).rejects.toMatchObject({
      code: 'P2002',
    } as Prisma.PrismaClientKnownRequestError);
  });

  it('archive → restore to draft → hard delete', async () => {
    const id = await createArticleRecord(
      createPayload({ slug: `${slugPrefix}life`, title: 'Life' })
    );
    await archiveArticleRecord(id);
    expect((await prisma.article.findUnique({ where: { id } }))?.status).toBe(
      'archived'
    );
    await updateArticleRecord(id, { status: 'draft' });
    expect((await prisma.article.findUnique({ where: { id } }))?.status).toBe(
      'draft'
    );
    await deleteArticleRecord(id);
    expect(await prisma.article.findUnique({ where: { id } })).toBeNull();
  });

  it('bulk publish/unpublish/archive/delete only touch the given ids', async () => {
    const a = await createArticleRecord(
      createPayload({ slug: `${slugPrefix}a`, title: 'A', status: 'draft' })
    );
    const b = await createArticleRecord(
      createPayload({ slug: `${slugPrefix}b`, title: 'B', status: 'draft' })
    );
    await publishArticlesRecord([a]);
    expect(
      (await prisma.article.findUnique({ where: { id: a } }))?.status
    ).toBe('published');
    expect(
      (await prisma.article.findUnique({ where: { id: b } }))?.status
    ).toBe('draft');
    await unpublishArticlesRecord([a]);
    await archiveArticlesRecord([a]);
    await deleteArticlesRecord([a]);
    expect(await prisma.article.findUnique({ where: { id: a } })).toBeNull();
    expect(
      await prisma.article.findUnique({ where: { id: b } })
    ).not.toBeNull();
  });

  it('logs a view of a published article without marking it as edited', async () => {
    const id = await createArticleRecord(
      createPayload({ slug: `${slugPrefix}view`, status: 'published' })
    );
    const before = await prisma.article.findUniqueOrThrow({ where: { id } });
    await Promise.all([logArticleView(id), logArticleView(id)]);
    const after = await prisma.article.findUniqueOrThrow({ where: { id } });
    expect(after.viewCount).toBe(before.viewCount + 2);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(await prisma.articleView.count({ where: { articleId: id } })).toBe(
      2
    );
  });

  it('does not count views of an unpublished article', async () => {
    const id = await createArticleRecord(
      createPayload({ slug: `${slugPrefix}draft-view`, status: 'draft' })
    );
    const before = await prisma.article.findUniqueOrThrow({ where: { id } });
    await logArticleView(id);
    const after = await prisma.article.findUniqueOrThrow({ where: { id } });
    expect(after.viewCount).toBe(before.viewCount);
  });
});
