import { Check, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { DocumentList } from '@/components/Documents';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { Field, Input, Textarea } from '@/components/ui/form';
import { Table, TBody, TD, TH, THead } from '@/components/ui/table';
import type { JoinRow } from '@/domain/joining';
import { formatPaise, parseRupees } from '@/domain/money';
import { canOnBook } from '@/domain/permissions';
import { formatDate, plural } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { selectCurrentUser } from '@/store/selectors';

/** The share capital a new member pays on joining, as the form suggests it. */
const DEFAULT_SHARE = 100_000;

/**
 * The people who asked to join this book, for its head: the society's
 * secretary, or for the federation's direct members the apex officer. Each is
 * admitted, with the register completed, or turned down with a reason the
 * person sees. Shown only while someone is waiting.
 */
export function JoinQueue({ societyId, direct }: { societyId: string; direct: boolean }) {
  const user = useAppStore(selectCurrentUser);
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const { data } = useQuery(`join-queue:${societyId}:${version}`, () => repositories.members.getJoinQueue(societyId));
  const [admitting, setAdmitting] = useState<JoinRow>();
  const [declining, setDeclining] = useState<JoinRow>();
  const [done, setDone] = useState<string>();
  const canDecide = canOnBook(user.role, 'ADMIT_MEMBER', direct);

  if (!data || (data.length === 0 && !done)) return null;
  return (
    <section aria-label="Waiting to join" className="mb-5">
      {done ? (
        <p role="status" className="mb-3 rounded-md bg-good-soft px-3 py-2 text-sm text-good">
          {done}
        </p>
      ) : null}
      {data.length > 0 ? (
        <Card>
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
            <UserPlus className="size-5 text-primary" aria-hidden />
            <h2 className="text-base font-semibold">Waiting to join</h2>
            <span className="text-sm text-muted-foreground">
              {plural(data.length, 'person', 'people')} asked to join {direct ? 'the federation directly' : 'the society'}.
              {canDecide ? ' Check who they are, then admit them or turn them down.' : ''}
            </span>
          </div>
          <Table>
            <caption className="sr-only">People waiting to join</caption>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Mobile number</TH>
                <TH>Asked on</TH>
                <TH>Documents</TH>
                {canDecide ? <TH className="text-right">Decide</TH> : null}
              </tr>
            </THead>
            <TBody>
              {data.map((row) => (
                <tr key={row.id}>
                  <TD className="font-medium">{row.name}</TD>
                  <TD className="num">{row.phone}</TD>
                  <TD>{formatDate(row.requestedOn)}</TD>
                  <TD className="text-sm text-muted-foreground">
                    {row.documents.length > 0 ? `${row.documents.length} attached` : 'None attached'}
                  </TD>
                  {canDecide ? (
                    <TD className="text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setDeclining(row)} aria-label={`Turn down ${row.name}`}>
                          <X aria-hidden /> Turn down
                        </Button>
                        <Button size="sm" onClick={() => setAdmitting(row)} aria-label={`Approve ${row.name}`}>
                          <Check aria-hidden /> Approve
                        </Button>
                      </div>
                    </TD>
                  ) : null}
                </tr>
              ))}
            </TBody>
          </Table>
        </Card>
      ) : null}
      {admitting ? (
        <AdmitDialog
          row={admitting}
          direct={direct}
          onClose={(message) => {
            setAdmitting(undefined);
            if (message) setDone(message);
          }}
        />
      ) : null}
      {declining ? (
        <DeclineDialog
          row={declining}
          onClose={(message) => {
            setDeclining(undefined);
            if (message) setDone(message);
          }}
        />
      ) : null}
    </section>
  );
}

function AdmitDialog({ row, direct, onClose }: { row: JoinRow; direct: boolean; onClose: (message?: string) => void }) {
  const repositories = useRepositories();
  const [village, setVillage] = useState('');
  const [occupation, setOccupation] = useState('');
  const [shareText, setShareText] = useState(String(DEFAULT_SHARE / 100));
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const share = parseRupees(shareText);
  const villageError = village.trim() ? undefined : 'Enter the village or town they live in.';
  const occupationError = occupation.trim() ? undefined : 'Enter what they do for a living.';
  const shareError = share === undefined || share < 0 ? 'Enter the share capital in rupees.' : undefined;

  async function confirm() {
    setTouched(true);
    if (villageError || occupationError || shareError) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.members.admit({ requestId: row.id, village, occupation, shareCapital: share! });
    setPending(false);
    if (result.ok) onClose(`${row.name} is now a member, number ${result.membershipNo}. They can apply for a loan.`);
    else setError(result.error);
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Approve {row.name}</DialogTitle>
        <DialogDescription>
          {row.phone}. Check their papers and complete the register. They get their membership number
          {direct ? ' as a direct member of the federation' : ''} and can apply for a loan.
        </DialogDescription>
        <form
          className="mt-4 space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <div role="group" aria-label="Their documents" className="space-y-2">
            <span className="text-sm font-medium">Their documents</span>
            <DocumentList documents={row.documents} empty="They attached no documents: check them in person." />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Village or town" error={touched ? villageError : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} value={village} onChange={(e) => setVillage(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
              )}
            </Field>
            <Field label="Occupation" error={touched ? occupationError : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} value={occupation} onChange={(e) => setOccupation(e.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
              )}
            </Field>
          </div>
          <Field label="Share capital paid (₹)" error={touched ? shareError : undefined} hint={`Usually ${formatPaise(DEFAULT_SHARE)} on joining.`}>
            {({ id, describedBy, invalid }) => (
              <Input
                id={id}
                inputMode="decimal"
                value={shareText}
                onChange={(e) => setShareText(e.target.value)}
                aria-describedby={describedBy}
                aria-invalid={invalid}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? 'Approving…' : 'Approve as a member'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeclineDialog({ row, onClose }: { row: JoinRow; onClose: (message?: string) => void }) {
  const repositories = useRepositories();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const reasonError = reason.trim() ? undefined : 'Say why, so they know. They see it on their home screen.';

  async function confirm() {
    setTouched(true);
    if (reasonError) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.members.declineJoin(row.id, reason);
    setPending(false);
    if (result.ok) onClose(`${row.name}’s request was turned down. They see your reason when they log in.`);
    else setError(result.error);
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-lg">
        <DialogTitle>Turn down {row.name}</DialogTitle>
        <DialogDescription>{row.phone}. They see your reason, and can ask again.</DialogDescription>
        <form
          className="mt-4 space-y-4"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          <Field label="Reason" error={touched ? reasonError : undefined}>
            {({ id, describedBy, invalid }) => (
              <Textarea
                id={id}
                rows={3}
                placeholder="For example: lives outside the society’s area"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                aria-describedby={describedBy}
                aria-invalid={invalid}
              />
            )}
          </Field>
          {error ? (
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="bg-bad hover:bg-bad/90" disabled={pending}>
              {pending ? 'Turning down…' : 'Turn down'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
