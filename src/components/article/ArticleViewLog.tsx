import { Suspense } from 'react';
import { logArticleView } from '@/lib/articles';

/** How long a database that does not answer may hold the response open. */
export const VIEW_LOG_LIMIT_MS = 3_000;

export async function RecordView({ articleId }: { articleId: string }) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, VIEW_LOG_LIMIT_MS);
  });
  // Prisma already logs the failure; a missed view must not break the page.
  await Promise.race([logArticleView(articleId).catch(() => {}), limit]);
  clearTimeout(timer);
  return null;
}

/**
 * Counts a view while the response is still streaming. Cloud Run throttles the
 * CPU once a response ends, so in `after()` the database connection timed out
 * and views were lost. The article itself does not wait for this.
 */
export default function ArticleViewLog({ articleId }: { articleId: string }) {
  return (
    <Suspense fallback={null}>
      <RecordView articleId={articleId} />
    </Suspense>
  );
}
