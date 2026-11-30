import { ArrowLeft, Check, Landmark, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DocumentSlots } from '@/components/Documents';
import { LoadingTiles } from '@/components/LoadingTiles';
import { Field, Input } from '@/components/ui/form';
import { KYC_DOCUMENTS, type AttachedDocument } from '@/domain/types';
import { normalisePhone } from '@/lib/phone';
import { useQuery } from '@/lib/useQuery';
import { useAppStore, useRepositories } from '@/store/context';

/**
 * Asking to join, before any login: a name, a phone number, where, and
 * their documents (Aadhaar, PAN, ration card, bank passbook, income proof
 * and a photo), given once and kept
 * for every loan after. The
 * head of that society, or for the federation its apex officer, completes
 * the register and admits them. The person gets a login at once, to follow
 * their request; it becomes a member's login once they are admitted.
 */
export function JoinPage() {
  const repositories = useRepositories();
  const navigate = useNavigate();
  const switchUser = useAppStore((s) => s.switchUser);
  const version = useAppStore((s) => s.world.eventCount);
  const { data: choices } = useQuery(`join-choices:${version}`, () => repositories.join.getChoices());
  const [name, setName] = useState('');
  const [phoneText, setPhoneText] = useState('');
  const [picked, setPicked] = useState<string>();
  const [documents, setDocuments] = useState<AttachedDocument[]>([]);
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const societyId = picked ?? choices?.[0]?.societyId;
  const phone = normalisePhone(phoneText);
  const nameError = name.trim().length < 2 ? 'Enter your name.' : undefined;
  const phoneError = phone ? undefined : 'Enter your 10-digit mobile number.';
  const documentsMissing = KYC_DOCUMENTS.some((label) => !documents.some((d) => d.label === label));

  async function submit() {
    setTouched(true);
    if (nameError || phoneError || documentsMissing || !societyId) return;
    setPending(true);
    setError(undefined);
    const result = await repositories.join.request({ name, phone: phone!, societyId, documents });
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Logged in as themselves, to follow the request; after the switch has rendered, so the member's home is theirs.
    switchUser(result.userId);
    setTimeout(() => navigate('/me', { state: { joined: result.requestId } }), 0);
  }

  return (
    <div className="g-join">
      <Link to="/" className="g-btn sm ghost g-join-back">
        <ArrowLeft aria-hidden /> Back
      </Link>
      <section className="g-card g-blur" aria-label="Join form">
        <span className="g-join-icon" aria-hidden>
          <UserPlus />
        </span>
        <h1 className="g-join-title">Become a member</h1>
        <p className="g-sub">
          Give your name and mobile number, and attach your documents. You give these once: the society keeps them, and does not
          ask for them again when you apply for a loan.
        </p>
        {!choices ? (
          <LoadingTiles count={1} />
        ) : (
          <form
            className="mt-5 flex flex-col gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <Field label="Your name" error={touched ? nameError : undefined}>
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  autoComplete="name"
                  placeholder="Murugan Arumugam"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
            <Field label="Mobile number" error={touched ? phoneError : undefined} hint="Ten digits. The society calls you on it.">
              {({ id, describedBy, invalid }) => (
                <Input
                  id={id}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="98421 36570"
                  value={phoneText}
                  onChange={(e) => setPhoneText(e.target.value)}
                  aria-describedby={describedBy}
                  aria-invalid={invalid}
                />
              )}
            </Field>
            {choices.length > 1 ? (
              <div className="g-field">
                <span className="g-lbl" id="join-where">
                  Join
                </span>
                <div className="g-routes" role="radiogroup" aria-labelledby="join-where">
                  {choices.map((c) => (
                    <button
                      key={c.societyId}
                      type="button"
                      role="radio"
                      aria-checked={c.societyId === societyId}
                      className="g-route"
                      onClick={() => setPicked(c.societyId)}
                    >
                      {c.direct ? <Landmark aria-hidden /> : <Users aria-hidden />}
                      <b>{c.direct ? 'The federation' : c.name.replace(/ Credit Society$/, '')}</b>
                      <small>{c.direct ? `${c.name}. ${c.place}.` : `${c.name}, ${c.place}`}</small>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="g-field">
              <span className="g-lbl">Your documents</span>
              <DocumentSlots slots={KYC_DOCUMENTS} value={documents} onChange={setDocuments} invalid={touched && documentsMissing} />
              {touched && documentsMissing ? (
                <p role="alert" className="g-error m-0">
                  Attach all six documents.
                </p>
              ) : null}
            </div>
            {error ? (
              <p role="alert" className="g-error m-0">
                {error}
              </p>
            ) : null}
            <button type="submit" className="g-btn pri g-join-send" disabled={pending}>
              <Check aria-hidden /> {pending ? 'Sending…' : 'Ask to join'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
