import { useLayoutEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderAdmin } from '@/test/render-admin';
import type { CaseStudyMeta } from '@/types';

const translateBlockEnAction = vi.fn();
vi.mock('@/actions/block-translation', () => ({
  translateBlockEnAction: (...a: unknown[]) => translateBlockEnAction(...a),
}));

import CaseStudyMetaFields from './CaseStudyMetaFields';

let current: CaseStudyMeta;
/** Merges patches into the value it last rendered, like the import preview. */
function Host() {
  const [value, setValue] = useState<CaseStudyMeta>({
    aiModels: [],
    industry: '製造',
    industryEn: 'Old',
  });
  useLayoutEffect(() => {
    current = value;
  }, [value]);
  return (
    <CaseStudyMetaFields
      value={value}
      onChange={(patch) => setValue({ ...value, ...patch })}
    />
  );
}

describe('CaseStudyMetaFields translation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps text typed during the translation', async () => {
    const user = userEvent.setup();
    let finish: (r: unknown) => void = () => {};
    translateBlockEnAction.mockImplementation(
      () => new Promise((resolve) => (finish = resolve))
    );
    renderAdmin(<Host />);
    await user.click(screen.getByRole('button', { name: 'Generate English' }));
    await user.type(screen.getByDisplayValue('製造'), '業');
    await act(async () => finish({ type: 'list', itemsEn: ['Manufacturing'] }));
    expect(current).toMatchObject({
      industry: '製造業',
      industryEn: 'Manufacturing',
    });
  });

  it('keeps the English and shows a readable message on failure', async () => {
    const user = userEvent.setup();
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    translateBlockEnAction.mockRejectedValue(new Error('React error #441'));
    renderAdmin(<Host />);
    await user.click(screen.getByRole('button', { name: 'Generate English' }));
    expect(alert).toHaveBeenCalledWith('Translation failed. Please try again.');
    expect(current.industryEn).toBe('Old');
  });
});
