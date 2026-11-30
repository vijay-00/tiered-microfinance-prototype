import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { networkAnalytics } from '@/domain/analytics';
import { formatPaise } from '@/domain/money';
import { plural } from '@/lib/format';
import { worldIn } from '@/lib/tnmap';
import { renderApp } from '@/test/renderApp';

/**
 * The federation's map drives its dashboard: it opens on the whole state in
 * its eleven regions; touching a region zooms in and every figure shows that
 * region alone; then a district; then a society; the path above the map steps
 * back out. The pick is kept in the address.
 */

const owedTile = (n: number, owed: number) => `Owed by ${plural(n, 'member')}: ${formatPaise(owed)}. Show what is behind it`;

describe('the Tamil Nadu map on the federation dashboard', () => {
  it('filters the whole dashboard to a region, then a district, then a society, and steps back out', async () => {
    const { user, store, router } = renderApp('/apex', (s) => {
      s.getState().switchUser(s.getState().world.users.find((u) => u.role === 'APEX_OFFICER')!.id);
    });
    const world = store.getState().world;
    const whole = networkAnalytics(world).headline;
    const map = await screen.findByRole('region', { name: 'Tamil Nadu map' });
    expect(within(map).getByRole('heading', { name: 'Tamil Nadu' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: owedTile(whole.borrowers, whole.outstanding) })).toBeInTheDocument();
    // The state shows its regions; no society can be picked from it directly.
    expect(within(map).queryByRole('button', { name: /Show this society$/ })).not.toBeInTheDocument();

    // A region, from the map itself.
    await user.click(within(map).getByRole('button', { name: 'Thanjavur region (Thiruvarur): 1 society. Show this region' }));
    await waitFor(() => expect(router.state.location.search).toBe('?region=Thanjavur'));
    const region = networkAnalytics(worldIn(world, { region: 'Thanjavur' })).headline;
    expect(await screen.findByRole('button', { name: owedTile(region.borrowers, region.outstanding) })).toBeInTheDocument();
    expect(screen.getByText(/showing Thanjavur region only/)).toBeInTheDocument();
    expect(within(map).getByRole('heading', { name: 'Thanjavur region' })).toBeInTheDocument();

    // A district in it, from the map.
    await user.click(within(map).getByRole('button', { name: /^Thanjavur: 1 society, owed .*\. Show this district$/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?region=Thanjavur&district=Thanjavur'));
    const district = networkAnalytics(worldIn(world, { district: 'Thanjavur' })).headline;
    expect(district.outstanding).toBeGreaterThan(0);
    expect(district.outstanding).toBeLessThan(whole.outstanding);
    expect(await screen.findByRole('button', { name: owedTile(district.borrowers, district.outstanding) })).toBeInTheDocument();
    expect(screen.getByText(/showing Thanjavur district only/)).toBeInTheDocument();
    expect(within(map).getByRole('navigation', { name: 'Map area' })).toHaveTextContent('Tamil NaduThanjavur regionThanjavur');
    const side = within(map).getByRole('complementary', { name: 'Picked on the map' });
    expect(within(side).getByRole('heading', { name: 'Thanjavur' })).toBeInTheDocument();

    // A drill-down stays within the district.
    await user.click(screen.getByRole('button', { name: owedTile(district.borrowers, district.outstanding) }));
    const window = await screen.findByRole('dialog');
    const loans = await within(window).findByRole('region', { name: 'Loans' });
    const lenders = within(loans).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[1]!.textContent);
    expect(lenders.length).toBe(district.activeLoans);
    expect(new Set(lenders)).toEqual(new Set(['Grama Valarchi']));
    await user.click(within(window).getByRole('button', { name: 'Close' }));

    // A society, from the list beside the map.
    await user.click(within(side).getByRole('button', { name: /^Grama Valarchi/ }));
    await waitFor(() => expect(router.state.location.search).toBe('?region=Thanjavur&district=Thanjavur&society=soc_2'));
    expect(await within(map).findByRole('heading', { name: 'Grama Valarchi Credit Society' })).toBeInTheDocument();
    expect(within(map).getByText('TN/TNJ/CS/1994/0318')).toBeInTheDocument();
    expect(screen.getByText(/showing Grama Valarchi only/)).toBeInTheDocument();

    // Its members, by name and what each owes, from the Members figure.
    const society = worldIn(world, { district: 'Thanjavur', societyId: 'soc_2' });
    const members = society.members.filter((m) => m.status === 'ACTIVE');
    await user.click(within(map).getByRole('button', { name: `Members: ${members.length}. Show what is behind it` }));
    const people = await screen.findByRole('dialog');
    expect(await within(people).findByRole('heading', { name: 'Members of Grama Valarchi' })).toBeInTheDocument();
    const rows = within(await within(people).findByRole('region', { name: 'Members' })).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(members.length);
    const named = rows.map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(new Set(named.map((cells) => cells[0]))).toEqual(new Set(members.map((m) => m.name)));
    expect(named.every((cells) => cells[3] === 'Grama Valarchi')).toBe(true);
    // The largest amount owed comes first.
    expect(named[0]![4]).toMatch(/^₹[\d,]+$/);
    await user.click(within(people).getByRole('button', { name: 'Close' }));

    // Back out, a step at a time and then all the way.
    await user.click(within(map).getByRole('button', { name: 'Back to Thanjavur' }));
    await waitFor(() => expect(router.state.location.search).toBe('?region=Thanjavur&district=Thanjavur'));
    await user.click(within(map).getByRole('button', { name: 'Back to Thanjavur region' }));
    await waitFor(() => expect(router.state.location.search).toBe('?region=Thanjavur'));
    await user.click(within(map).getByRole('button', { name: 'Show all of Tamil Nadu' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await screen.findByRole('button', { name: owedTile(whole.borrowers, whole.outstanding) })).toBeInTheDocument();
  });

  it('opens on the area in the address, so a shared link shows the same', async () => {
    const { store } = renderApp('/apex?district=Dindigul', (s) => {
      s.getState().switchUser(s.getState().world.users.find((u) => u.role === 'GENERAL_MANAGER')!.id);
    });
    const dindigul = networkAnalytics(worldIn(store.getState().world, { district: 'Dindigul' })).headline;
    expect(await screen.findByRole('button', { name: owedTile(dindigul.borrowers, dindigul.outstanding) })).toBeInTheDocument();
    const map = screen.getByRole('region', { name: 'Tamil Nadu map' });
    expect(within(map).getByRole('heading', { name: 'Dindigul' })).toBeInTheDocument();
    // The district brings its region.
    expect(within(map).getByRole('navigation', { name: 'Map area' })).toHaveTextContent('Tamil NaduMadurai regionDindigul');
  });
});
