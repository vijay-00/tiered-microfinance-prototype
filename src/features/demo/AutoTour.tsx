import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Pause, Play, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { noticesFor } from '@/domain/views';
import { cn } from '@/lib/cn';
import { useAppStoreApi } from '@/store/context';
import { copyFor } from '@/app/NoticePopup';
import { roleInfo } from '@/app/roles';
import type { WorldState } from '@/domain/world';
import type { Notice } from '@/domain/views';
import { useAppStore } from '@/store/context';
import { actAt, MESSAGE_UNTIL, SPEEDS, TOUR, type Rung, type SpeedId, type Spot, type TourIds, type TourScene } from './tourScript';

/**
 * Plays the automatic tour (tourScript.ts): opens each scene's screen, does the
 * person's part at a steady pace, and moves on. Big type and slow pacing, for
 * a room that wants time to read. The presenter can pause, go back, skip or
 * change the speed at any moment, with the buttons or the keyboard: Space to
 * pause, the arrow keys to move, Escape to stop.
 */

interface AutoTourState {
  readonly running: boolean;
  /** Where a stopped tour can pick up again, if it was stopped part-way. */
  readonly resumeAt: { readonly step: number; readonly total: number; readonly title: string } | undefined;
  /** From the beginning, on a fresh demo. */
  start(): void;
  /** From the step it was stopped at, with everything done so far kept. */
  resume(): void;
  stop(): void;
}

const AutoTourContext = createContext<AutoTourState>({ running: false, resumeAt: undefined, start: () => {}, resume: () => {}, stop: () => {} });

/** Where the presenter stopped, kept across a reload like the demo itself. */
interface ResumePoint {
  readonly index: number;
  readonly acted: readonly number[];
  readonly ids: TourIds;
  /** The demo's event count at the stop: fewer later means the demo was reset. */
  readonly eventCount: number;
}
const RESUME_KEY = 'tmp.tour.resume';

function readResume(): ResumePoint | undefined {
  try {
    const text = window.localStorage.getItem(RESUME_KEY);
    const point = text ? (JSON.parse(text) as ResumePoint) : undefined;
    return point && Number.isInteger(point.index) && point.index > 0 && point.index < TOUR.length ? point : undefined;
  } catch {
    return undefined;
  }
}

function writeResume(point: ResumePoint | undefined) {
  try {
    if (point) window.localStorage.setItem(RESUME_KEY, JSON.stringify(point));
    else window.localStorage.removeItem(RESUME_KEY);
  } catch {
    // Private mode: the tour simply starts fresh next time.
  }
}

export function useAutoTour(): AutoTourState {
  return useContext(AutoTourContext);
}

const TICK_MS = 200;

export function AutoTourProvider({ children }: { children: ReactNode }) {
  const store = useAppStoreApi();
  const navigate = useNavigate();
  const [running, setRunning] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<SpeedId>('normal');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string>();
  const [acted, setActed] = useState<ReadonlySet<number>>(new Set());
  const [saved, setSaved] = useState<ResumePoint | undefined>(readResume);
  const eventCount = useAppStore((s) => s.world.eventCount);
  const keep = useCallback((point: ResumePoint | undefined) => {
    writeResume(point);
    setSaved(point);
  }, []);
  // Reset the demo, or picked another scenario, and the stopped tour has nothing to continue.
  useEffect(() => {
    if (saved && !running && eventCount < saved.eventCount) keep(undefined);
  }, [saved, running, eventCount, keep]);
  const ids = useRef<TourIds>({});
  const live = useRef({ index, acted, elapsed });
  live.current = { index, acted, elapsed };

  const durationOf = useCallback(
    (scene: TourScene) => SPEEDS.find((s) => s.id === speed)!.seconds * 1000 * (scene.long ? 1.5 : 1),
    [speed],
  );

  /** Marks a person's messages as shown, so the tour shows each only once. */
  const markShown = useCallback(
    (userId: string) => {
      const state = store.getState();
      state.markSeen(noticesFor(state.world, userId).map((n) => n.key));
    },
    [store],
  );

  /** Opens a scene's screen as its person: after the action if it has been done. */
  const show = useCallback(
    (i: number, done: ReadonlySet<number>) => {
      const scene = TOUR[i]!;
      const userId = done.has(i) ? (scene.userAfter?.(ids.current) ?? scene.userId) : scene.userId;
      if (userId) store.getState().switchUser(userId);
      const path = done.has(i) && scene.after ? scene.after(ids.current) : scene.path(ids.current);
      // After the switch of person has rendered, so the tier guard's redirect does not win.
      setTimeout(() => navigate(path), 0);
    },
    [navigate, store],
  );

  /** Does the scene's person's part, once. */
  const perform = useCallback(
    (i: number): ReadonlySet<number> | undefined => {
      const scene = TOUR[i]!;
      if (!scene.act || live.current.acted.has(i)) return live.current.acted;
      try {
        const found = scene.act(store, ids.current);
        if (found) ids.current = { ...ids.current, ...found };
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setPlaying(false);
        return undefined;
      }
      const done = new Set(live.current.acted).add(i);
      setActed(done);
      live.current.acted = done;
      if (scene.after) {
        const path = scene.after(ids.current);
        setTimeout(() => navigate(path), 0);
      }
      return done;
    },
    [navigate, store],
  );

  const goTo = useCallback(
    (i: number) => {
      if (i < 0 || i >= TOUR.length) return;
      // Moving on finishes this scene's part first, so later scenes find what they need.
      let done: ReadonlySet<number> | undefined = live.current.acted;
      if (i > live.current.index) {
        for (let k = live.current.index; k < i; k += 1) {
          done = perform(k);
          if (!done) return;
        }
      }
      const leaving = TOUR[live.current.index]?.userId;
      if (leaving) markShown(leaving);
      setError(undefined);
      setIndex(i);
      setElapsed(0);
      show(i, done ?? live.current.acted);
    },
    [perform, show, markShown],
  );

  const stop = useCallback(() => {
    // Whatever the tour did, nobody needs telling about it afterwards.
    const state = store.getState();
    state.markSeen(state.world.users.flatMap((u) => noticesFor(state.world, u.id).map((n) => n.key)));
    // Stopped part-way, say to show the audience a screen: remember where, to continue later.
    const { index: at, acted: done } = live.current;
    keep(at > 0 && at < TOUR.length - 1 ? { index: at, acted: [...done], ids: ids.current, eventCount: store.getState().world.eventCount } : undefined);
    setRunning(false);
    setError(undefined);
  }, [store, keep]);

  const start = useCallback(() => {
    keep(undefined);
    store.getState().reset();
    ids.current = {};
    const none = new Set<number>();
    setActed(none);
    live.current = { index: 0, acted: none, elapsed: 0 };
    setIndex(0);
    setElapsed(0);
    setError(undefined);
    setPlaying(true);
    setRunning(true);
    show(0, none);
  }, [show, store, keep]);

  const resume = useCallback(() => {
    if (!saved) return;
    ids.current = saved.ids;
    const done = new Set(saved.acted);
    setActed(done);
    live.current = { index: saved.index, acted: done, elapsed: 0 };
    setIndex(saved.index);
    setElapsed(0);
    setError(undefined);
    setPlaying(true);
    setRunning(true);
    keep(undefined);
    show(saved.index, done);
  }, [saved, show, keep]);

  // The clock of the tour: act part-way through a scene, move on at its end.
  useEffect(() => {
    if (!running || !playing || error) return;
    const timer = setInterval(() => {
      const { index: i, acted: done, elapsed: was } = live.current;
      const scene = TOUR[i]!;
      const total = durationOf(scene);
      const now = was + TICK_MS;
      if (scene.act && !done.has(i) && now >= total * actAt(scene)) perform(i);
      if (now >= total) {
        if (i < TOUR.length - 1) goTo(i + 1);
        else {
          setElapsed(total);
          setPlaying(false);
        }
        return;
      }
      setElapsed(now);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [running, playing, error, durationOf, perform, goTo]);

  // The presenter's keys.
  useEffect(() => {
    if (!running) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      if (event.key === ' ') {
        event.preventDefault();
        setPlaying((p) => !p);
      } else if (event.key === 'ArrowRight') goTo(live.current.index + 1);
      else if (event.key === 'ArrowLeft') goTo(live.current.index - 1);
      else if (event.key === 'Escape') stop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [running, goTo, stop]);

  // Room under the caption bar: enough that the spotlight can bring any part
  // of a page up into the clear space above it. On the main area, which is
  // what makes the page tall; the body keeps the window's height.
  useEffect(() => {
    if (!running) return;
    const style = document.createElement('style');
    style.textContent = '#main { padding-bottom: 75vh !important; }';
    document.head.appendChild(style);
    return () => style.remove();
  }, [running]);

  const resumeAt = useMemo(() => (saved ? { step: saved.index + 1, total: TOUR.length, title: TOUR[saved.index]!.title } : undefined), [saved]);
  const value = useMemo<AutoTourState>(() => ({ running, resumeAt, start, resume, stop }), [running, resumeAt, start, resume, stop]);
  const scene = TOUR[index]!;
  const total = durationOf(scene);
  // First the message the person gets on logging in, if any; then, before they
  // act, what they will use; after, what it changed.
  // Someone who asked to join is on screen as themselves once they have.
  const onScreen = acted.has(index) ? (scene.userAfter?.(ids.current) ?? scene.userId) : scene.userId;
  const who = useAppStore((s) => whoIs(s.world, onScreen));
  const messageNow = !!scene.message && !acted.has(index) && elapsed < total * MESSAGE_UNTIL;
  const spotNow = messageNow ? undefined : acted.has(index) ? (scene.spotAfter ?? undefined) : scene.spot;

  return (
    <AutoTourContext.Provider value={value}>
      {children}
      {running ? (
        <>
          {scene.chapter === 'map' || scene.chapter === 'end' ? <MapOverlay scene={scene} index={index} /> : null}
          {messageNow ? <MessageShown say={scene.message!} kinds={scene.messageKinds} who={who} /> : null}
          {spotNow ? <Spotlight key={`${index}:${acted.has(index) ? 'after' : 'before'}`} spot={spotNow} /> : null}
          <CaptionBar
            who={who}
            scene={scene}
            index={index}
            progress={Math.min(1, elapsed / total)}
            secondsLeft={Math.max(0, Math.ceil((total - elapsed) / 1000))}
            playing={playing}
            doing={scene.act ? (acted.has(index) ? 'done' : elapsed >= total * actAt(scene) - 2500 ? 'soon' : 'waiting') : undefined}
            error={error}
            speed={speed}
            onSpeed={setSpeed}
            onToggle={() => setPlaying((p) => !p)}
            onBack={() => goTo(index - 1)}
            onNext={() => goTo(index + 1)}
            onStop={stop}
          />
        </>
      ) : null}
    </AutoTourContext.Provider>
  );
}

const CHAPTER_LABEL: Record<TourScene['chapter'], string> = {
  map: 'Tour map',
  society: 'A society member’s loan',
  federation: 'A federation member’s loan',
  end: 'The end of the tour',
};

function CaptionBar(props: {
  who: string | undefined;
  scene: TourScene;
  index: number;
  progress: number;
  secondsLeft: number;
  playing: boolean;
  doing: 'waiting' | 'soon' | 'done' | undefined;
  error: string | undefined;
  speed: SpeedId;
  onSpeed: (s: SpeedId) => void;
  onToggle: () => void;
  onBack: () => void;
  onNext: () => void;
  onStop: () => void;
}) {
  const { scene, index } = props;
  const last = index === TOUR.length - 1;
  return (
    <aside
      role="region"
      aria-label="Automatic tour"
      className="fixed inset-x-0 bottom-0 z-50 border-t-4 border-primary bg-card/95 shadow-[0_-8px_30px_rgba(0,0,0,0.18)] backdrop-blur"
    >
      <div className="h-2 bg-muted" aria-hidden>
        <div className="h-full bg-primary transition-[width] duration-200 ease-linear" style={{ width: `${props.progress * 100}%` }} />
      </div>
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-stretch gap-5 px-5 py-4 lg:flex-nowrap">
        <MiniLadder scene={scene} />
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold text-primary">
            <span>
              {CHAPTER_LABEL[scene.chapter]} · step {index + 1} of {TOUR.length}
            </span>
            {props.who ? (
              <span className="rounded-full bg-primary px-3 py-0.5 text-base font-bold text-primary-foreground">On screen: {props.who}</span>
            ) : null}
          </p>
          <h2 className="mt-1 text-2xl leading-tight font-bold text-foreground sm:text-3xl">{scene.title}</h2>
          <p className="mt-2 max-w-4xl text-lg leading-relaxed text-foreground sm:text-xl">{scene.caption}</p>
          {props.error ? (
            <p role="alert" className="mt-2 text-lg font-semibold text-bad">
              The tour stopped: {props.error}
            </p>
          ) : scene.doing && props.doing ? (
            <p className={cn('mt-2 flex items-center gap-2 text-lg font-semibold', props.doing === 'done' ? 'text-good' : 'text-primary')}>
              {props.doing === 'done' ? (
                <Check className="size-6" aria-hidden />
              ) : (
                <span className={cn('inline-block size-3 rounded-full bg-primary', props.doing === 'soon' && 'animate-ping')} aria-hidden />
              )}
              {props.doing === 'done' ? `Done — ${scene.doing}` : `Next: ${scene.doing}`}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-stretch justify-center gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={props.onBack}
              disabled={index === 0}
              className="flex h-14 items-center gap-1 rounded-xl border-2 px-4 text-lg font-semibold hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="size-6" aria-hidden /> Back
            </button>
            <button
              type="button"
              onClick={props.onToggle}
              aria-label={props.playing ? 'Pause the tour' : 'Play the tour'}
              className="flex h-14 min-w-[9rem] items-center justify-center gap-2 rounded-xl bg-primary px-5 text-lg font-bold text-primary-foreground hover:opacity-90"
            >
              {props.playing ? <Pause className="size-6" aria-hidden /> : <Play className="size-6" aria-hidden />}
              {props.playing ? `Pause · ${props.secondsLeft}s` : 'Play'}
            </button>
            {last ? (
              <button
                type="button"
                onClick={props.onStop}
                className="flex h-14 items-center gap-1 rounded-xl border-2 border-primary px-4 text-lg font-semibold text-primary hover:bg-muted"
              >
                Finish
              </button>
            ) : (
              <button
                type="button"
                onClick={props.onNext}
                className="flex h-14 items-center gap-1 rounded-xl border-2 px-4 text-lg font-semibold hover:bg-muted"
              >
                Next <ChevronRight className="size-6" aria-hidden />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2">
            <div role="radiogroup" aria-label="Speed" className="flex rounded-xl border-2 p-0.5">
              {SPEEDS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={props.speed === s.id}
                  onClick={() => props.onSpeed(s.id)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-base font-semibold',
                    props.speed === s.id ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={props.onStop}
              aria-label="Stop the tour"
              className="flex h-10 items-center gap-1 rounded-lg px-3 text-base font-semibold text-muted-foreground hover:bg-muted"
            >
              <X className="size-5" aria-hidden /> Stop
            </button>
          </div>
          <p className="text-center text-sm text-muted-foreground">Space: pause · ← →: back and next · Esc: stop</p>
        </div>
      </div>
    </aside>
  );
}

const RUNGS: ReadonlyArray<{ rung: Rung; label: string }> = [
  { rung: 'FEDERATION', label: 'Federation' },
  { rung: 'SOCIETY', label: 'Society' },
  { rung: 'FIELD', label: 'Field officer' },
  { rung: 'MEMBER', label: 'Member' },
];

/** Where the story is on the ladder, beside the caption. */
function MiniLadder({ scene }: { scene: TourScene }) {
  const federation = scene.chapter === 'federation';
  return (
    <ol aria-label="Where on the ladder" className="hidden w-44 shrink-0 flex-col justify-center gap-1.5 md:flex">
      {RUNGS.map(({ rung, label }) => {
        const here = scene.rung === rung;
        const skipped = federation && rung === 'SOCIETY';
        return (
          <li
            key={rung}
            aria-current={here ? 'step' : undefined}
            className={cn(
              'flex items-center justify-between rounded-lg border-2 px-3 py-1.5 text-base font-semibold',
              here ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground',
              skipped && 'border-dashed opacity-40',
            )}
          >
            {skipped ? <s>{label}</s> : label}
            {here && scene.direction === 'up' ? <ArrowUp className="size-5" aria-label="going up" /> : null}
            {here && scene.direction === 'down' ? <ArrowDown className="size-5" aria-label="coming down" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

/** The tour map: the ladder, with the way up and the way down, shown full size between stories. */
function MapOverlay({ scene, index }: { scene: TourScene; index: number }) {
  const federationNext = index > 0 && scene.chapter === 'map';
  const end = scene.chapter === 'end';
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-background/85 px-4 pt-24 pb-80 backdrop-blur-sm" aria-hidden>
      <div className="grid w-full max-w-5xl gap-6 md:grid-cols-2">
        <MapLadder
          title="A society member’s loan"
          who="Veerappan, Annapoorani society"
          lit={!federationNext || end}
          done={federationNext || end}
          rungs={[
            ['FEDERATION', 'Ponni Apex Federation', 'sanctions the funds, receives repayment'],
            ['SOCIETY', 'Annapoorani Society', 'approves, asks the federation, pays out, repays'],
            ['FIELD', 'Field officer', 'visits the member'],
            ['MEMBER', 'Member', 'applies, receives, repays by UPI'],
          ]}
        />
        <MapLadder
          title="A federation member’s loan"
          who="Rajeswari, a member of the federation"
          lit={federationNext || end}
          done={end}
          rungs={[
            ['FEDERATION', 'Ponni Apex Federation', 'approves, pays out from its own funds, collects'],
            ['SOCIETY', 'No society', 'the federation acts as her society'],
            ['FIELD', 'Field officer', 'the same officer visits'],
            ['MEMBER', 'Member', 'applies, receives, repays by UPI'],
          ]}
        />
      </div>
    </div>
  );
}

function MapLadder(props: { title: string; who: string; lit: boolean; done: boolean; rungs: ReadonlyArray<[Rung, string, string]> }) {
  return (
    <section className={cn('rounded-2xl border-2 bg-card p-6 shadow-xl transition-opacity', props.lit ? 'border-primary' : 'opacity-45')}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-2xl font-bold">{props.title}</h3>
        {props.done ? (
          <span className="flex items-center gap-1 rounded-full bg-good-soft px-3 py-1 text-base font-semibold text-good">
            <Check className="size-5" aria-hidden /> Shown
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-lg text-muted-foreground">{props.who}</p>
      <div className="mt-5 flex gap-4">
        <div className="flex flex-col items-center justify-between py-2 text-base font-semibold text-primary">
          <span className="flex flex-col items-center">
            <ArrowUp className="size-7" aria-hidden />
            request
          </span>
          <span className="flex flex-col items-center text-good">
            money
            <ArrowDown className="size-7" aria-hidden />
          </span>
        </div>
        <ol className="flex flex-1 flex-col gap-3">
          {props.rungs.map(([rung, name, role]) => (
            <li
              key={rung}
              className={cn(
                'rounded-xl border-2 px-4 py-3',
                name === 'No society' ? 'border-dashed opacity-50' : 'border-primary/40 bg-primary/5',
              )}
            >
              <p className="text-xl font-bold">{name}</p>
              <p className="text-base text-muted-foreground">{role}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/**
 * Lights up the part of the page the scene is about: the rest dims, a ring
 * pulses round it, and a large callout says what is happening there. It waits
 * for the page to load, brings the part into view above the caption bar, and
 * follows it if the page moves.
 */
function Spotlight({ spot }: { spot: Spot }) {
  const [rect, setRect] = useState<DOMRect>();
  const [limit, setLimit] = useState(() => window.innerHeight);
  const target = useRef<Element | null>(null);

  // Find it, trying again while the page loads.
  useEffect(() => {
    let tries = 0;
    target.current = null;
    setRect(undefined);
    const timer = setInterval(() => {
      tries += 1;
      const found = spot.find();
      if (found || tries > 40) clearInterval(timer);
      if (!found) return;
      target.current = found;
      const box = found.getBoundingClientRect();
      const bar = document.querySelector('[aria-label="Automatic tour"]')?.getBoundingClientRect().top ?? window.innerHeight;
      // Into view below the demo bar and above the caption bar.
      if (box.top < 110 || box.bottom > bar - 110) window.scrollBy({ top: box.top - 120, behavior: 'smooth' });
    }, 250);
    return () => clearInterval(timer);
  }, [spot]);

  // Follow it as the page scrolls or settles.
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      if (target.current?.isConnected) {
        const next = target.current.getBoundingClientRect();
        setRect((was) => (was && was.top === next.top && was.left === next.left && was.width === next.width && was.height === next.height ? was : next));
      }
      setLimit(document.querySelector('[aria-label="Automatic tour"]')?.getBoundingClientRect().top ?? window.innerHeight);
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, []);

  if (!rect || rect.width === 0) return null;
  const pad = 10;
  const top = Math.max(70, rect.top - pad);
  const bottom = Math.min(limit - 8, rect.bottom + pad);
  const left = Math.max(8, rect.left - pad);
  const width = Math.min(window.innerWidth - 16 - left, rect.width + pad * 2);
  const height = Math.max(24, bottom - top);
  // The callout below the part if there is room above the caption bar, else above it.
  const below = bottom + 110 < limit;
  const calloutTop = below ? bottom + 18 : Math.max(70, top - 92);
  const calloutLeft = Math.min(Math.max(12, left), window.innerWidth - 560);
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[45]">
      <div
        className="absolute rounded-2xl border-4 border-primary transition-all duration-300"
        style={{ top, left, width, height, boxShadow: '0 0 0 200vmax rgba(15, 23, 42, 0.42)' }}
      >
        <div className="absolute -inset-2 animate-pulse rounded-3xl border-4 border-primary/50" />
      </div>
      <div
        className="absolute max-w-[540px] rounded-2xl bg-primary px-6 py-4 text-xl leading-snug font-bold text-primary-foreground shadow-2xl transition-all duration-300 sm:text-2xl"
        style={{ top: calloutTop, left: calloutLeft }}
      >
        <span
          className="absolute size-5 rotate-45 bg-primary"
          style={below ? { top: -10, left: Math.min(48, Math.max(20, rect.left - calloutLeft + 20)) } : { bottom: -10, left: Math.min(48, Math.max(20, rect.left - calloutLeft + 20)) }}
        />
        <span className="relative">{spot.say}</span>
      </div>
    </div>
  );
}

/**
 * The message a person gets on logging in, as the app shows it, but without
 * the dialog: nothing to dismiss, and the presenter's controls stay live.
 */
function MessageShown({ say, kinds, who }: { say: string; kinds: ReadonlyArray<Notice['kind']> | undefined; who: string | undefined }) {
  const world = useAppStore((s) => s.world);
  const seedWorld = useAppStore((s) => s.seedWorld);
  const session = useAppStore((s) => s.session);
  const notices: Notice[] = useMemo(() => {
    const seen = new Set(session.seen ?? []);
    noticesFor(seedWorld, session.userId).forEach((n) => seen.add(n.key));
    const unseen = noticesFor(world, session.userId).filter((n) => !seen.has(n.key) && (!kinds || kinds.includes(n.kind)));
    // Two at most: the first and the latest, so the room sees where it started and where it stands.
    return unseen.length > 2 ? [unseen[0]!, unseen.at(-1)!] : unseen;
  }, [world, seedWorld, session, kinds]);
  if (notices.length === 0) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[45] flex flex-col items-center bg-slate-900/45 px-4 pt-[2vh]">
      <p className="mb-4 max-w-3xl rounded-2xl bg-primary px-6 py-4 text-center text-xl leading-snug font-bold text-primary-foreground shadow-2xl sm:text-2xl">
        {say}
      </p>
      <div className="flex flex-wrap items-start justify-center gap-4">
        {notices.map((n) => {
          const copy = copyFor(n);
          const Icon = copy.icon;
          return (
            <div key={n.key} className="glass g-notice w-[min(30rem,90vw)] rounded-3xl border-4 border-primary bg-white p-7 shadow-2xl">
              {who ? <p className="!mb-3 !text-base font-bold text-primary">Message for {who}</p> : null}
              <span className={`g-notice-icon ${copy.tone}`}>
                <Icon />
              </span>
              <h2 className="!mt-4 !text-2xl font-bold">{copy.title}</h2>
              <p className="!mt-2 !text-lg !leading-relaxed text-slate-700">{copy.body}</p>
              <div className="g-notice-actions">
                <span className="g-btn">{copy.later}</span>
                <span className="g-btn pri">{copy.action}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The person on screen, role first: "Field Officer · Karthik Rajan", "Federation member · Rajeswari Natarajan". */
function whoIs(world: WorldState, userId: string | undefined): string | undefined {
  const user = userId ? world.users.find((u) => u.id === userId) : undefined;
  if (!user) return undefined;
  const role =
    user.role === 'MEMBER'
      ? world.societies.find((s) => s.id === user.societyId)?.kind === 'FEDERATION'
        ? 'Federation member'
        : 'Society member'
      : roleInfo(user.role).label;
  return `${role} · ${user.name}`;
}
