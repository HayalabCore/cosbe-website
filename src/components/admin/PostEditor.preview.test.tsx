import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAdmin } from '@/test/render-admin';
import { listItem } from '@/test/fixtures/articles';
import type { Article } from '@/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/admin/posts/new',
}));
// The real block editor: these tests are about what it keeps during a preview.
vi.mock('next/dynamic', async () => {
  const { default: BlockEditor } = await import('./BlockEditor');
  return {
    default: (load: () => unknown) =>
      String(load).includes('BlockEditor') ? BlockEditor : () => null,
  };
});
vi.mock('@/components/admin/AdminViewArticleContext', () => ({
  useAdminViewArticleLink: () => ({ setViewArticleHref: vi.fn() }),
}));
vi.mock('@/actions/articles', () => ({
  createArticleAction: vi.fn(),
  updateArticleAction: vi.fn(),
}));
const translateBlockEnAction = vi.fn();
vi.mock('@/actions/block-translation', () => ({
  translateArticleEnAction: vi.fn(),
  translateArticleMetaEnAction: vi.fn(),
  translateBlockEnAction: (...a: unknown[]) => translateBlockEnAction(...a),
}));

import PostEditor from './PostEditor';

const item = listItem();
const article: Article = {
  ...item,
  status: 'draft',
  blocks: [
    {
      id: 'p1',
      type: 'paragraph',
      content: '<p>日本語</p>',
      contentEn: '<p>Old English</p>',
    },
  ],
  toc: [],
  publishedAt: null,
  updatedAt: item.createdAt,
};

const paragraph = () =>
  within(screen.getByRole('toolbar', { name: 'Paragraph' }));

describe('PostEditor preview', () => {
  let finish: (r: unknown) => void;
  beforeEach(() => {
    translateBlockEnAction.mockReset().mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        })
    );
  });

  it('shows a translation that arrives after a look at the preview', async () => {
    const user = userEvent.setup();
    renderAdmin(<PostEditor initialArticle={article} />);
    await user.click(
      paragraph().getByRole('button', { name: 'Generate English' })
    );
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    // The English tab is already open, with the text from before.
    await user.click(paragraph().getByRole('button', { name: 'English' }));
    expect(screen.getByText('Old English')).toBeVisible();

    await act(async () =>
      finish({ type: 'paragraph', contentEn: '<p>New English</p>' })
    );
    expect(screen.getByText('New English')).toBeVisible();
    expect(screen.queryByText('Old English')).not.toBeInTheDocument();
  });

  it('shows only the preview while previewing', async () => {
    const user = userEvent.setup();
    renderAdmin(<PostEditor initialArticle={article} />);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(
      screen.queryByRole('button', { name: 'Generate English' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });
});
