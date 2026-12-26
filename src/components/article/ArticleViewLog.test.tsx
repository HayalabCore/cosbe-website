import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logArticleView = vi.fn();
vi.mock('@/lib/articles', () => ({
  logArticleView: (id: string) => logArticleView(id),
}));

import { RecordView, VIEW_LOG_LIMIT_MS } from './ArticleViewLog';

/** Reports whether the response could finish. */
function track(promise: Promise<unknown>) {
  const state = { done: false };
  void promise.then(() => {
    state.done = true;
  });
  return state;
}

describe('ArticleViewLog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    logArticleView.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps the response open until the view is saved', async () => {
    let saved = () => {};
    logArticleView.mockReturnValue(new Promise<void>((r) => (saved = r)));
    const response = track(RecordView({ articleId: 'art-1' }));
    await vi.advanceTimersByTimeAsync(50);
    expect(logArticleView).toHaveBeenCalledExactlyOnceWith('art-1');
    expect(response.done).toBe(false);
    saved();
    await vi.advanceTimersByTimeAsync(0);
    expect(response.done).toBe(true);
  });

  it('does not break the page when saving fails', async () => {
    logArticleView.mockRejectedValue(new Error('no database'));
    await expect(RecordView({ articleId: 'art-1' })).resolves.toBeNull();
  });

  it('stops waiting for a database that does not answer', async () => {
    logArticleView.mockReturnValue(new Promise(() => {}));
    const response = track(RecordView({ articleId: 'art-1' }));
    await vi.advanceTimersByTimeAsync(VIEW_LOG_LIMIT_MS);
    expect(response.done).toBe(true);
  });
});
