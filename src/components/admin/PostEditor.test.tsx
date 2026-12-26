import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAdmin } from '@/test/render-admin';
import { listItem } from '@/test/fixtures/articles';
import type { Article, ContentBlock } from '@/types';
import { AUTOSAVE_DELAY_MS, AUTOSAVE_INTERVAL_MS } from './PostEditor';

const replace = vi.fn();
const refresh = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, refresh, push: vi.fn() }),
  usePathname: () => '/admin/posts/new',
}));

/**
 * Stands in for BlockEditor: one input per heading, enough to edit blocks.
 * Switching the language view removes a focused paragraph, whose blur handler
 * is the one from the render before; the layout effect does the same.
 */
function StubBlockEditor({
  blocks,
  onChange,
  onParagraphBlur,
  localeViewKey,
}: {
  blocks: ContentBlock[];
  onChange: (blocks: ContentBlock[]) => void;
  onParagraphBlur: () => void;
  localeViewKey: number;
}) {
  const previous = useRef({ localeViewKey, onParagraphBlur });
  useLayoutEffect(() => {
    if (previous.current.localeViewKey !== localeViewKey)
      previous.current.onParagraphBlur();
    previous.current = { localeViewKey, onParagraphBlur };
  });
  return blocks.map((b) =>
    b.type === 'heading' ? (
      <input
        key={b.id}
        value={b.content}
        onChange={(e) =>
          onChange(
            blocks.map((x) => (x === b ? { ...b, content: e.target.value } : x))
          )
        }
      />
    ) : null
  );
}
vi.mock('next/dynamic', () => ({ default: () => StubBlockEditor }));

vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => {
    const { alt, src } = props;
    return <img alt={alt ?? ''} src={typeof src === 'string' ? src : ''} />;
  },
}));

vi.mock('@/components/admin/AdminViewArticleContext', () => ({
  useAdminViewArticleLink: () => ({ setViewArticleHref: vi.fn() }),
}));

const createArticleAction = vi.fn();
const updateArticleAction = vi.fn();
vi.mock('@/actions/articles', () => ({
  createArticleAction: (...a: unknown[]) => createArticleAction(...a),
  updateArticleAction: (...a: unknown[]) => updateArticleAction(...a),
}));

const translateArticleEnAction = vi.fn();
vi.mock('@/actions/block-translation', () => ({
  translateArticleEnAction: (...a: unknown[]) => translateArticleEnAction(...a),
  translateArticleMetaEnAction: vi.fn(),
  translateBlockEnAction: vi.fn(),
}));

import PostEditor from './PostEditor';

function article(overrides: Partial<Article> = {}): Article {
  const item = listItem();
  return {
    ...item,
    status: 'draft',
    blocks: [{ id: 'p1', type: 'paragraph', content: '<p>Hi</p>' }],
    toc: [],
    publishedAt: null,
    updatedAt: item.createdAt,
    ...overrides,
  };
}

function translateButtons() {
  return screen.getAllByRole('button', {
    name: 'Translate Entire Page to English',
  });
}

describe('PostEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    vi.mocked(window.confirm).mockReturnValue(true);
    createArticleAction.mockResolvedValue({
      ok: true,
      id: 'new-id',
      slug: 'untitled',
    });
    updateArticleAction.mockResolvedValue({
      ok: true,
      id: 'art-1',
      slug: 'hello',
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('only the clicked save control shows Saving', async () => {
    const user = userEvent.setup();
    createArticleAction.mockImplementation(() => new Promise(() => {}));
    renderAdmin(<PostEditor />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Saving…' })
      ).toBeInTheDocument()
    );
    expect(screen.getAllByRole('button', { name: 'Saving…' })).toHaveLength(1);
    expect(screen.getAllByText('Saving…')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  it('only Publish shows Saving when publishing', async () => {
    const user = userEvent.setup();
    updateArticleAction.mockImplementation(() => new Promise(() => {}));
    renderAdmin(<PostEditor initialArticle={article({ id: 'art-1' })} />);
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Saving…' })
      ).toBeInTheDocument()
    );
    expect(screen.getAllByText('Saving…')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('creates then replaces URL on first save', async () => {
    const user = userEvent.setup();
    renderAdmin(<PostEditor />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(createArticleAction).toHaveBeenCalled());
    expect(createArticleAction).toHaveBeenCalledWith(expect.anything(), {
      autoSuffixSlug: true,
    });
    expect(replace).toHaveBeenCalledWith('/admin/posts/new-id');
  });

  it('asks create not to suffix when the admin typed a slug', async () => {
    const user = userEvent.setup();
    renderAdmin(<PostEditor />);
    await user.type(
      screen.getAllByPlaceholderText('my-post-slug')[0],
      'pricing'
    );
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(createArticleAction).toHaveBeenCalled());
    expect(createArticleAction).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'pricing' }),
      { autoSuffixSlug: false }
    );
  });

  it('updates an existing article without create', async () => {
    const user = userEvent.setup();
    renderAdmin(<PostEditor initialArticle={article({ id: 'art-1' })} />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    expect(createArticleAction).not.toHaveBeenCalled();
  });

  it('alerts on manual save failure', async () => {
    const user = userEvent.setup();
    createArticleAction.mockRejectedValue(new Error('nope'));
    renderAdmin(<PostEditor />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith('Save failed')
    );
  });

  it('alerts a friendly message when the slug is already taken', async () => {
    const user = userEvent.setup();
    createArticleAction.mockResolvedValue({
      ok: false,
      error: 'SLUG_CONFLICT',
    });
    renderAdmin(<PostEditor />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(
        'This URL slug is already used by another post.'
      )
    );
    expect(replace).not.toHaveBeenCalled();
  });

  it('alerts saveFailed for opaque Next.js production errors', async () => {
    const user = userEvent.setup();
    createArticleAction.mockRejectedValue(
      new Error(
        'An error occurred in the Server Components render. The specific message is omitted in production builds to avoid leaking sensitive details. A digest property is included on this error instance which may provide additional details about the nature of the error.'
      )
    );
    renderAdmin(<PostEditor />);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith('Save failed')
    );
  });

  it('keeps the persisted slug when the slug field is cleared', async () => {
    const user = userEvent.setup();
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          slug: 'something',
          title: 'AI????????????????????????',
        })}
      />
    );
    const slugInputs = screen.getAllByPlaceholderText('my-post-slug');
    await user.clear(slugInputs[0]);
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    expect(updateArticleAction.mock.calls[0][1]).toEqual(
      expect.objectContaining({ slug: 'something' })
    );
  });

  it('does not translate when confirm is cancelled', async () => {
    const user = userEvent.setup();
    vi.mocked(window.confirm).mockReturnValue(false);
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    await user.click(translateButtons()[0]);
    expect(translateArticleEnAction).not.toHaveBeenCalled();
  });

  const translatedArticle = () =>
    article({
      id: 'art-1',
      title: '日本語タイトル',
      titleEn: 'English title',
      excerpt: '要約',
      excerptEn: 'English excerpt',
      blocks: [
        {
          id: 'h1',
          type: 'heading',
          level: 2,
          content: '見出し',
          contentEn: 'Old heading',
        },
        {
          id: 'h2',
          type: 'heading',
          level: 2,
          content: '別の見出し',
          contentEn: 'Old second',
        },
      ],
    });
  const savedPayload = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    return updateArticleAction.mock.calls.at(-1)![1];
  };
  const alertText = () =>
    String(vi.mocked(window.alert).mock.calls.at(-1)?.[0]);

  it('names the parts that failed, without the raw error', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockResolvedValue({
      titleEn: 'New title',
      excerptEn: 'New excerpt',
      results: [
        { blockId: 'h2', result: { type: 'heading', contentEn: 'New second' } },
      ],
      errors: [{ blockId: 'h1', message: '400 raw error' }],
    });
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    await user.click(translateButtons()[0]);
    await waitFor(() => expect(window.alert).toHaveBeenCalled());
    expect(alertText()).toContain('Some parts failed to translate');
    expect(alertText()).toContain('見出し');
    expect(alertText()).not.toContain('raw error');
    const saved = await savedPayload(user);
    expect(saved).toMatchObject({
      titleEn: 'New title',
      excerptEn: 'New excerpt',
    });
    expect(saved.blocks.map((b: { contentEn: string }) => b.contentEn)).toEqual(
      ['Old heading', 'New second']
    );
  });

  it('keeps the English title and excerpt when their translation fails', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockResolvedValue({
      titleEn: '',
      excerptEn: undefined,
      results: [
        { blockId: 'h1', result: { type: 'heading', contentEn: 'New' } },
      ],
      errors: [{ blockId: '__meta__', message: 'fail-meta' }],
    });
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    await user.click(translateButtons()[0]);
    await waitFor(() => expect(window.alert).toHaveBeenCalled());
    expect(alertText()).toContain('日本語タイトル');
    expect(await savedPayload(user)).toMatchObject({
      titleEn: 'English title',
      excerptEn: 'English excerpt',
    });
  });

  it('says the translation failed when no part succeeded', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockResolvedValue({
      titleEn: '',
      results: [],
      errors: ['__meta__', 'h1', 'h2'].map((blockId) => ({
        blockId,
        message: '400 raw error',
      })),
    });
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    await user.click(translateButtons()[0]);
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(
        'Translation failed. Please try again.'
      )
    );
    expect(screen.getByDisplayValue('日本語タイトル')).toBeInTheDocument();
  });

  it('autosaves a translation that arrives with the cursor in a paragraph', async () => {
    vi.useFakeTimers();
    translateArticleEnAction.mockResolvedValue({
      titleEn: 'New title',
      excerptEn: 'New excerpt',
      results: [
        { blockId: 'h1', result: { type: 'heading', contentEn: 'New' } },
      ],
      errors: [],
    });
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    // The translation arrives and renders first; then the clock moves on.
    await act(async () => fireEvent.click(translateButtons()[0]));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    const saved = updateArticleAction.mock.calls.at(-1)?.[1];
    expect(saved).toMatchObject({ titleEn: 'New title' });
    expect(saved.blocks[0]).toMatchObject({ contentEn: 'New' });
  });

  it('autosaves an edited block', async () => {
    vi.useFakeTimers();
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    fireEvent.change(screen.getByDisplayValue('見出し'), {
      target: { value: '見出し改' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction.mock.calls.at(-1)?.[1].blocks[0]).toMatchObject({
      content: '見出し改',
    });
  });

  it('names a title that was cleared during the translation', async () => {
    const user = userEvent.setup();
    let finish: (r: unknown) => void = () => {};
    translateArticleEnAction.mockImplementation(
      () => new Promise((resolve) => (finish = resolve))
    );
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    await user.click(translateButtons()[0]);
    await user.clear(screen.getByDisplayValue('日本語タイトル'));
    await act(async () =>
      finish({ titleEn: 'New', excerptEn: 'New', results: [], errors: [] })
    );
    expect(alertText()).toContain('・日本語タイトル');
  });

  it('keeps what was typed while the page was being translated', async () => {
    const user = userEvent.setup();
    let finish: (r: unknown) => void = () => {};
    translateArticleEnAction.mockImplementation(
      () => new Promise((resolve) => (finish = resolve))
    );
    renderAdmin(<PostEditor initialArticle={translatedArticle()} />);
    await user.click(translateButtons()[0]);
    await user.type(screen.getByDisplayValue('日本語タイトル'), '改');
    await user.type(await screen.findByDisplayValue('見出し'), '改');
    await act(async () =>
      finish({
        titleEn: 'New title',
        excerptEn: 'New excerpt',
        results: [
          { blockId: 'h1', result: { type: 'heading', contentEn: 'New' } },
          { blockId: 'h2', result: { type: 'heading', contentEn: 'New 2' } },
        ],
        errors: [],
      })
    );
    expect(alertText()).toContain('edited during translation');
    expect(alertText()).toContain('日本語タイトル改');
    expect(alertText()).toContain('見出し改');
    const saved = await savedPayload(user);
    expect(saved).toMatchObject({
      title: '日本語タイトル改',
      titleEn: 'English title',
      excerptEn: 'New excerpt',
    });
    expect(saved.blocks).toMatchObject([
      { content: '見出し改', contentEn: 'Old heading' },
      { content: '別の見出し', contentEn: 'New 2' },
    ]);
  });

  it('shows a readable message when the translation request fails', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockRejectedValue(
      new Error('Minified React error #441')
    );
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    await user.click(translateButtons()[0]);
    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(
        'Translation failed. Please try again.'
      )
    );
  });

  it('does not autosave without persistedId', async () => {
    vi.useFakeTimers();
    renderAdmin(<PostEditor />);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    expect(updateArticleAction).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('does not autosave when the post is not dirty', async () => {
    vi.useFakeTimers();
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction).not.toHaveBeenCalled();
  });

  it('does not autosave while a manual save is in flight', async () => {
    vi.useFakeTimers();
    updateArticleAction.mockImplementation(() => new Promise(() => {}));
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction).toHaveBeenCalledTimes(1);
  });

  it('swallows autosave failures (no alert)', async () => {
    vi.useFakeTimers();
    updateArticleAction.mockRejectedValue(new Error('autosave-fail'));
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction).toHaveBeenCalled();
    expect(window.alert).not.toHaveBeenCalled();
    expect(screen.getByText('Autosave failed')).toBeInTheDocument();
  });

  it('autosaves a title edit shortly after typing stops', async () => {
    vi.useFakeTimers();
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_DELAY_MS - 100);
    });
    expect(updateArticleAction).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(updateArticleAction).toHaveBeenCalledTimes(1);
    expect(updateArticleAction.mock.calls[0][1]).toMatchObject({
      title: 'Tx',
    });
  });

  it('still saves regularly while edits keep coming', async () => {
    vi.useFakeTimers();
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    let value = 'T';
    // An edit every second never leaves a quiet gap for the short delay.
    for (let i = 0; i < 11; i++) {
      value += 'x';
      fireEvent.change(screen.getByDisplayValue(value.slice(0, -1)), {
        target: { value },
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
    }
    // A pure debounce would not have saved yet; the 10s cap did.
    expect(updateArticleAction).toHaveBeenCalled();
  });

  it('does not retry a failed autosave in a loop', async () => {
    vi.useFakeTimers();
    updateArticleAction.mockRejectedValue(new Error('down'));
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS * 3);
    });
    expect(updateArticleAction).toHaveBeenCalledTimes(1);
  });

  it('autosaves edits typed while an autosave was in flight', async () => {
    vi.useFakeTimers();
    let finish: (value: { ok: true; id: string; slug: string }) => void;
    updateArticleAction.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction).toHaveBeenCalledTimes(1);

    // Typed before the first save came back: it must not count as saved.
    fireEvent.change(screen.getByDisplayValue('Tx'), {
      target: { value: 'Txy' },
    });
    await act(async () => {
      finish!({ ok: true, id: 'art-1', slug: 'hello' });
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(updateArticleAction).toHaveBeenCalledTimes(2);
    expect(updateArticleAction.mock.calls[1][1]).toMatchObject({
      title: 'Txy',
    });
  });

  it('shows an inline notice when autosave hits a slug conflict', async () => {
    vi.useFakeTimers();
    updateArticleAction.mockResolvedValue({
      ok: false,
      error: 'SLUG_CONFLICT',
    });
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    fireEvent.change(screen.getByDisplayValue('T'), {
      target: { value: 'Tx' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_INTERVAL_MS + 50);
    });
    expect(window.alert).not.toHaveBeenCalled();
    const notice = screen.getByText(/Autosave failed.*slug in use/);
    expect(notice).toBeInTheDocument();
    expect(notice.className).not.toMatch(/\bhidden\b/);
  });

  it('does not overwrite a slug typed while save is in flight', async () => {
    let finish: (value: { ok: true; id: string; slug: string }) => void;
    updateArticleAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
    renderAdmin(
      <PostEditor
        initialArticle={article({ id: 'art-1', slug: 'hello', title: 'T' })}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const slugInput = screen.getAllByPlaceholderText('my-post-slug')[0];
    fireEvent.change(slugInput, { target: { value: 'typed-while-saving' } });
    await act(async () => {
      finish!({ ok: true, id: 'art-1', slug: 'hello' });
    });
    expect(slugInput).toHaveValue('typed-while-saving');
  });

  it('stamps publishedAt on first publish and keeps it later', async () => {
    const user = userEvent.setup();
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    await user.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    const first = updateArticleAction.mock.calls[0][1] as {
      publishedAt: string;
    };
    expect(first.publishedAt).toBeTruthy();
    updateArticleAction.mockClear();
    await user.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    const second = updateArticleAction.mock.calls[0][1] as {
      publishedAt: string;
    };
    expect(second.publishedAt).toBe(first.publishedAt);
  });

  it('clears publishedAt when saving a published post as draft', async () => {
    const user = userEvent.setup();
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          title: 'T',
          status: 'published',
          publishedAt: '2020-01-01T00:00:00.000Z',
        })}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(updateArticleAction).toHaveBeenCalled());
    const payload = updateArticleAction.mock.calls[0][1] as {
      status: string;
      publishedAt: string | null;
    };
    expect(payload.status).toBe('draft');
    expect(payload.publishedAt).toBeNull();
  });

  it('sidebar Edit in English shows the English title', async () => {
    const user = userEvent.setup();
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          title: '日本語タイトル',
          titleEn: 'English title',
        })}
      />
    );
    expect(screen.getByDisplayValue('日本語タイトル')).toBeInTheDocument();
    const editIn = screen.getAllByText('Edit in')[0].closest('div');
    expect(editIn).toBeTruthy();
    await user.click(within(editIn!).getByRole('button', { name: 'English' }));
    expect(screen.getByDisplayValue('English title')).toBeInTheDocument();
  });

  it('translate entire page fills English title and switches the view', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockResolvedValue({
      titleEn: 'Hello EN',
      excerptEn: '',
      results: [],
      errors: [],
    });
    renderAdmin(
      <PostEditor
        initialArticle={article({ id: 'art-1', title: 'こんにちは' })}
      />
    );
    await user.click(translateButtons()[0]);
    await waitFor(() =>
      expect(screen.getByDisplayValue('Hello EN')).toBeInTheDocument()
    );
  });

  it('disables translate when there is nothing to translate', () => {
    renderAdmin(<PostEditor />);
    expect(translateButtons()[0]).toBeDisabled();
  });

  it('does not start a second translate while one is in flight', async () => {
    const user = userEvent.setup();
    translateArticleEnAction.mockImplementation(() => new Promise(() => {}));
    renderAdmin(
      <PostEditor initialArticle={article({ id: 'art-1', title: 'T' })} />
    );
    await user.click(translateButtons()[0]);
    const inFlight = await screen.findAllByRole('button', {
      name: /Translating/,
    });
    expect(translateArticleEnAction).toHaveBeenCalledTimes(1);
    expect(inFlight[0]).toBeDisabled();
    await user.click(inFlight[0]);
    expect(translateArticleEnAction).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('button', { name: 'Generate English' })
    ).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Generating…' })).toBeNull();
  });

  it('hides the Publish button without articles.publish', () => {
    renderAdmin(<PostEditor />, { permissions: ['articles.edit'] });
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('hides Publish on an archived article without articles.archive', () => {
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          title: 'T',
          status: 'archived',
        })}
      />,
      { permissions: ['articles.edit', 'articles.publish'] }
    );
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
  });

  it('shows Publish on an archived article when the user can also archive', () => {
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          title: 'T',
          status: 'archived',
        })}
      />,
      {
        permissions: ['articles.edit', 'articles.publish', 'articles.archive'],
      }
    );
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
  });

  it('hides Save draft on a published article without articles.publish', () => {
    renderAdmin(
      <PostEditor
        initialArticle={article({
          id: 'art-1',
          title: 'T',
          status: 'published',
        })}
      />,
      { permissions: ['articles.edit'] }
    );
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull();
  });
});
