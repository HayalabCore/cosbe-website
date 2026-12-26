import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAdmin } from '@/test/render-admin';
import type { ContentBlock } from '@/types';

const translateBlockEnAction = vi.fn();
vi.mock('@/actions/block-translation', () => ({
  translateBlockEnAction: (...a: unknown[]) => translateBlockEnAction(...a),
}));

import BlockEditor from './BlockEditor';

// The insert menu tracks its own size to stay on screen; jsdom has no
// ResizeObserver.
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);

const heading: ContentBlock = {
  id: 'h1',
  type: 'heading',
  level: 2,
  content: 'Intro',
};

describe('BlockEditor canvas', () => {
  it('inserts the best match for a typed search', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderAdmin(<BlockEditor blocks={[heading]} onChange={onChange} />);

    await user.click(screen.getByRole('button', { name: /Insert block/ }));
    const search = screen.getByRole('combobox', { name: 'Search blocks' });
    await user.type(search, 'ta');
    // A name match ranks above a description match ("citation").
    const options = within(
      screen.getByRole('listbox', { name: 'Insert block' })
    ).getAllByRole('option');
    expect(options[0]).toHaveTextContent('Table');
    await user.keyboard('{Enter}');

    const next = onChange.mock.calls[0][0] as ContentBlock[];
    expect(next.map((b) => b.type)).toEqual(['heading', 'table']);
  });

  it('moves a block’s language controls into its toolbar', () => {
    renderAdmin(<BlockEditor blocks={[heading]} onChange={vi.fn()} />);
    const toolbar = screen.getByRole('toolbar', { name: 'Heading' });
    expect(
      within(toolbar).getByRole('button', { name: 'English' })
    ).toBeInTheDocument();
    expect(
      within(toolbar).getByRole('button', { name: 'Generate English' })
    ).toBeInTheDocument();
    // Only once: nothing is left above the field.
    expect(screen.getAllByRole('button', { name: 'English' })).toHaveLength(1);
  });
});

describe('BlockEditor translation', () => {
  let current: ContentBlock[] = [];
  let pending: { resolve: (r: unknown) => void; reject: (e: Error) => void }[];

  function Host({ initial }: { initial: ContentBlock[] }) {
    const [blocks, setBlocks] = useState(initial);
    current = blocks;
    return <BlockEditor blocks={blocks} onChange={setBlocks} />;
  }
  const generate = (i: number) =>
    screen.getAllByRole('button', { name: 'Generate English' })[i];

  beforeEach(() => {
    pending = [];
    translateBlockEnAction.mockReset().mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          pending.push({ resolve, reject });
        })
    );
    vi.spyOn(window, 'alert')
      .mockReset()
      .mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const a: ContentBlock = { id: 'a', type: 'heading', level: 2, content: '甲' };
  const b: ContentBlock = { id: 'b', type: 'heading', level: 2, content: '乙' };

  it('keeps both results when two blocks are translated at once', async () => {
    const user = userEvent.setup();
    renderAdmin(<Host initial={[a, b]} />);
    const second = generate(1);
    await user.click(generate(0));
    await user.click(second);
    await act(async () =>
      pending[1].resolve({ type: 'heading', contentEn: 'B' })
    );
    await act(async () =>
      pending[0].resolve({ type: 'heading', contentEn: 'A' })
    );
    expect(current).toEqual([
      { ...a, contentEn: 'A' },
      { ...b, contentEn: 'B' },
    ]);
  });

  it('shows the English once it arrives', async () => {
    const user = userEvent.setup();
    renderAdmin(<Host initial={[a]} />);
    await user.click(generate(0));
    await act(async () =>
      pending[0].resolve({ type: 'heading', contentEn: 'A' })
    );
    expect(screen.getByDisplayValue('A')).toBeInTheDocument();
  });

  it('keeps text typed in another block during a translation', async () => {
    const user = userEvent.setup();
    renderAdmin(<Host initial={[a, b]} />);
    await user.click(generate(0));
    await user.type(screen.getByDisplayValue('乙'), '丙');
    await act(async () =>
      pending[0].resolve({ type: 'heading', contentEn: 'A' })
    );
    expect(current).toEqual([
      { ...a, contentEn: 'A' },
      { ...b, content: '乙丙' },
    ]);
  });

  it('keeps an edit to the block being translated and says so', async () => {
    const user = userEvent.setup();
    renderAdmin(<Host initial={[a]} />);
    await user.click(generate(0));
    await user.type(screen.getByDisplayValue('甲'), '丙');
    await act(async () =>
      pending[0].resolve({ type: 'heading', contentEn: 'A' })
    );
    expect(current).toEqual([{ ...a, content: '甲丙' }]);
    expect(window.alert).toHaveBeenCalledWith(
      expect.stringContaining('edited during translation')
    );
  });

  const blocks: ContentBlock[] = [
    { ...a, contentEn: 'Old' },
    { id: 'p', type: 'paragraph', content: '<p>文</p>', contentEn: 'Old' },
    {
      id: 'l',
      type: 'list',
      listType: 'bullet',
      items: ['一'],
      itemsEn: ['Old'],
    },
    { id: 'q', type: 'quote', content: '引用', contentEn: 'Old' },
    {
      id: 'c',
      type: 'callout',
      variant: 'info',
      content: '注',
      contentEn: 'Old',
    },
    { id: 'i', type: 'image', url: '', alt: '写真', altEn: 'Old' },
    {
      id: 'e',
      type: 'embed',
      embedType: 'youtube',
      url: '',
      title: '動画',
      titleEn: 'Old',
    },
    {
      id: 't',
      type: 'table',
      headers: ['列'],
      rows: [['値']],
      headersEn: ['Old'],
      rowsEn: [['Old']],
    },
  ];
  it.each(blocks.map((x) => [x.type, x] as const))(
    '%s keeps its English and shows a readable message on failure',
    async (_, block) => {
      const user = userEvent.setup();
      renderAdmin(<Host initial={[block]} />);
      await user.click(generate(0));
      await act(async () => pending[0].reject(new Error('React error #441')));
      expect(current).toEqual([block]);
      expect(window.alert).toHaveBeenCalledWith(
        'Translation failed. Please try again.'
      );
    }
  );
});
