import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '@/test/renderApp';

/**
 * A new person joins, as the demo runs it: from the member picker they ask to
 * join with a name and a phone number, and wait. The head admits them (the
 * Society Secretary for the society, the Apex Officer for the federation) and
 * from then on the same login is a member's, who can apply for a loan.
 */

const DEMO = { demo: { societyId: 'soc_1', members: 2 }, startAs: 'MEMBER' as const };
const demoBar = () => screen.getByRole('region', { name: 'Demo controls' });
const sidebar = () => screen.getByRole('navigation', { name: 'Main' });
type Ui = ReturnType<typeof renderApp>['user'];
const viewAs = (user: Ui, role: string) => user.selectOptions(within(demoBar()).getByRole('combobox'), role);

async function closePopups(user: Ui) {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 30));
    const dialog = screen.queryByRole('dialog');
    if (!dialog) return;
    await user.click(within(dialog).getByRole('button', { name: /^(Close|Later)$/ }));
  }
}

async function askToJoin(user: Ui, name: string, phone: string, where: RegExp) {
  await user.click(within(demoBar()).getByRole('button', { name: /^Member: / }));
  await user.click(await screen.findByRole('menuitem', { name: /New member — join/ }));
  const form = await screen.findByRole('region', { name: 'Join form' });
  // Nothing filled in: it says what is missing.
  await user.click(within(form).getByRole('button', { name: 'Ask to join' }));
  expect(within(form).getByText('Enter your name.')).toBeInTheDocument();
  expect(within(form).getByText('Enter your 10-digit mobile number.')).toBeInTheDocument();
  expect(within(form).getByText('Attach all six documents.')).toBeInTheDocument();
  await user.type(within(form).getByLabelText('Your name'), name);
  await user.type(within(form).getByLabelText('Mobile number'), phone);
  await user.click(within(form).getByRole('radio', { name: where }));
  await user.click(within(form).getByRole('button', { name: 'Use sample files' }));
  await user.click(within(form).getByRole('button', { name: 'Ask to join' }));
}

describe('a new member joins', () => {
  it('asks to join the society, waits, is approved by the secretary, and can then apply', async () => {
    const { user, store, router } = renderApp('/', undefined, DEMO);
    await waitFor(() => expect(router.state.location.pathname).toBe('/me'));
    await closePopups(user);

    await askToJoin(user, 'Murugan Arumugam', '98421 36570', /^Metro Society/);
    const waiting = await screen.findByRole('region', { name: 'Your request to join' });
    expect(waiting).toHaveTextContent('Waiting for approval');
    expect(waiting).toHaveTextContent('The Society Secretary checks who you are and approves');
    expect(store.getState().session.userId).toMatch(/^usr_join_/);
    // Not a member yet: no way to apply.
    expect(within(sidebar()).queryByRole('link', { name: 'Apply for a loan' })).not.toBeInTheDocument();
    await user.click(within(demoBar()).getByRole('button', { name: /^Member: Murugan Arumugam/ }));
    expect(await screen.findByRole('menuitem', { name: /Murugan Arumugam.*Waiting to join · Metro Society/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // The secretary hears of it, and approves.
    await viewAs(user, 'Society Secretary');
    const message = await screen.findByRole('dialog', { name: 'A new member asks to join' });
    await user.click(within(message).getByRole('button', { name: 'See the request' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/members'));
    expect(within(sidebar()).getByRole('link', { name: /Members/ })).toHaveTextContent('1');
    const queue = await screen.findByRole('region', { name: 'Waiting to join' });
    expect(queue).toHaveTextContent('+91 98421 36570');
    await user.click(within(queue).getByRole('button', { name: 'Approve Murugan Arumugam' }));
    expect(queue).toHaveTextContent('6 attached');
    const admit = await screen.findByRole('dialog', { name: 'Approve Murugan Arumugam' });
    expect(within(admit).getByRole('group', { name: 'Their documents' })).toHaveTextContent(/Aadhaar card.*PAN card.*Ration card.*Bank passbook.*Income proof.*Passport photo/);
    await user.click(within(admit).getByRole('button', { name: 'Approve as a member' }));
    expect(within(admit).getByText('Enter the village or town they live in.')).toBeInTheDocument();
    await user.type(within(admit).getByLabelText('Village or town'), 'Ambattur');
    await user.type(within(admit).getByLabelText('Occupation'), 'Vegetable vendor');
    await user.click(within(admit).getByRole('button', { name: 'Approve as a member' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Murugan Arumugam is now a member, number MET-M-\d{4}/);
    const register = screen.getByRole('table', { name: 'Members of the society' });
    expect(within(register).getByRole('link', { name: 'Murugan Arumugam' })).toBeInTheDocument();

    // Back as Murugan: welcomed, and the usual member's flow from here.
    await viewAs(user, 'Member');
    await user.click(within(demoBar()).getByRole('button', { name: /^Member: / }));
    await user.click(await screen.findByRole('menuitem', { name: /Murugan Arumugam/ }));
    expect(await screen.findByRole('dialog', { name: 'Welcome to The Chennai Metropolitan Co-operative Housing Society Ltd No.900' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Apply for a loan' }));
    expect(await screen.findByLabelText('Lender: The Chennai Metropolitan Co-operative Housing Society Ltd No.900')).toBeInTheDocument();
    // The joining documents are on file: the loan asks only for a pay slip.
    const papers = screen.getByRole('group', { name: 'Documents' });
    expect(within(papers).getByText('Pay slip')).toBeInTheDocument();
    expect(within(papers).queryByText('Aadhaar card')).not.toBeInTheDocument();
    expect(within(papers).queryByText('Bank passbook')).not.toBeInTheDocument();
  });

  it('asks to join the federation directly, and the apex officer turns it down with a reason', async () => {
    const { user, router } = renderApp('/', undefined, DEMO);
    await waitFor(() => expect(router.state.location.pathname).toBe('/me'));
    await closePopups(user);

    await askToJoin(user, 'Lakshmi Ramasamy', '+91 94862 51730', /^The federation/);
    expect(await screen.findByRole('region', { name: 'Your request to join' })).toHaveTextContent('The Apex Officer checks who you are');

    await viewAs(user, 'Apex Officer');
    await closePopups(user);
    await user.click(within(sidebar()).getByRole('link', { name: /Members/ }));
    const queue = await screen.findByRole('region', { name: 'Waiting to join' });
    await user.click(within(queue).getByRole('button', { name: 'Turn down Lakshmi Ramasamy' }));
    const decline = await screen.findByRole('dialog', { name: 'Turn down Lakshmi Ramasamy' });
    await user.type(within(decline).getByLabelText('Reason'), 'Could not confirm the address');
    await user.click(within(decline).getByRole('button', { name: 'Turn down' }));
    expect(await screen.findByRole('status')).toHaveTextContent('turned down');

    // Lakshmi sees the reason, and may ask again.
    await viewAs(user, 'Member');
    await user.click(within(demoBar()).getByRole('button', { name: /^Member: / }));
    await user.click(await screen.findByRole('menuitem', { name: /Lakshmi Ramasamy/ }));
    await closePopups(user);
    const status = await screen.findByRole('region', { name: 'Your request to join' });
    expect(status).toHaveTextContent('Not approved');
    expect(status).toHaveTextContent('Could not confirm the address');
    expect(within(status).getByRole('link', { name: 'Ask again' })).toBeInTheDocument();
  });
});
