import { cleanup, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { networkAnalytics } from '@/domain/analytics';
import { formatPaise } from '@/domain/money';
import { renderApp } from '@/test/renderApp';

/**
 * The federation's dashboard opens with paid out, principal repaid and owed,
 * then the EMIs collected this year split into principal and interest; the
 * portfolio at risk is the overdue card's gauge. Repayments show principal and
 * interest together, or either alone. The owners see the money and its
 * health, without the working cards.
 */
describe('the federation dashboard', () => {
  it('leads with paid out, principal repaid and owed, then the EMIs collected', async () => {
    const { store } = renderApp('/apex', (s) => {
      s.getState().switchUser(s.getState().world.users.find((u) => u.role === 'APEX_OFFICER')!.id);
    });
    await screen.findByRole('region', { name: 'Repayments' });
    const tiles = [...document.querySelectorAll('.g-home > .g-tiles')];
    expect(tiles.map((t) => [...t.querySelectorAll('.g-tile')].map((x) => x.textContent?.replace(/^[^A-Za-z]+/, '')))).toEqual([
      ['Paid out this year', 'Principal repaid this year', expect.stringMatching(/^Owed by \d+ members?$/)],
    ]);
    // The portfolio at risk is the overdue card's gauge.
    const overdue = screen.getByRole('region', { name: 'Overdue and at risk' });
    expect(within(overdue).getByRole('button', { name: /^Portfolio at risk: \d+\.\d%\. Show what is behind it$/ })).toBeInTheDocument();

    const year = networkAnalytics(store.getState().world).cameBack.YEARLY.at(-1)!;
    expect(year.societiesPrincipal + year.societiesInterest).toBe(year.fromSocieties);
    const principal = year.societiesPrincipal + year.directPrincipal;
    const interest = year.societiesInterest + year.directInterest;
    expect(tiles[0]).toHaveTextContent(formatPaise(principal));
    // Under the tiles, the EMIs collected this year: in all, then principal and interest.
    const emi = screen.getByRole('region', { name: 'EMI collected this year' });
    expect(emi).toHaveTextContent(`Total EMI collected this year${formatPaise(principal + interest)}`);
    expect(emi).toHaveTextContent(`Principal ${formatPaise(principal)}`);
    expect(emi).toHaveTextContent(`Interest ${formatPaise(interest)}`);
  });

  it('shows repayments as principal and interest together, or either alone', async () => {
    const { user, store } = renderApp('/apex', (s) => {
      s.getState().switchUser(s.getState().world.users.find((u) => u.role === 'APEX_OFFICER')!.id);
    });
    const card = await screen.findByRole('region', { name: 'Repayments' });
    const year = networkAnalytics(store.getState().world).cameBack.YEARLY.at(-1)!;
    const chevron = within(card).getByRole('button', { name: 'Show repayments as: Principal + interest' });
    expect(card).toHaveTextContent(`Repaid through society, this year${formatPaise(year.fromSocieties)}`);

    await user.click(chevron);
    const choices = await screen.findAllByRole('menuitemradio');
    expect(choices.map((o) => [o.textContent, o.getAttribute('aria-checked')])).toEqual([
      ['Principal + interest', 'true'],
      ['Principal', 'false'],
      ['Interest', 'false'],
    ]);
    await user.click(screen.getByRole('menuitemradio', { name: 'Principal' }));
    expect(card).toHaveTextContent(`Repaid through society, this year · principal${formatPaise(year.societiesPrincipal)}`);
    expect(within(card).getByRole('img', { name: /^Principal coming back/ })).toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: 'Show repayments as: Principal' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Interest' }));
    expect(card).toHaveTextContent(`Repaid through society, this year · interest${formatPaise(year.societiesInterest)}`);
  });
  it('opens what lies behind every tile, the EMIs collected and the figures under the chart', async () => {
    const { user } = renderApp('/apex', (s) => {
      s.getState().switchUser(s.getState().world.users.find((u) => u.role === 'APEX_OFFICER')!.id);
    });
    await screen.findByRole('region', { name: 'Repayments' });
    const open = async (name: RegExp, title: RegExp) => {
      await user.click(screen.getAllByRole('button', { name })[0]!);
      const window = await screen.findByRole('dialog');
      expect(await within(window).findByRole('heading', { name: title })).toBeInTheDocument();
      await user.click(within(window).getByRole('button', { name: 'Close' }));
    };
    await open(/^Paid out this year: /, /^Paid out this year$/);
    await open(/^Principal repaid this year: /, /^Principal repaid this year$/);
    await open(/^Owed by \d+ members?: /, /^Owed by/);
    await open(/^Total EMI collected this year: /, /^EMI collected this year$/);
    await open(/^Interest collected this year: /, /^Interest collected this year$/);
    await open(/^Repaid through society, this year: /, /^Repaid through society, this year$/);
    await open(/^Credit limit: /, /^Credit limits$/);
    await open(/^Still free to lend: /, /^Funds for direct lending$/);
    await open(/^Collection efficiency this year: /, /^Collection this year$/);
    await open(/^Portfolio at risk: /, /^Portfolio at risk$/);
  });
  it('shows the General Manager and the Assistant Registrar the money and its health, without the working cards', async () => {
    for (const role of ['GENERAL_MANAGER', 'REGISTRAR'] as const) {
      renderApp('/apex', (s) => {
        s.getState().switchUser(s.getState().world.users.find((u) => u.role === role)!.id);
      });
      await screen.findByRole('region', { name: 'EMI collected this year' });
      const cards = [...document.querySelectorAll('.g-home > section')].map((s) => s.getAttribute('aria-label'));
      expect(cards).toEqual([
        'Tamil Nadu map',
        'EMI collected this year',
        'Overdue and at risk',
        'Collection efficiency',
        'Money out and money in',
        'Where the money is',
        'By loan type',
        'Society requests',
      ]);
      cleanup();
    }
  });
});
