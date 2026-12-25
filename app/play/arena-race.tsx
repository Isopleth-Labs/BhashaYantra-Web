'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createArenaQaClient } from '../../experiences/workstation/src/data/supabase/arena-qa-client';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';
import type { TypingLanguage } from './typing-engine';
import { observeRaceClock, readRaceClock, type RaceClockSample } from './race-clock';
import { compileRaceText, correctRacePrefix, raceGraphemesAt } from './race-text';
import styles from './arena.module.css';
import outcomeStyles from './arena-outcomes.module.css';

type Player = {
  seat: number; you: boolean; ready: boolean; sequence: number; progress: number;
  position: number | null; left: boolean; finishedAt: string | null;
};
type Room = {
  id: string; revision: number; state: 'waiting' | 'ready' | 'countdown' | 'running' | 'finished' | 'cancelled' | 'expired';
  serverNow: string; startsAt: string | null; deadline: string | null; maxPlayers: number; owner: boolean;
  invitation: string | null; mode: 'friend' | 'duel' | 'quick';
  passage: { id: string; language: TypingLanguage; version: number; hash: string; text: string | null; length: number };
  challenge: { protocol: number; script: string; mode: string; language: string; passageHash: string;
    scorePolicy: string; inputPolicy: string; difficulty: string; normalization: string; durationSeconds: number; ranked: boolean };
  challengeHash: string;
  players: Player[];
};
const roomStorageKey = 'bhashayantra:arena:qa-room:v1';
const client = () => createArenaQaClient(import.meta.env.VITE_ARENA_QA_ORIGIN, import.meta.env.VITE_ARENA_QA_PUBLISHABLE_KEY);
const admissionRetryMs = 4000;
type Client = NonNullable<ReturnType<typeof client>>;
type RaceIntent = 'create' | 'join';
type RaceProps = { initialIntent?: RaceIntent; onPersonalGhost?: () => void };

const raceModes = [
  { id: 'quick', title: 'Quick Race', action: 'Find match', description: 'Match one player in the same language.' },
  { id: 'duel', title: 'Duel', action: 'Create duel', description: 'Invite one player for a head-to-head race.' },
  { id: 'friend', title: 'Private Room', action: 'Create friend room', description: 'Share a code with up to three friends.' },
] as const;

const invitationFormat = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function clockLabel(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

function playerLabel(player: Player) {
  return player.you ? 'You' : 'Player ' + player.seat;
}

function remember(room: string | null) {
  try {
    if (room) sessionStorage.setItem(roomStorageKey, room);
    else sessionStorage.removeItem(roomStorageKey);
  } catch { /* An unavailable browser store only affects reload recovery. */ }
}

function publicError(code: string | undefined) {
  if (code === 'PT429') return 'Too many updates or all race slots are in use. Wait a moment.';
  if (code === '42501') return 'This room is unavailable for your account.';
  if (code === 'PT412') return 'The race rules have changed. Reopen the room to continue.';
  if (code === 'PT409') return 'The race state changed. Check the current room.';
  return 'The race service could not complete that request.';
}

export default function ArenaRace({ initialIntent, onPersonalGhost }: RaceProps) {
  const [api, setApi] = useState<Client | null | undefined>(undefined);
  useEffect(() => {
    let open = true;
    let instance: Client | null = null;
    queueMicrotask(() => {
      if (!open) return;
      instance = client();
      setApi(instance);
    });
    return () => { open = false; void instance?.auth.stopAutoRefresh(); };
  }, []);
  if (!api) return <div className={outcomeStyles.race}>
    <p className={styles.muted}>{api === undefined ? 'Connecting to the race service…' : 'The isolated Arena QA backend is unavailable.'}</p>
    {onPersonalGhost && <button className={styles.secondary} onClick={onPersonalGhost}>Race your ghost</button>}
  </div>;
  return <RaceService api={api} initialIntent={initialIntent} onPersonalGhost={onPersonalGhost} />;
}

function RaceService({ api, initialIntent, onPersonalGhost }: { api: Client } & RaceProps) {
  const [signedIn, setSignedIn] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const latest = useRef<Room | null>(null);
  const expectedRoom = useRef<string | null>(null);
  const refreshPending = useRef(false);
  const pendingRevision = useRef<{ roomId: string; revision: number } | null>(null);
  const [clock, setClock] = useState(0);
  const offset = useRef(0);
  const clockSamples = useRef<readonly RaceClockSample[]>([]);
  const [liveRoom, setLiveRoom] = useState<string | null>(null);
  const networkAvailable = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [admissionCoolingDown, setAdmissionCoolingDown] = useState(false);
  const [language, setLanguage] = useState<TypingLanguage>('english');
  const [invitation, setInvitation] = useState('');
  const [response, setResponse] = useState('');
  const [localPrefix, setLocalPrefix] = useState(0);
  const pendingProgress = useRef(0);
  const sent = useRef(-1);
  const sending = useRef(false);
  const composing = useRef(false);
  const finishKey = useRef<string | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const joinField = useRef<HTMLInputElement>(null);
  const invitationField = useRef<HTMLInputElement>(null);
  const raceEditor = useRef<HTMLTextAreaElement>(null);
  const joinHint = useId();
  const lastIntent = useRef<RaceIntent | undefined>(undefined);
  const passageId = useId();

  useEffect(() => {
    if (!admissionCoolingDown) return;
    const timeout = window.setTimeout(() => setAdmissionCoolingDown(false), admissionRetryMs);
    return () => window.clearTimeout(timeout);
  }, [admissionCoolingDown]);

  useEffect(() => {
    if (!signedIn || room || !initialIntent || lastIntent.current === initialIntent) return;
    lastIntent.current = initialIntent;
    (initialIntent === 'create' ? createButton.current : joinField.current)?.focus();
  }, [initialIntent, room, signedIn]);

  const apply = useCallback((next: Room, started: number, received = readRaceClock()) => {
    if (next.id !== expectedRoom.current || (latest.current && latest.current.id === next.id &&
      (next.revision < latest.current.revision || (next.revision === latest.current.revision && next.serverNow < latest.current.serverNow)))) return;
    const isNewRoom = latest.current?.id !== next.id;
    const sample = observeRaceClock(isNewRoom ? [] : clockSamples.current, started, received, Date.parse(next.serverNow));
    clockSamples.current = sample.samples;
    if (sample.preferred) offset.current = sample.preferred.offset;
    const clockEstimate = received + offset.current;
    setClock(previous => isNewRoom ? clockEstimate : Math.max(previous, clockEstimate));
    latest.current = next;
    setRoom(next);
  }, []);

  const refresh = useCallback(async (roomId: string, revision?: number) => {
    if (expectedRoom.current !== roomId || !navigator.onLine) return;
    if (revision !== undefined && latest.current?.id === roomId && latest.current.revision >= revision) return;
    if (refreshPending.current) {
      if (revision !== undefined && (pendingRevision.current?.roomId !== roomId || pendingRevision.current.revision < revision)) {
        pendingRevision.current = { roomId, revision };
      }
      return;
    }
    refreshPending.current = true;
    let requestRoom = roomId;
    try {
      for (;;) {
        const started = readRaceClock();
        const result = await api.rpc('arena_room', { p_room: requestRoom });
        if (result.data) apply(result.data as Room, started);
        if (result.error?.code === '42501' && expectedRoom.current === requestRoom) {
          expectedRoom.current = null;
          remember(null);
          latest.current = null;
          setRoom(null);
          setNotice(publicError(result.error.code));
        }
        const followup = pendingRevision.current;
        pendingRevision.current = null;
        if (!followup || followup.roomId !== expectedRoom.current || !navigator.onLine
          || (latest.current?.id === followup.roomId && latest.current.revision >= followup.revision)) break;
        requestRoom = followup.roomId;
      }
    } finally { refreshPending.current = false; }
  }, [api, apply]);

  useEffect(() => {
    let mounted = true;
    async function restore() {
      const { data } = await api.auth.getUser();
      if (!mounted) return;
      setSignedIn(!!data.user);
      if (!data.user) return;
      try {
        const prior = sessionStorage.getItem(roomStorageKey);
        if (prior && invitationFormat.test(prior)) { expectedRoom.current = prior; void refresh(prior); }
      } catch { /* Resume is optional. */ }
    }
    void restore();
    const { data: { subscription } } = api.auth.onAuthStateChange((event:AuthChangeEvent, session:Session|null) => {
      if (event === 'SIGNED_OUT') {
        setSignedIn(false);
        expectedRoom.current = null;
        latest.current = null;
        remember(null);
        setRoom(null);
      } else if (session) setSignedIn(true);
    });
    return () => { mounted = false; subscription.unsubscribe(); };
  }, [api, refresh]);

  const roomId = room?.id;
  useEffect(() => {
    if (!roomId) return;
    let current = true;
    const channel = api.channel('arena:' + roomId, { config: { private: true } })
      .on('broadcast', { event: 'change' }, message => {
        const revision: unknown = message.payload?.revision;
        if (typeof revision === 'number' && Number.isSafeInteger(revision)) void refresh(roomId, revision);
      })
      .subscribe(status => {
        if (!current) return;
        setLiveRoom(status === 'SUBSCRIBED' ? roomId : null);
        if (status === 'SUBSCRIBED') void refresh(roomId);
      });
    const wentOnline = () => { void refresh(roomId); };
    window.addEventListener('online', wentOnline);
    const poll = setInterval(() => { void refresh(roomId); }, 4500);
    const time = setInterval(() => {
      const value = latest.current;
      if (value?.state !== 'countdown' && value?.state !== 'running') return;
      const now = readRaceClock() + offset.current;
      setClock(previous => Math.max(previous, now));
      if ((value?.state === 'countdown' && value.startsAt && now >= Date.parse(value.startsAt))
        || (value?.state === 'running' && value.deadline && now >= Date.parse(value.deadline))) void refresh(roomId);
    }, 250);
    return () => {
      current = false;
      clearInterval(poll);
      clearInterval(time);
      window.removeEventListener('online', wentOnline);
      void api.removeChannel(channel);
    };
  }, [api, roomId, refresh]);

  useEffect(() => {
    if (!roomId) return;
    const throttle = setInterval(async () => {
      if (!navigator.onLine) return;
      const value = latest.current;
      const player = value?.players.find(candidate => candidate.you);
      if (value?.state !== 'running' || !player || player.position || sending.current || sent.current === pendingProgress.current) return;
      const started = readRaceClock();
      const prefix = pendingProgress.current;
      sending.current = true;
      try {
        const result = await api.rpc('arena_progress', { p_room: roomId, p_sequence: player.sequence + 1, p_prefix: prefix });
        if (result.data && expectedRoom.current === roomId) {
          sent.current = prefix;
          apply(result.data as Room, started);
        } else if (result.error?.code === 'PT409') void refresh(roomId);
      } finally { sending.current = false; }
    }, 850);
    return () => clearInterval(throttle);
  }, [api, roomId, apply, refresh]);

  async function action(name: string, args: Record<string, unknown>, entering = false) {
    if (busy || (entering && (admissionCoolingDown || !networkAvailable))) return;
    setBusy(true);
    setNotice('');
    const started = readRaceClock();
    try {
      const result = await api.rpc(name, args);
      if (result.error) {
        if (entering && result.error.code === 'PT429') {
          setAdmissionCoolingDown(true);
          setNotice('Race admission is busy. Solo practice is available while you wait.');
        } else {
          setNotice(publicError(result.error.code));
        }
        if (roomId) void refresh(roomId);
        return;
      }
      if (result.data.left) {
        expectedRoom.current = null;
        latest.current = null;
        remember(null);
        setRoom(null);
        setLiveRoom(null);
        return;
      }
      if (entering) {
        const next = result.data as Room;
        expectedRoom.current = next.id;
        remember(next.id);
        setResponse('');
        setLocalPrefix(0);
        pendingProgress.current = 0;
        sent.current = -1;
        finishKey.current = null;
      }
      apply(result.data as Room, started);
    } finally { setBusy(false); }
  }

  const raceText = room?.passage.text ?? '';
  const compiled = useMemo(() => compileRaceText(raceText), [raceText]);
  const canType = room?.state === 'running' && !room.players.some(player => player.you && player.position);

  useEffect(() => {
    if (!canType || !window.matchMedia('(pointer: fine)').matches) return;
    const focus = document.activeElement;
    if (focus === document.body || focus === raceEditor.current?.closest('dialog')) {
      raceEditor.current?.focus({ preventScroll: true });
    }
  }, [canType]);

  if (!signedIn) return <form className={styles.passageForm} onSubmit={async event => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const input = new FormData(event.currentTarget);
    try {
      const { data, error } = await api.auth.signInWithPassword({
        email: String(input.get('email')), password: String(input.get('password')),
      });
      if (error || !data.session) setNotice('The isolated QA account could not sign in.');
      else { setNotice(''); setSignedIn(true); }
    } finally { setBusy(false); }
  }}>
    <p className={styles.muted}>Use an authorized account from the isolated QA stack.</p>
    <label>QA email <input name="email" type="email" autoComplete="username" required /></label>
    <label>QA password <input name="password" type="password" autoComplete="current-password" required /></label>
    <div className={outcomeStyles.actions}>
      <button className={styles.primary} disabled={busy}>Sign in to QA</button>
      {onPersonalGhost && <button type="button" className={styles.secondary} onClick={onPersonalGhost}>Race your ghost</button>}
    </div>
    {notice && <p role="status">{notice}</p>}
  </form>;

  const admissionDisabled = busy || admissionCoolingDown || !networkAvailable;
  if (!room) return <div className={outcomeStyles.race} data-arena-view="multiplayer">
    <p className={styles.muted}>Live rooms use isolated QA accounts. All races are unranked.</p>
    {!networkAvailable && <p role="status" className={styles.muted}>Live rooms are offline. Solo practice is available.</p>}
    <label className={outcomeStyles.raceLanguage}>Race language <select aria-label="Race language" value={language}
      onChange={event => setLanguage(event.currentTarget.value as TypingLanguage)}>
      <option value="english">English</option><option value="hindi">Hindi</option>
    </select></label>
    <ul className={outcomeStyles.raceModes} aria-label="Multiplayer modes">
      {raceModes.map(mode => <li key={mode.id}>
        <div><h3>{mode.title}</h3><p>{mode.description}</p></div>
        <button ref={mode.id === 'friend' ? createButton : undefined}
          className={mode.id === 'quick' ? styles.primary : styles.secondary} disabled={admissionDisabled}
          onClick={() => void action('arena_enter', { p_mode: mode.id, p_language: language }, true)}>{mode.action}</button>
      </li>)}
      <li>
        <div><h3>Personal Ghost</h3><p>{onPersonalGhost ? 'Replay the pace of your last eligible Words test.' : 'Complete a clean Words test to record a ghost on this browser.'}</p></div>
        {onPersonalGhost && <button className={styles.secondary} onClick={onPersonalGhost}>Race your ghost</button>}
      </li>
    </ul>
    <form className={outcomeStyles.invitation} onSubmit={event => {
      event.preventDefault();
      const code = invitation.trim();
      if (!invitationFormat.test(code)) {
        setNotice('Enter the invitation code copied from the host’s room.');
        joinField.current?.focus();
        return;
      }
      void action('arena_enter', { p_mode: 'join', p_language: language, p_invitation: code }, true);
    }}>
      <label>Invitation code <input ref={joinField} value={invitation} onChange={event => setInvitation(event.currentTarget.value)}
        aria-describedby={joinHint} autoCapitalize="none" spellCheck={false} autoComplete="off" required maxLength={96} /></label>
      <button className={styles.secondary} disabled={admissionDisabled}>Join room</button>
      <small id={joinHint}>Use the host’s code to join a Duel or Private Room.</small>
    </form>
    {notice && <p className={outcomeStyles.raceNotice} role="status">{notice}</p>}
  </div>;

  const me = room.players.find(player => player.you);
  const waiting = room.state === 'waiting' || room.state === 'ready';
  const running = room.state === 'running';
  const terminal = room.state === 'finished' || room.state === 'expired' || room.state === 'cancelled';
  const deadline = room.deadline ? Date.parse(room.deadline) : null;
  const live = networkAvailable && liveRoom === room.id;
  const connectionLabel = !networkAvailable ? 'Offline' : live ? 'Live' : 'Reconnecting';
  const remaining = deadline === null ? null : Math.max(0, Math.ceil((deadline - clock) / 1000));
  const countdown = room.startsAt ? Math.max(0, Math.ceil((Date.parse(room.startsAt) - clock) / 1000)) : 0;
  const phaseLabel = terminal
    ? room.state === 'finished' ? 'Race finished' : 'Race ' + room.state
    : room.state === 'countdown' ? 'Starts in ' + countdown + 's'
      : room.state === 'ready' ? 'Everyone is ready.'
        : waiting && room.mode === 'quick' && room.players.length < room.maxPlayers ? 'Waiting for another player.'
          : waiting ? 'Waiting for players to get ready.' : null;
  const agreed = (room.challenge?.protocol === 1 || room.challenge?.protocol === 2)
    && room.challenge.scorePolicy === 'exact-server-receipt-v1'
    && room.challenge.inputPolicy === 'native-committed-text' && room.challenge.normalization === 'NFC'
    && !room.challenge.ranked && room.challenge.mode === room.mode
    && room.challenge.language === room.passage.language && room.challenge.passageHash === room.passage.hash;
  const elapsed = room.startsAt ? Math.max(0, (clock - Date.parse(room.startsAt)) / 1000) : 0;
  const isCorrect = !!raceText && response.normalize('NFC') === compiled.normalized;
  const finishReady = !!me && me.sequence >= 2 && me.progress >= Math.floor(room.passage.length / 2)
    && elapsed >= Math.max(2, room.passage.length / 45);
  function updateResponse(value: string) {
    pendingProgress.current = correctRacePrefix(compiled, value);
    setLocalPrefix(pendingProgress.current);
    setResponse(value);
  }

  return <section className={outcomeStyles.race} aria-label="Live race" data-arena-view="multiplayer">
    <header className={outcomeStyles.raceHeader}>
      <div><h3>{room.mode === 'duel' ? 'Duel' : room.mode === 'quick' ? 'Quick Race' : 'Private Room'}</h3>
        <p className={outcomeStyles.raceMeta}>
          <span>{room.passage.language === 'hindi' ? 'Hindi' : 'English'}</span><span aria-hidden="true">·</span>
          <span>{room.players.filter(player => !player.left).length} / {room.maxPlayers}</span><span aria-hidden="true">·</span>
          <span className={outcomeStyles.connection} data-live={live}>{connectionLabel}</span>
        </p>
      </div>
      {running && remaining !== null && <p className={outcomeStyles.raceState} role="timer" aria-label="Time remaining">{clockLabel(remaining)}</p>}
      <button className={styles.secondary} disabled={busy} onClick={() => void action('arena_lobby', { p_room: room.id, p_action: 'leave' })}>Leave room</button>
    </header>
    {phaseLabel && <p className={room.state === 'countdown' ? outcomeStyles.countdown : outcomeStyles.raceState} role="status">{phaseLabel}</p>}
    {!networkAvailable && <p className={outcomeStyles.raceNotice} role="status">
      {running ? 'You can keep typing. Reconnect before submitting.' : 'Reconnect to continue in this room.'}
    </p>}
    {!agreed && <p className={outcomeStyles.raceNotice} role="status">Reopen the room with the current QA build to use its race rules.</p>}
    {running && raceText && <div className={outcomeStyles.raceEntry}>
      <p id={passageId} lang={room.passage.language === 'hindi' ? 'hi' : 'en'}>{raceText}</p>
      <label>Race input <textarea ref={raceEditor} value={response} readOnly={!!me?.position} maxLength={raceText.length + 40}
        aria-describedby={passageId} lang={room.passage.language === 'hindi' ? 'hi' : 'en'}
        spellCheck={false} autoCapitalize="none" autoCorrect="off" autoComplete="off"
        onPaste={event => event.preventDefault()} onDrop={event => event.preventDefault()}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={event => { composing.current = false; updateResponse(event.currentTarget.value); }}
        onChange={event => composing.current ? setResponse(event.currentTarget.value) : updateResponse(event.currentTarget.value)} /></label>
      {me?.position ? <p role="status" className={styles.muted}>Passage accepted. Waiting for the other players.</p>
        : <button className={styles.primary} disabled={busy || !networkAvailable || !agreed || !isCorrect || !finishReady} onClick={() => {
          finishKey.current ??= crypto.randomUUID();
          void action('arena_finish', { p_room: room.id, p_finish_key: finishKey.current, p_text: response, p_challenge_hash: room.challengeHash });
        }}>Finish race</button>}
      {networkAvailable && isCorrect && !finishReady && !me?.position && <p role="status" className={styles.muted}>
        Waiting for the race server to confirm your progress.
      </p>}
    </div>}
    {terminal ? <ol className={outcomeStyles.resultList} aria-label="Race results">
      {[...room.players].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.seat - b.seat).map(player =>
        <li key={player.seat}><strong>{playerLabel(player)}</strong>
          <span>{player.position ? 'Place ' + player.position : player.left ? 'Left' : 'Incomplete'}</span></li>
      )}
    </ol> : <ol className={outcomeStyles.lanes} aria-label="Player progress">
      {room.players.map(player => {
        const length = player.you && running && !player.position ? localPrefix : player.progress;
        const seconds = player.finishedAt && room.startsAt
          ? (Date.parse(player.finishedAt) - Date.parse(room.startsAt)) / 1000 : elapsed;
        const pace = running && seconds >= 1 && length > 0 ? Math.round(raceGraphemesAt(compiled, length) * 12 / seconds) : null;
        return <li key={player.seat} data-you={player.you}>
          <div className={outcomeStyles.laneLabel}><strong data-you={player.you}>{playerLabel(player)}</strong>
            <span>{player.position ? 'Finished' : player.left ? 'Left' : waiting || room.state === 'countdown'
              ? player.ready ? 'Ready' : 'Waiting' : Math.round(length / room.passage.length * 100) + '%'}
              {pace !== null && !player.left && !player.position ? ' · ' + pace + ' WPM' : ''}</span></div>
          <progress value={length} max={room.passage.length} aria-label={'Player ' + player.seat + ' progress'} />
        </li>;
      })}
    </ol>}
    {(room.state === 'finished' || room.state === 'expired') && room.startsAt &&
      <button className={styles.primary} disabled={admissionDisabled} onClick={() => void action('arena_rematch', { p_room: room.id }, true)}>Rematch</button>}
    {waiting && <div className={outcomeStyles.lobbyControls}>
      <button className={styles.secondary} disabled={busy || !agreed} onClick={() => void action('arena_lobby', {
        p_room: room.id, p_action: 'ready', p_ready: !me?.ready,
      })}>{me?.ready ? 'Not ready' : 'Ready'}</button>
      {room.owner && room.mode !== 'quick' && <button className={styles.primary} disabled={busy || !agreed || room.state !== 'ready'}
        onClick={() => void action('arena_lobby', { p_room: room.id, p_action: 'start' })}>Start race</button>}
    </div>}
    {agreed && room.invitation && waiting && <div className={outcomeStyles.invitation}>
      <label>Invitation code <input ref={invitationField} value={room.invitation} readOnly
        onFocus={event => event.currentTarget.select()} /></label>
      <button className={styles.secondary} onClick={async () => {
        if (!room.invitation) return;
        try {
          await navigator.clipboard.writeText(room.invitation);
          setNotice('Invitation code copied.');
        } catch {
          invitationField.current?.focus();
          invitationField.current?.select();
          setNotice('Invitation code selected. Copy it to share.');
        }
      }}>Copy code</button>
    </div>}
    {agreed && <details className={outcomeStyles.disclosure}>
      <summary>Race rules</summary>
      <p>{room.challenge.script} · Corpus v{room.passage.version} · {room.challenge.durationSeconds} seconds</p>
      <p>Everyone transcribes the same fixed passage with native keyboard or IME input. The server orders exact NFC completions by receipt time. Displayed pace counts five graphemes per word. Results are unranked.</p>
    </details>}
    {notice && <p className={outcomeStyles.raceNotice} role="status">{notice}</p>}
  </section>;
}
