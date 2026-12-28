import { createServer } from 'node:http';
import { getAuth } from 'firebase-admin/auth';
import { WebSocket, WebSocketServer } from 'ws';
import { isContentLanguage } from './content-language';
import { PanelDirector, type Job } from './panel-director';
import { panelMode, type PanelEvent, type State, type Setup } from './panel-model';
import { Allowance, PanelError, ROOM_SECONDS } from './panel-access';
import { panelAnswer, SpeechInput, streamSpeech } from './panel-provider';
import { transferText } from './talking-card-transfer-model';

const services = {
  async authorize(token: string, board: string) {
    const claims = await getAuth().verifyIdToken(token, true);
    if (claims.firebase.sign_in_provider === 'anonymous')
      throw new PanelError('Sign in to start a panel.');
    return new Allowance(
      { uid: claims.uid, claim: claims['voiceCreditsSuperAdmin'] === true },
      board,
    );
  },
  answer: panelAnswer,
  stream: streamSpeech,
  input: (epoch: number, lang: string, send: (event: PanelEvent) => void) =>
    new SpeechInput(epoch, lang, send),
};
export function serveRoom(ws: WebSocket, api = services) {
  let room: Allowance | undefined, quote: Awaited<ReturnType<Allowance['open']>> | undefined;
  let director: PanelDirector | undefined,
    input: SpeechInput | undefined,
    unwatch: (() => void) | undefined;
  let phase: 'auth' | 'opening' | 'ready' | 'starting' | 'running' | 'ended' = 'auth';
  let acknowledged = 0,
    revision = 0,
    frames = 0,
    micCount = 0,
    drained = 0,
    requests = 0,
    lastPong = Date.now(),
    started = 0;
  let timeout: ReturnType<typeof setTimeout>,
    checking = false;
  const send = (event: PanelEvent) => {
    if (ws.readyState !== WebSocket.OPEN || phase === 'ended') return;
    if (ws.bufferedAmount > 3000000) {
      ws.terminate();
      return;
    }
    ws.send(JSON.stringify(event));
  };
  function end(message = '', normal = false) {
    if (phase === 'ended') return;
    if (message) send({ type: 'fatal', message });
    phase = 'ended';
    clearTimeout(timeout);
    clearInterval(alive);
    clearInterval(limits);
    input?.close();
    director?.close();
    unwatch?.();
    void room?.close(!normal).catch(() => console.warn('panel settlement deferred'));
    if (ws.readyState === WebSocket.OPEN) ws.close(normal ? 1000 : 1008);
  }
  const fatal = (err: unknown) =>
    end(err instanceof PanelError ? err.message : 'Panel access expired. Reconnect to continue.');
  const alive = setInterval(() => {
    if (Date.now() - lastPong > 32000) return end();
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
      send({ type: 'alive' });
    }
    if (phase === 'running' && room && !checking) {
      checking = true;
      void room
        .heartbeat()
        .catch(fatal)
        .finally(() => (checking = false));
    }
  }, 10000);
  function off() {
    input?.close();
    input = undefined;
  }
  function textOnly() {
    off();
    director?.command({ action: 'text' });
    void room?.settle().catch(() => {});
  }
  const limits = setInterval(() => {
    frames = 0;
    if (phase !== 'running' || !director || !room) return;
    if (Date.now() - started >= ROOM_SECONDS * 1000)
      return end('This 20-minute panel has ended. Start a new one when ready.', true);
    if (director.s.voice) {
      const seconds = room.left();
      if (!seconds) textOnly();
      if (seconds % 10 === 0 || seconds < 20) send({ type: 'time', seconds });
    }
  }, 1000);
  timeout = setTimeout(() => end('Connection timed out. Please reconnect.'), 18000);
  async function auth(data: any) {
    if (data.type !== 'auth' || typeof data.token !== 'string' || data.token.length > 12000)
      return end('Sign in to open a panel.');
    phase = 'opening';
    const grant = await api.authorize(data.token, data.board);
    if (ws.readyState !== WebSocket.OPEN) return;
    room = grant;
    quote = await room.open();
    if (ws.readyState !== WebSocket.OPEN) return;
    phase = 'ready';
    clearTimeout(timeout);
    timeout = setTimeout(() => end('Setup timed out. Reopen the panel.'), 300000);
    send({ type: 'ready', ...quote, canEditRoster: true });
  }
  async function start(data: any) {
    if (data.type !== 'start' || !quote || !room) return end();
    phase = 'starting';
    const setup: Setup = {
      host: quote.seats.find((p) => p.cardId === data.host)?.cardId || '',
      members: quote.seats
        .map((p) => p.cardId)
        .filter(
          (id) =>
            data.members === undefined ||
            (Array.isArray(data.members) && data.members.includes(id)),
        ),
      language: isContentLanguage(data.language) ? data.language : 'en',
      mode: panelMode(data.mode),
      topic: transferText(data.topic, 240),
      voice: data.voice === true,
      muted: quote.seats
        .map((p) => p.cardId)
        .filter((id) => Array.isArray(data.muted) && data.muted.includes(id)),
    };
    const resume =
      data.resume && Array.isArray(data.resume.lines) && Array.isArray(data.resume.muted)
        ? (data.resume as Partial<State>)
        : undefined;
    if (!setup.host || !setup.members?.includes(setup.host) || setup.muted.includes(setup.host))
      throw new PanelError('Choose an unmuted host.');
    clearTimeout(timeout);
    timeout = setTimeout(() => end('Starting took too long. Try again.'), 20000);
    const seconds = await room.start(setup.voice, quote);
    if (ws.readyState !== WebSocket.OPEN) return;
    clearTimeout(timeout);
    phase = 'running';
    started = Date.now();
    unwatch = room.watch(() => end('Board access or room settings changed. Open a fresh panel.'));
    director = new PanelDirector(
      quote.seats,
      setup,
      {
        publish: (state) => {
          acknowledged = revision;
          send({ type: 'state', state, revision });
        },
        generate: (job) => void generate(job),
      },
      room.auto,
    );
    if (seconds) send({ type: 'time', seconds });
    director.start(resume);
  }
  async function generate(job: Job) {
    const d = director!,
      r = room!,
      turn = job.turn;
    if (++requests > 64)
      return end('This room has reached 64 replies. Start a fresh panel to continue.', true);
    const at = Date.now();
    let first = 0;
    try {
      r.monitor(job.seat, job.signal, () =>
        end('A panelist is no longer available. Please reopen the board.'),
      );
      const result = await api.answer(r, job, d.s);
      if (!d.valid(turn)) return;
      d.answer(turn, result.text, result.suggestion);
      if (!job.voice || !result.voice) return d.done(turn, d.s.voice ? 'failed' : 'written');
      try {
        const { count } = await api.stream(job, result, (packet) => {
          if (d.valid(turn)) {
            first ||= Date.now() - at;
            send(packet);
          }
        });
        if (!d.valid(turn)) return;
        drained = turn;
        send({ type: 'drain', turn, count });
        console.info(
          JSON.stringify({
            panel: r.room,
            turn,
            kind: job.intent,
            firstMs: first,
            elapsedMs: Date.now() - at,
          }),
        );
      } catch {
        if (d.valid(turn)) d.done(turn, 'failed');
      }
    } catch (e) {
      if (!d.valid(turn)) return;
      if (e instanceof PanelError) return fatal(e);
      console.warn(
        JSON.stringify({ panel: r.room, turn, kind: job.intent, outcome: 'generation_failed' }),
      );
      d.fail(turn);
    }
  }
  ws.on('error', () => end())
    .on('close', () => end())
    .on('pong', () => (lastPong = Date.now()));
  ws.on('message', (raw, binary) => {
    try {
      if (++frames > 60) return end('Too many requests. Please reconnect.');
      if (binary) {
        if (phase === 'running' && director?.s.voice && !director.s.paused && Buffer.isBuffer(raw))
          input?.feed(raw);
        return;
      }
      const data = JSON.parse(raw.toString());
      if (data?.type === 'end') return end('', true);
      if (phase === 'auth') return void auth(data).catch(fatal);
      if (phase === 'ready') return void start(data).catch(fatal);
      if (phase !== 'running' || !director) return;
      const d = director;
      switch (data.type) {
        case 'mic':
          off();
          if (data.on && d.s.voice && !d.s.paused && Number.isSafeInteger(data.epoch)) {
            if (++micCount > 40)
              return send({
                type: 'micError',
                message: 'Mic restart limit reached. Type your questions instead.',
              });
            input = api.input(data.epoch, d.s.language, send);
          }
          break;
        case 'cursor':
          d.cursor(data.turn, data.chars);
          break;
        case 'heard':
          if (drained === data.turn) {
            drained = 0;
            d.done(data.turn, 'spoken');
          }
          break;
        case 'silence':
          d.done(data.turn, 'failed');
          break;
        case 'command':
          if (!Number.isSafeInteger(data.seq) || data.seq <= revision) return;
          if (data.seq !== revision + 1) return end('Connection out of sync. Please reconnect.');
          revision = data.seq;
          if (data.action === 'pause') off();
          if (data.action === 'text') return textOnly();
          d.command({
            action: data.action,
            id: transferText(data.id, 180),
            text: transferText(data.text, 1200),
          });
          // A no-op (e.g. a retry just after natural completion) must still
          // acknowledge its revision so the browser can reopen its playback gate.
          if (acknowledged !== revision) send({ type: 'state', state: d.s, revision });
          break;
      }
    } catch {
      end('Invalid panel message.');
    }
  });
}

export function createPanelService() {
  const server = createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200);
      res.end('LivingWiki panel');
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  const channel = new WebSocketServer({
    noServer: true,
    maxPayload: 160000,
    perMessageDeflate: false,
  });
  const origins = new Set([
    'https://livingwiki.com',
    'https://www.livingwiki.com',
    'https://living-atlas-7622a.web.app',
    'https://living-atlas-7622a.firebaseapp.com',
    'http://localhost:4200',
    'http://127.0.0.1:4200',
    'capacitor://localhost',
    'https://localhost',
  ]);
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/room' || !origins.has(req.headers.origin || '')) return socket.destroy();
    channel.handleUpgrade(req, socket, head, (ws) => serveRoom(ws));
  });
  return server;
}
if (require.main === module)
  createPanelService().listen(Number(process.env.PORT) || 8080, '0.0.0.0');
