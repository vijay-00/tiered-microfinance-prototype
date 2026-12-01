import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

/** The secretary's headline tiles, in the federation dashboard's order and colours. */
describe('the society dashboard', () => {
  it('leads with what it owes the federation, what came in and what members owe, then what is overdue', async () => {
    renderApp('/dashboard');
    await screen.findByRole('region', { name: 'Income' });
    const tiles = [...document.querySelectorAll('.g-home > .g-tiles > .g-tile')];
    expect(tiles.map((t) => [...t.classList].find((c) => ['blue', 'green', 'purple', 'coral'].includes(c)))).toEqual(['blue', 'green', 'purple', 'coral']);
    expect(tiles.map((t) => t.querySelector('p')?.textContent)).toEqual([
      'Owed to the federation',
      expect.stringMatching(/^Collected, /),
      'Loans outstanding',
      expect.stringMatching(/^Overdue now · /),
    ]);
  });
});
