import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

/**
 * A presenter stops the automatic tour part-way to show the audience a
 * screen. Starting the tour again asks whether to continue from that step or
 * start fresh.
 */

const DEMO = { demo: { societyId: 'soc_1', members: 1 }, today: '2026-11-26' } as const;
const bar = () => screen.getByRole('region', { name: 'Automatic tour' });

async function openTour(user: ReturnType<typeof renderApp>['user']) {
  await user.click(screen.getByRole('button', { name: /Walkthrough/ }));
  await user.click(await screen.findByRole('menuitem', { name: /Automatic tour/ }));
}

describe('stopping and starting the automatic tour again', () => {
  beforeEach(() => window.localStorage.clear());

  it('starts straight away the first time, and asks continue or start fresh after a stop part-way', async () => {
    const { user } = renderApp('/', undefined, DEMO);
    await openTour(user);
    expect(await screen.findByText(/step 1 of 21/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Start the tour from where?' })).not.toBeInTheDocument();

    await user.click(within(bar()).getByRole('button', { name: 'Pause the tour' }));
    for (let k = 0; k < 6; k += 1) await user.click(within(bar()).getByRole('button', { name: /^Next/ }));
    expect(within(bar()).getByText(/step 7 of 21/)).toBeInTheDocument();
    await user.click(within(bar()).getByRole('button', { name: 'Stop the tour' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Automatic tour' })).not.toBeInTheDocument());

    // Again: the tour asks from where.
    await openTour(user);
    const ask = await screen.findByRole('dialog', { name: 'Start the tour from where?' });
    expect(ask).toHaveTextContent(/You stopped at step 7 of 21/);

    // Continue: back at step 7, with the first six steps' work still in the demo.
    await user.click(within(ask).getByRole('button', { name: /^Continue from step 7/ }));
    expect(await within(bar()).findByText(/step 7 of 21/)).toBeInTheDocument();

    // Stopped again, then start fresh: step 1 on a reset demo, and nothing left to continue.
    await user.click(within(bar()).getByRole('button', { name: 'Stop the tour' }));
    await openTour(user);
    await user.click(within(await screen.findByRole('dialog', { name: 'Start the tour from where?' })).getByRole('button', { name: /^Start fresh/ }));
    expect(await within(bar()).findByText(/step 1 of 21/)).toBeInTheDocument();
    await user.click(within(bar()).getByRole('button', { name: 'Stop the tour' }));
    await openTour(user);
    expect(await screen.findByText(/step 1 of 21/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Start the tour from where?' })).not.toBeInTheDocument();
  });

  it('forgets the stopped step when the demo is reset', async () => {
    const { user, store } = renderApp('/', undefined, DEMO);
    await openTour(user);
    await user.click(within(bar()).getByRole('button', { name: 'Pause the tour' }));
    for (let k = 0; k < 4; k += 1) await user.click(within(bar()).getByRole('button', { name: /^Next/ }));
    await user.click(within(bar()).getByRole('button', { name: 'Stop the tour' }));
    expect(window.localStorage.getItem('tmp.tour.resume')).not.toBeNull();

    store.getState().reset();
    await waitFor(() => expect(window.localStorage.getItem('tmp.tour.resume')).toBeNull());
    await openTour(user);
    expect(await screen.findByText(/step 1 of 21/)).toBeInTheDocument();
  });
});
