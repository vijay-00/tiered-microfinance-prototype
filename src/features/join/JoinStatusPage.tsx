import { Check, Clock, UserPlus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { LoadingTiles } from '@/components/LoadingTiles';
import { PageHead, Pill } from '@/features/apex/glass';
import { formatDate } from '@/lib/format';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';
import { selectCurrentUser } from '@/store/selectors';

/**
 * The home of someone who asked to join and is not a member yet: where the
 * request stands, and nothing more. Once admitted, the same login opens the
 * member's own home.
 */
export function JoinStatusPage() {
  const user = useAppStore(selectCurrentUser);
  const version = useAppStore((s) => s.world.eventCount);
  const repositories = useRepositories();
  const { data: status, loading } = useQuery(`join-status:${user.id}:${version}`, () => repositories.join.getStatus(user.id));

  if (!status) {
    return loading ? <LoadingTiles count={1} /> : <PageHead title={`Welcome, ${user.name}`} sub="This login is not a member of any society yet." />;
  }
  const { request, joining, head } = status;
  const declined = request.status === 'DECLINED';

  return (
    <>
      <PageHead title={`Welcome, ${request.name}`} sub={`You asked to join ${joining}.`} />
      <section className="g-card g-blur" aria-label="Your request to join">
        <div className="g-cardhead flex-wrap">
          <span className="g-lbl">Your request to join · {request.phone}</span>
          {declined ? (
            <Pill tone="bad" icon={<X aria-hidden />}>Not approved</Pill>
          ) : (
            <Pill tone="warn" icon={<Clock aria-hidden />}>Waiting for approval</Pill>
          )}
        </div>
        {declined ? (
          <>
            <p className="g-sub">
              {status.decidedBy ? `${status.decidedBy}, for ${joining},` : `${joining}`} did not admit you
              {request.reason ? `: ${request.reason}` : '.'}
            </p>
            <Link to="/join" className="g-btn sm mt-3 self-start">
              <UserPlus aria-hidden /> Ask again
            </Link>
          </>
        ) : (
          <>
            <ol className="g-joinsteps" aria-label="Where it stands">
              <li className="done">
                <i aria-hidden>
                  <Check />
                </i>
                <div>
                  <b>You asked to join</b>
                  <span>{formatDate(request.requestedOn)}</span>
                </div>
              </li>
              <li className="now" aria-current="step">
                <i aria-hidden>2</i>
                <div>
                  <b>{head.replace(/^the /, 'The ')} checks who you are and approves</b>
                  <span>Next</span>
                </div>
              </li>
              <li>
                <i aria-hidden>3</i>
                <div>
                  <b>You get your membership number and can apply for a loan</b>
                </div>
              </li>
            </ol>
            <p className="g-sub mt-4">
              {head.replace(/^the /, 'The ')} may call you on {request.phone}. You can apply for a loan once you are a member.
            </p>
          </>
        )}
      </section>
    </>
  );
}
