import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

/**
 * Every dashboard chart opens what lies behind it on a click: a window with
 * the figures and the loans, payments or applications that make it up, each
 * row opening its own page.
 */
describe('drilling into the dashboards', () => {
  it('opens the loans behind a loan type on the federation dashboard, and a loan from there', async () => {
    const { user, router } = renderApp('/apex', (store) => {
      store.getState().switchUser(store.getState().world.users.find((u) => u.role === 'APEX_OFFICER')!.id);
    });
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();

    const types = await screen.findByRole('region', { name: 'By loan type' });
    await user.click(within(types).getAllByRole('button', { name: /Show what is behind it$/ })[0]!);

    const window = await screen.findByRole('dialog');
    const loans = await within(window).findByRole('region', { name: 'Loans' });
    const rows = within(loans).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(0);

    await user.click(rows[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(router.state.location.pathname).toMatch(/^\/loans\//);
  });

  it('opens a society’s loans in an age group from its donut', async () => {
    const { user } = renderApp('/dashboard');
    const ageing = await screen.findByRole('region', { name: 'Ageing' });
    await user.click(within(ageing).getAllByRole('button', { name: /Show what is behind it$/ })[0]!);
    const window = await screen.findByRole('dialog');
    expect(await within(window).findByRole('heading', { name: /^Loans: / })).toBeInTheDocument();
    expect(within(await within(window).findByRole('region', { name: 'Loans' })).getAllByRole('row').length).toBeGreaterThan(1);
    await user.click(within(window).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
