import { PLATFORM_ID, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getFunctions } from 'firebase/functions';
import { ChatService } from './chat.service';
import { AuthService } from './auth.service';
import { AtlasService } from './atlas.service';
import { PicamoTrackingService } from './picamo-tracking.service';

describe('Voice session callable request', () => {
  let app: FirebaseApp;
  let service: ChatService;
  let requests: Record<string, unknown>[];
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: PLATFORM_ID, useValue: 'server' },
        { provide: AuthService, useValue: { uid: () => '' } },
        { provide: AtlasService, useValue: { activeAtlasId: () => null } },
        { provide: PicamoTrackingService, useValue: {} },
      ],
    });
    service = TestBed.inject(ChatService);
    app = initializeApp(
      { projectId: 'demo-living-wiki', apiKey: 'test-no-network' },
      crypto.randomUUID(),
    );
    Object.defineProperty(service, 'functions', { value: getFunctions(app, 'us-central1') });
    requests = [];
    // Exercise the real Firebase callable serializer; only its network transport is replaced.
    spyOn(globalThis, 'fetch').and.callFake(async (_url, init) => {
      const data = JSON.parse(String(init?.body)).data;
      requests.push(data);
      const invalid =
        data.experience === 'alter-ego' &&
        (data.alterEgoSessionId !== 'private-session' || data.alterEgoKey !== 'private-key');
      return new Response(
        JSON.stringify(
          invalid
            ? { error: { status: 'NOT_FOUND', message: 'This private session is unavailable.' } }
            : { data: { agentId: 'agent-test', userId: 'visitor-test' } },
        ),
        {
          status: invalid ? 404 : 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    });
  });
  afterEach(async () => {
    await deleteApp(app);
  });

  it('sends the private Alter Ego credentials all the way to the voice endpoint', async () => {
    const result = await service.createElevenLabsVoiceSession({
      experience: 'alter-ego',
      boardId: 'board',
      cardId: 'host',
      atlasId: 'avatar',
      anonymousVisitorId: 'visitor-test',
      alterEgoSessionId: 'private-session',
      alterEgoKey: 'private-key',
    });
    expect(result?.agentId).toBe('agent-test');
    expect(requests[0]['alterEgoSessionId']).toBe('private-session');
    expect(requests[0]['alterEgoKey']).toBe('private-key');
    expect(requests[0]['boardId']).toBe('board');
    expect(requests[0]['cardId']).toBe('host');
  });

  it('forwards private Interview credentials only to the interview voice request', async () => {
    await service.createElevenLabsVoiceSession({
      experience: 'interview',
      boardId: 'board',
      cardId: 'host',
      atlasId: 'avatar',
      interviewSessionId: 'private-interview',
      interviewKey: 'private-interview-key',
      discussionId: 'final-feedback',
    });
    expect(requests[0]['discussionId']).toBe('final-feedback');
    expect(requests[0]['interviewSessionId']).toBe('private-interview');
    expect(requests[0]['interviewKey']).toBe('private-interview-key');
    expect(requests[0]['alterEgoKey']).toBeUndefined();
    await service.createElevenLabsVoiceSession({
      experience: 'talking-card',
      atlasId: 'avatar',
      interviewSessionId: 'private-interview',
      interviewKey: 'private-interview-key',
      discussionId: 'final-feedback',
    });
    expect(requests[1]['discussionId']).toBeUndefined();
    expect(requests[1]['interviewSessionId']).toBeUndefined();
    expect(requests[1]['interviewKey']).toBeUndefined();
  });

  it('forwards a same-board handoff through the actual callable serializer', async () => {
    const transferContext = {
      sourceCardId: 'george',
      targetCardId: 'madison',
      sourceName: 'George',
      question: 'How did the debates work?',
      turns: [{ role: 'user', text: 'How did the debates work?' }],
    };
    await service.createElevenLabsVoiceSession({
      experience: 'talking-card',
      boardId: 'board',
      cardId: 'madison',
      atlasId: 'madison',
      transferContext,
    });
    expect(requests[0]['transferContext']).toEqual(transferContext);
  });

  it('keeps normal and event voice requests free of unrelated private session credentials', async () => {
    for (const experience of ['talking-card', 'event-talking-card'] as const) {
      await service.createElevenLabsVoiceSession({
        experience,
        boardId: 'board',
        cardId: 'host',
        atlasId: 'avatar',
        alterEgoSessionId: 'unrelated-session',
        alterEgoKey: 'unrelated-key',
        ...(experience === 'event-talking-card' ? { eventVoiceHistoryVersion: 1 } : {}),
      });
    }
    for (const request of requests) {
      expect(request['alterEgoSessionId']).toBeUndefined();
      expect(request['alterEgoKey']).toBeUndefined();
      expect(request['atlasId']).toBe('avatar');
    }
    expect(requests[1]['eventVoiceHistoryVersion']).toBe(1);
  });
});
