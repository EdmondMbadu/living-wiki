import { LiveOpeningEditor } from './live-opening-editor';
import { OPENING_CATALOG } from '../live-opening-cities';
import { LiveOpeningService } from '../live-opening.service';
import { CommunitySetup } from '../interview/community-setup';
import { communityDraft, type SummaryCardOption } from '../interview/community-draft';
import { InterviewSetup } from '../interview/interview-setup';
import { INTERVIEW_DEFAULTS } from '../../../functions/src/interview-model';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { AtlasItem } from '../atlas.models';
import { AtlasService } from '../atlas.service';
import { DocumentsService } from '../documents.service';
import { STACK_NARRATOR_VOICES, STACK_STUDIO_NARRATOR_VOICES } from '../boards/stack-voice';
import { TalkingCardDraftStore, type TalkingCardDraftRecord } from './talking-card-draft.store';
import { EventGuideSetup } from '../event-guide/event-guide-setup';
import { EventGuideService } from '../event-guide/event-guide.service';
import { By } from '@angular/platform-browser';
import { TalkingCardEditorComponent } from './talking-card-editor';
import { TalkingCardKnowledgeService } from './talking-card-knowledge.service';
import { PersonalVoiceService, type PersonalVoiceLibrary } from '../personal-voice.service';
import { AlterEgoDesignEditor } from '../alter-ego/alter-ego-design-editor';
import { AlterEgoService } from '../alter-ego/alter-ego.service';

describe('TalkingCardEditorComponent', () => {
  const makeAtlas = (id: string, name: string, isPublic: boolean): AtlasItem => ({
    id,
    user_id: 'owner-1',
    name,
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    description: `${name} conversational guide`,
    landing_summary: null,
    is_public: isPublic,
    logo_url: null,
    hero_url: null,
    video_url: null,
    cover_color: null,
    wiki_type: 'person',
    response_perspective: 'first_person',
    persona_prompt: null,
    chat_guide: { name, label: 'Historical guide', banner_url: null, image_url: null },
  });
  const atlases = signal<AtlasItem[]>([
    makeAtlas('george', 'George Washington', true),
    makeAtlas('james', 'James Madison', false),
    makeAtlas('philadelphia', 'Philadelphia', true),
  ]);
  const publicGlover: AtlasItem = {
    ...makeAtlas('john-glover', 'Colonel John Glover', true),
    user_id: 'public-avatar-owner',
    description: 'Marblehead commander and maritime guide',
  };
  const personalLibrary: PersonalVoiceLibrary = {
    libraryVersion: 2,
    eligible: true,
    paid: false,
    admin: false,
    voiceLimit: 1,
    voiceCount: 1,
    canAddVoice: false,
    defaultVoiceId: 'voice-1',
    voice: {
      id: 'voice-1', narratorVoiceId: 'personal-voice:voice-1', name: 'Edmond', status: 'ready',
      createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z',
      sampleDurationSeconds: 72, voiceRevision: 1,
    },
    voices: [],
  };
  personalLibrary.voices = [personalLibrary.voice!];
  const atlasService = {
    atlases,
    canAdminAtlas: jasmine.createSpy('canAdminAtlas').and.callFake((atlas: AtlasItem) => atlas.user_id === 'owner-1'),
    isAtlasOwner: jasmine.createSpy('isAtlasOwner').and.callFake((atlas: AtlasItem) => atlas.user_id === 'owner-1'),
    getAccessibleAtlasById: jasmine.createSpy('getAccessibleAtlasById').and.callFake(async (atlasId: string) =>
      [...atlases(), publicGlover].find((atlas) => atlas.id === atlasId) ?? null),
    listPublicAtlases: jasmine.createSpy('listPublicAtlases').and.resolveTo([publicGlover]),
    getAvailableAtlasCatalogVoices: jasmine.createSpy('getAvailableAtlasCatalogVoices').and.resolveTo(STACK_STUDIO_NARRATOR_VOICES.map(voice => voice.id)),
    getAtlasSpeechVoiceConfig: jasmine.createSpy('getAtlasSpeechVoiceConfig').and.resolveTo({
      source: 'default', provider: 'elevenlabs', catalogVoiceId: null, personalVoiceId: null, name: 'Default voice',
      description: null, previewUrl: null, designModel: null, createdAt: null, updatedAt: null,
    }),
    previewAtlasSpeechVoice: jasmine.createSpy('previewAtlasSpeechVoice').and.resolveTo({ audioUrl: 'data:audio/mpeg;base64,SUQz' }),
    selectAtlasCatalogVoice: jasmine.createSpy('selectAtlasCatalogVoice').and.resolveTo({
      source: 'catalog', provider: 'elevenlabs', catalogVoiceId: 'warm-storyteller', personalVoiceId: null, name: 'Warm Storyteller',
      description: null, previewUrl: null, designModel: null, createdAt: null, updatedAt: null,
    }),
    selectAtlasPersonalVoice: jasmine.createSpy('selectAtlasPersonalVoice').and.resolveTo({
      source: 'personal', provider: 'elevenlabs', catalogVoiceId: null, personalVoiceId: 'voice-1', name: 'Edmond',
      description: null, previewUrl: null, designModel: null, createdAt: null, updatedAt: null,
    }),
    resetAtlasSpeechVoice: jasmine.createSpy('resetAtlasSpeechVoice'),
    createTalkingCardAtlas: jasmine.createSpy('createTalkingCardAtlas').and.resolveTo('new-avatar'),
    updatePersonaSettings: jasmine.createSpy('updatePersonaSettings'),
    updatePersonaPrompt: jasmine.createSpy('updatePersonaPrompt'),
    updateAtlas: jasmine.createSpy('updateAtlas'),
    updateChatGuideConfig: jasmine.createSpy('updateChatGuideConfig'),
    uploadSponsorBanner: jasmine.createSpy('uploadSponsorBanner'),
    uploadTalkingCardAvatarImage: jasmine.createSpy('uploadTalkingCardAvatarImage').and.resolveTo('https://example.com/avatar.png'),
  };
  const documentsService = {
    uploadError: signal<string | null>(null),
    uploadFiles: jasmine.createSpy('uploadFiles').and.resolveTo(),
    deleteDocument: jasmine.createSpy('deleteDocument').and.resolveTo(),
  };
  const talkingCardKnowledgeService = {
    listOwnedAtlasDocuments: jasmine.createSpy('listOwnedAtlasDocuments').and.resolveTo([]),
  };
  const draftStore = {
    load: jasmine.createSpy('load').and.resolveTo(null),
    save: jasmine.createSpy('save').and.resolveTo(),
    delete: jasmine.createSpy('delete').and.resolveTo(),
  };
  const personalVoiceService = {
    designStudioVoice: jasmine.createSpy('designStudioVoice'),
    saveStudioVoice: jasmine.createSpy('saveStudioVoice'),
    loadLibrary: jasmine.createSpy('loadLibrary').and.resolveTo(personalLibrary),
    createVoice: jasmine.createSpy('createVoice').and.resolveTo(personalLibrary),
    deleteVoice: jasmine.createSpy('deleteVoice').and.resolveTo({ ...personalLibrary, voices: [], voice: null }),
    renameVoice: jasmine.createSpy('renameVoice').and.resolveTo(personalLibrary),
  };
  const router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };

  beforeEach(async () => {
    Object.values(atlasService).forEach((value) => {
      if (jasmine.isSpy(value)) value.calls.reset();
    });
    Object.values(draftStore).forEach((value) => {
      if (jasmine.isSpy(value)) value.calls.reset();
    });
    Object.values(personalVoiceService).forEach((value) => {
      if (jasmine.isSpy(value)) value.calls.reset();
    });
    Object.values(documentsService).forEach((value) => {
      if (jasmine.isSpy(value)) value.calls.reset();
    });
    talkingCardKnowledgeService.listOwnedAtlasDocuments.calls.reset();
    documentsService.uploadError.set(null);
    router.navigate.calls.reset();
    atlasService.getAvailableAtlasCatalogVoices.and.resolveTo(STACK_STUDIO_NARRATOR_VOICES.map(voice => voice.id));
    atlasService.listPublicAtlases.and.resolveTo([publicGlover]);
    draftStore.load.and.resolveTo(null);
    await TestBed.configureTestingModule({
      imports: [TalkingCardEditorComponent],
      providers: [
        provideZonelessChangeDetection(),
        { provide: AtlasService, useValue: atlasService },
        { provide: DocumentsService, useValue: documentsService },
        { provide: TalkingCardKnowledgeService, useValue: talkingCardKnowledgeService },
        { provide: TalkingCardDraftStore, useValue: draftStore },
        { provide: PersonalVoiceService, useValue: personalVoiceService },
        { provide: Router, useValue: router },
        { provide: AlterEgoService, useValue: { call: jasmine.createSpy('call') } },
      ],
    }).compileComponents();
  });

  it('offers a visible, opt-in private summary above the questions and keeps the selected card across steps', async () => {
    const card = (id: string, interviewCardId: string): SummaryCardOption => ({
      id, title: id, conversation: {version:1, provider:'atlas', atlasId:'atlas',openingMessage:'Ask about suggestions',
        communitySummary:{version:1, audience:'private', interviewCardId}},
    });
    const cards = [card('Available',''),card('Linked','source'),card('Occupied','other')];
    const f = TestBed.createComponent(TalkingCardEditorComponent);
    f.componentRef.setInput('boardId','board');
    f.componentRef.setInput('summaryCards',cards);
    f.componentRef.setInput('prefill',{experience:'interview', draftKey:'interview'});
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    const toggle = host.querySelector<HTMLButtonElement>('app-community-setup [role="switch"]')!;
    expect(toggle.matches(':disabled')).toBeFalse();
    expect(host.querySelector('.talking-editor__body')!.firstElementChild?.contains(toggle)).toBeTrue();
    expect(toggle.textContent).toContain('Include Community Summary Talking Card');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('app-community-setup select')).toBeNull();
    toggle.click();
    await f.whenStable();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    const select = host.querySelector<HTMLSelectElement>('app-community-setup select')!;
    expect(select.value).toBe('+new');
    expect(f.componentInstance.community().audience).toBe('private');
    expect(host.textContent).toContain('Who can ask about these insights?');
    expect(select.textContent).toContain('Available');
    expect(select.textContent).not.toContain('Occupied');
    expect(select.textContent).not.toContain('Linked');
    select.value = 'Available';
    select.dispatchEvent(new Event('change'));
    await f.whenStable();
    toggle.click();
    await f.whenStable();
    expect(f.componentInstance.community().choice).toBe('');
    expect(host.querySelector('app-community-setup select')).toBeNull();
    f.componentInstance.interviewStep.set('avatar');
    f.detectChanges();
    f.componentInstance.interviewStep.set('questions');
    f.detectChanges();
    host.querySelector<HTMLButtonElement>('app-community-setup [role="switch"]')!.click();
    await f.whenStable();
    expect(f.componentInstance.community().choice).toBe('Available');
    expect(f.componentInstance.community().greeting).toBe('Ask about suggestions');
    f.destroy();
  });

  it('requests a private summary on save without another connection choice on an empty board', async () => {
    const f = TestBed.createComponent(TalkingCardEditorComponent);
    const editor = f.componentInstance;
    f.componentRef.setInput('boardId', 'new-board');
    f.componentRef.setInput('summaryCards', []);
    f.componentRef.setInput('prefill', { experience: 'interview', draftKey: 'interview' });
    const saved = jasmine.createSpy('saved');
    editor.saved.subscribe(saved);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    f.nativeElement.querySelector('app-community-setup [role="switch"]').click();
    await f.whenStable();
    expect(f.nativeElement.querySelector('app-community-setup')?.textContent).not.toContain('Connection');
    f.nativeElement.querySelector('.talking-editor__footer .talking-editor__primary').click();
    f.detectChanges();
    expect(editor.interviewStep()).toBe('avatar');
    editor.selectExistingAtlas('george');
    await f.whenStable();
    await editor.save();
    expect(saved).toHaveBeenCalledOnceWith(jasmine.objectContaining({
      communityDraft: jasmine.objectContaining({ choice: '+new', audience: 'private', original: '' }),
    }));
    await editor.completeSave();
    f.destroy();
  });

  it('keeps a linked summary on by default and warns before disconnecting it', async () => {
    const cards: SummaryCardOption[] = [{
      id: 'Linked', title: 'Voices', conversation: {
        version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Ask about suggestions',
        communitySummary: { version: 1, audience: 'private', interviewCardId: 'source' },
      },
    }];
    const f = TestBed.createComponent(TalkingCardEditorComponent);
    f.componentRef.setInput('boardId', 'board');
    f.componentRef.setInput('summaryCards', cards);
    f.componentRef.setInput('editingCard', {
      id: 'source', title: 'Interview', subtitle: '', imageUrl: '', placement: 'keep',
      conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Hello', interview: INTERVIEW_DEFAULTS },
    });
    f.detectChanges();
    // Loading the existing avatar and then its draft happens asynchronously in ngOnInit.
    await new Promise(resolve => setTimeout(resolve, 0));
    await f.whenStable();
    f.detectChanges();
    const toggle: HTMLButtonElement = f.nativeElement.querySelector('app-community-setup [role="switch"]');
    expect(toggle.matches(':disabled')).toBeFalse();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(f.componentInstance.community().choice).toBe('Linked');
    toggle.click();
    await f.whenStable();
    expect(f.nativeElement.textContent).toContain('Saving disconnects');
    expect(f.componentInstance.community().choice).toBe('');
    expect(f.componentInstance.community().original).toBe('Linked');
    toggle.click();
    await f.whenStable();
    expect(f.componentInstance.community().choice).toBe('Linked');
    expect(f.nativeElement.textContent).not.toContain('Saving disconnects');
    f.destroy();

    const modal = TestBed.createComponent(CommunitySetup);
    modal.componentRef.setInput('modal', true);
    modal.componentRef.setInput('cards', cards);
    modal.componentRef.setInput('draft', communityDraft(cards, 'source'));
    modal.detectChanges();
    await modal.whenStable();
    expect(modal.nativeElement.querySelector('dialog').open).toBeTrue();
    expect(modal.nativeElement.querySelector('select').value).toBe('Linked');
    modal.componentInstance.choose('');
    modal.detectChanges();
    expect(modal.nativeElement.textContent).toContain('Saving disconnects');
    modal.componentInstance.choose('Linked');
    expect(modal.componentInstance.draft().greeting).toBe('Ask about suggestions');
    modal.destroy();
  });

  for (const kind of ['talking', 'interview'] as const) {
    it(`prefills a ${kind} conversion and isolates its draft from other cards and modes`, async () => {
      const fixture = TestBed.createComponent(TalkingCardEditorComponent);
      const editor = fixture.componentInstance;
      fixture.componentRef.setInput('boardId', 'team');
      fixture.componentRef.setInput('prefill', {
        conversionCardId: 'Active-Card', name: 'Grace', role: 'Engineer',
        personaPrompt: 'Use this background.', imageUrl: 'https://example.com/portrait.jpg',
        ...(kind === 'interview' ? { experience: 'interview' } : {}),
      });
      const saved = jasmine.createSpy('converted');
      editor.saved.subscribe(saved);
      fixture.detectChanges();
      await fixture.whenStable();
      if (kind === 'interview') {
        expect(fixture.debugElement.query(By.directive(InterviewSetup))).toBeTruthy();
        editor.interviewStep.set('avatar');
      }
      fixture.detectChanges();
      expect(editor.name()).toBe('Grace');
      expect(editor.role()).toBe('Engineer');
      expect(editor.mode()).toBe('new');
      expect(editor.placement()).toBe('keep');
      expect(editor.imagePreviewUrl()).toBe('https://example.com/portrait.jpg');
      expect(fixture.nativeElement.textContent).toContain(kind === 'interview' ? 'Convert to Interview Card' : 'Convert to Talking Card');
      expect(fixture.nativeElement.textContent).not.toContain('Place card');
      expect(draftStore.load).toHaveBeenCalledWith(`board:team:convert:${kind}:Active-Card`);
      await editor.save();
      expect(saved).toHaveBeenCalledOnceWith(jasmine.objectContaining({
        conversionCardId: 'Active-Card', placement: 'keep', atlasId: 'new-avatar',
      }));
      expect(!!saved.calls.mostRecent().args[0].interview).toBe(kind === 'interview');
      expect(saved.calls.mostRecent().args[0].communityDraft).toBeUndefined();
      await editor.completeSave();
      fixture.destroy();
    });
  }

  it('can choose an existing avatar without overwriting the prefilled new avatar or creating a duplicate', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const editor = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'team');
    fixture.componentRef.setInput('prefill', {
      conversionCardId: 'guide', name: 'Grace', personaPrompt: 'Engineer',
    });
    const saved = jasmine.createSpy('converted');
    editor.saved.subscribe(saved);
    fixture.detectChanges();
    await fixture.whenStable();
    editor.setMode('existing');
    editor.selectExistingAtlas('george');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.talking-editor__avatar-summary')?.textContent).toContain('George Washington');
    editor.setMode('new');
    expect(editor.name()).toBe('Grace');
    editor.setMode('existing');
    await fixture.whenStable();
    await editor.save();
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({ conversionCardId: 'guide', atlasId: 'george' }));
    expect(atlasService.createTalkingCardAtlas).not.toHaveBeenCalled();
    await editor.completeSave();
    fixture.destroy();
  });

  it('uploads a local photo staged before conversion as a complete portrait', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const editor = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'team');
    fixture.componentRef.setInput('prefill', {
      conversionCardId: 'local', name: 'Grace', personaPrompt: 'Engineer',
      imageUrl: 'data:image/jpeg;base64,' + btoa('a'.repeat(3000)),
    });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(editor.imageFile()?.size).toBe(3000);
    expect(editor.uploadedImageUrl()).toBe('');
    await editor.save();
    expect(atlasService.uploadTalkingCardAvatarImage).toHaveBeenCalledWith('new-avatar', jasmine.any(File));
    await editor.completeSave();
    fixture.destroy();
  });

  it('restores interview questions before editing and uses a separate avatar step',async()=>{
    const saved={...structuredClone(INTERVIEW_DEFAULTS),title:'Local visitor feedback'};
    draftStore.load.and.resolveTo({key:'board:interview-board:interview',version:1,boardId:'interview-board',mode:'existing',selectedAtlasId:'',createdAtlasId:'',name:'',role:'Interviewer',personaPrompt:'Neutral interviewer',openingMessage:'Welcome',ctaLabel:'Start interview',placement:'end',actions:[],catalogVoiceId:'',voiceChoice:'wiki',publishAvatar:false,imageFile:null,uploadedImageUrl:'',documentFiles:[],updatedAt:new Date().toISOString(),interviewDraft:saved} as any);
    const f=TestBed.createComponent(TalkingCardEditorComponent),c=f.componentInstance;
    f.componentRef.setInput('boardId','interview-board');f.componentRef.setInput('prefill',{experience:'interview',draftKey:'interview'});
    f.detectChanges();await f.whenStable();f.detectChanges();
    expect(c.interviewDraft().title).toBe('Local visitor feedback');
    expect(f.debugElement.query(By.directive(InterviewSetup))).not.toBeNull();
    expect(c.interviewStep()).toBe('questions');
    const next=[...f.nativeElement.querySelectorAll('button')].find((b:any)=>b.textContent.includes('Continue to avatar')) as HTMLButtonElement;
    expect(next.disabled).toBeFalse();next.click();f.detectChanges();
    expect(c.interviewStep()).toBe('avatar');
    expect(f.debugElement.query(By.directive(InterviewSetup))).toBeNull();f.destroy();
  });

  it('keeps the question import separate from card actions and returns to setup on Escape', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const editor = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'interview-board');
    fixture.componentRef.setInput('prefill', { experience: 'interview', draftKey: 'interview' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector<HTMLButtonElement>('.import-trigger')!;
    const closed = jasmine.createSpy();
    editor.closed.subscribe(closed);
    trigger.click();
    fixture.detectChanges();
    expect(editor.interviewWizard()).toBeTrue();
    expect(editor.interviewQuestionsValid()).toBeFalse();
    expect(host.querySelector('[role="dialog"]')?.getAttribute('aria-labelledby')).toBe('question-wizard-title');
    expect(getComputedStyle(host.querySelector('.talking-editor__footer')!).display).toBe('none');
    editor.onEscape();
    fixture.detectChanges();
    expect(editor.interviewWizard()).toBeFalse();
    expect(host.querySelector('.wizard')).toBeNull();
    expect(closed).not.toHaveBeenCalled();
    expect(editor.interviewStep()).toBe('questions');
  });

  it('locks souvenir design until the saved draft is restored, then preserves custom input', async () => {
    let restore!: (value: null) => void;
    draftStore.load.and.returnValue(new Promise(resolve => { restore = resolve; }));
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'ego-board');
    fixture.componentRef.setInput('prefill', { experience: 'alter-ego' });
    fixture.detectChanges();
    // Draft restoration starts after the initial editor setup.
    await Promise.resolve();
    fixture.detectChanges();
    const design = fixture.debugElement.query(By.directive(AlterEgoDesignEditor)).componentInstance as AlterEgoDesignEditor;
    expect(page.draftReady()).toBeFalse();
    expect(design.locked()).toBeTrue();
    design.customize();
    expect(page.alterEgoDraft().design).toBeUndefined();
    restore(null);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(design.locked()).toBeFalse();
    design.customize();
    fixture.detectChanges();
    design.describe('Mona Lisa style');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page.alterEgoDraft().design?.mode).toBe('custom');
    expect(page.alterEgoDraft().portraitStyle).toBe('Mona Lisa style');
    fixture.destroy();
  });

  it('shows the program first and preserves a manual session when moving to the avatar step', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'event-board');
    fixture.componentRef.setInput('prefill', { experience: 'event', personaPrompt: 'Guide attendees through the event.' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const program = fixture.debugElement.query(By.directive(EventGuideSetup)).componentInstance as EventGuideSetup;
    const nav: HTMLElement = fixture.nativeElement.querySelector('.talking-editor__event-nav');
    const next: HTMLButtonElement = fixture.nativeElement.querySelector('.talking-editor__footer .talking-editor__primary');
    expect(nav.querySelector('[aria-current]')?.textContent).toContain('Event setup');
    expect(fixture.nativeElement.querySelector('#event-name').getAttribute('aria-invalid')).toBeNull();
    expect(next.disabled).toBeFalse();
    next.click();
    fixture.detectChanges();
    expect(page.eventStep()).toBe('event');
    expect(fixture.nativeElement.querySelector('#event-editor-status')?.textContent).toContain('Enter the event name.');
    expect(fixture.nativeElement.querySelector('#event-name')?.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.querySelector('.event-setup__validation')?.textContent).toContain('Enter the event name.');
    program.setField('name', 'Robotics Day');
    program.openSession();
    program.updateSession('title', 'Opening keynote');
    program.updateSession('date', '2027-01-05');
    program.updateSession('start', '10:00');
    program.updateSession('end', '11:00');
    program.saveManual();
    fixture.detectChanges();
    expect(next.disabled).toBeFalse();
    next.click();
    fixture.detectChanges();
    expect(page.eventStep()).toBe('avatar');
    expect(nav.querySelector('[aria-current]')?.textContent).toContain('Avatar & card');
    page.setMode('existing');
    fixture.detectChanges();
    const add: HTMLButtonElement = fixture.nativeElement.querySelector('.talking-editor__footer .talking-editor__primary');
    expect(add.disabled).toBeFalse();
    expect(fixture.nativeElement.querySelector('#event-editor-status')?.textContent).toContain('Select an avatar');
    expect(fixture.nativeElement.querySelectorAll('#talking-avatar-results [role="option"]').length).toBeGreaterThan(0);
    add.click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('talking-avatar-search');
    program.setField('informationUrl', 'http://example.org');
    fixture.detectChanges();
    add.click();
    fixture.detectChanges();
    expect(page.eventStep()).toBe('event');
    const link = fixture.nativeElement.querySelector('#event-information-url') as HTMLInputElement;
    expect(link.closest('details')?.open).toBeTrue();
    expect(document.activeElement).toBe(link);
    expect(fixture.nativeElement.querySelector('#event-editor-status')?.textContent).toContain('official event link starting with https://');
    program.setField('informationUrl', 'https://example.org');
    page.showEventStep('avatar');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('#talking-avatar-results [role="option"]').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(page.canSave()).toBeTrue();
    const emailDesign: HTMLElement = fixture.nativeElement.querySelector('.talking-editor__email-design');
    const [defaultDesign, spotlightDesign] = emailDesign.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(defaultDesign.checked).toBeTrue();
    spotlightDesign.click();
    fixture.detectChanges();
    expect(page.eventSettingsDraft().emailDesign).toEqual({ theme: 'spotlight' });
    emailDesign.querySelector<HTMLButtonElement>('button[aria-controls="event-email-preview"]')!.click();
    fixture.detectChanges();
    expect(emailDesign.querySelector('iframe')?.srcdoc).toContain('Opening keynote');
    page.useCesEmailBanner();
    fixture.detectChanges();
    expect(emailDesign.querySelector('iframe')?.srcdoc).toContain('/assets/event-guide/ces-2027-amy-email.jpg');
    const bannerPreview = emailDesign.querySelector('iframe')!.srcdoc;
    expect(bannerPreview.indexOf('/assets/event-guide/ces-2027-amy-email.jpg')).toBeLessThan(bannerPreview.indexOf('<h1'));
    defaultDesign.click();
    fixture.detectChanges();
    expect(page.eventSettingsDraft().emailDesign).toBeUndefined();
    expect(emailDesign.querySelector('iframe')?.srcdoc).not.toContain('ces-2027-amy-email.jpg');
    const htmlInput = emailDesign.querySelector<HTMLInputElement>('input[accept=".html,.htm,text/html"]')!;
    const templateUpload = new DataTransfer();
    templateUpload.items.add(new File(['<table><tr><td><h2>Robotics Day</h2><!-- livingwiki:recap --></td></tr></table><script>alert(1)</script>'], 'recap.html', { type: 'text/html' }));
    htmlInput.files = templateUpload.files;
    await page.onEventEmailTemplateSelected(htmlInput);
    fixture.detectChanges();
    expect(page.eventSettingsDraft().emailDesign?.theme).toBe('custom');
    expect(emailDesign.querySelector('iframe')?.srcdoc).toContain('<h2>Robotics Day</h2><div');
    expect(emailDesign.querySelector('iframe')?.srcdoc).not.toContain('<script>');
    expect(emailDesign.textContent).toContain('recap.html');
    spotlightDesign.click();
    fixture.detectChanges();
    const canvas = document.createElement('canvas');
    canvas.getContext('2d')!.fillRect(0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
    const input = emailDesign.querySelector<HTMLInputElement>('input[type="file"]')!;
    const upload = new DataTransfer();
    upload.items.add(new File([png], 'banner.png', { type: 'image/png' }));
    input.files = upload.files;
    await page.onEventEmailBannerSelected(input);
    const bannerFile = page.eventEmailBannerFile();
    expect(bannerFile?.type).toBe('image/jpeg');
    const bannerUrl = 'https://example.com/event-banner.jpg';
    const bannerUpload = spyOn(TestBed.inject(EventGuideService), 'uploadEmailBanner').and.resolveTo(bannerUrl);
    fixture.detectChanges();
    const portrait: HTMLLabelElement = fixture.nativeElement.querySelector('.talking-editor__event-portrait');
    expect(portrait.textContent).toContain('Add profile photo');
    expect(portrait.querySelector('input')?.accept).toBe('image/*');
    const photo = new File(['image bytes'], 'amy.webp', { type: 'image/webp' });
    page.imageFile.set(photo);
    page.imagePreviewUrl.set('/amy-preview.webp');
    fixture.detectChanges();
    expect(portrait.querySelector('img')?.getAttribute('src')).toBe('/amy-preview.webp');
    expect(portrait.textContent).toContain('Replace profile photo');
    const voice = STACK_STUDIO_NARRATOR_VOICES.at(-1)!;
    expect(fixture.nativeElement.querySelector('.talking-editor__voice-library-label').textContent)
      .toContain(`All ${STACK_STUDIO_NARRATOR_VOICES.length} voices`);
    page.voiceSearch.set(voice.name);
    fixture.detectChanges();
    const option = Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('.talking-editor__voice-select'))
      .find((button) => button.querySelector('strong')?.textContent === voice.name);
    expect(option).toBeDefined();
    option?.click();
    page.showEventStep('event');
    fixture.detectChanges();
    expect(program.sessions()[0]?.title).toBe('Opening keynote');

    const eventSave = spyOn(TestBed.inject(EventGuideService), 'save').and.callFake(async (_boardId, settings) => ({
      ...settings, datasetId: 'a'.repeat(64),
    }));
    const saved = spyOn(page.saved, 'emit');
    page.showEventStep('avatar');
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.talking-editor__event-sponsor-link').click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('sponsor-settings-title');
    const sponsorPanel: HTMLElement = fixture.nativeElement.querySelector('.talking-editor__sponsorship');
    sponsorPanel.querySelectorAll<HTMLButtonElement>('.talking-editor__sponsor-options button')[1].click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('talking-sponsor-name');
    expect(sponsorPanel.querySelector('#talking-sponsor-name')?.getAttribute('aria-invalid')).toBe('true');
    expect(sponsorPanel.querySelector('#talking-sponsor-message')?.getAttribute('aria-invalid')).toBe('true');
    expect(sponsorPanel.querySelector('#talking-sponsor-name-error')?.textContent).toContain('Complete the sponsor');
    expect(fixture.nativeElement.querySelector('#event-editor-status').classList).toContain('is-error');
    fixture.nativeElement.querySelector('.talking-editor__footer .talking-editor__primary').click();
    fixture.detectChanges();
    expect(document.activeElement?.id).toBe('talking-sponsor-name');
    expect(eventSave).not.toHaveBeenCalled();
    sponsorPanel.querySelectorAll<HTMLButtonElement>('.talking-editor__sponsor-options button')[0].click();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.talking-editor__footer .talking-editor__primary').click();
    await fixture.whenStable();
    expect(eventSave).toHaveBeenCalledTimes(1);
    expect(bannerUpload).toHaveBeenCalledOnceWith(bannerFile!);
    expect(atlasService.selectAtlasCatalogVoice).toHaveBeenCalledOnceWith('george', voice.id);
    expect(atlasService.uploadTalkingCardAvatarImage).toHaveBeenCalledOnceWith('george', photo);
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({
      atlasId: 'george',
      imageUrl: 'https://example.com/avatar.png',
      event: jasmine.objectContaining({
        name: 'Robotics Day', informationUrl: 'https://example.org', emailDesign: { theme: 'spotlight', bannerUrl },
      }),
    }));
  });

  it('shows only Off or Add a sponsor when creating an avatar, with no board settings', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'new-avatar-board');
    fixture.componentRef.setInput('boardSponsorship', { name: 'Existing board sponsor', message: 'An existing acknowledgement.' });
    fixture.detectChanges(); await fixture.whenStable(); await new Promise(resolve => setTimeout(resolve, 0));
    const panel = fixture.nativeElement.querySelector('.talking-editor__sponsorship') as HTMLElement;
    expect(panel.textContent).toContain('Off'); expect(panel.textContent).toContain('Add a sponsor');
    expect(panel.textContent?.toLowerCase()).not.toContain('board acknowledgement');
    expect(panel.querySelector('select')).toBeNull(); expect(panel.querySelector('input')).toBeNull();
    expect(page.sponsorMode()).toBe('off'); expect(page.effectiveSponsor()).toBeNull();
    panel.querySelectorAll<HTMLButtonElement>('.talking-editor__sponsor-options button')[1].click();
    fixture.detectChanges(); await fixture.whenStable();
    const name = panel.querySelector<HTMLInputElement>('#talking-sponsor-name')!;
    name.value = 'William Penn Foundation'; name.dispatchEvent(new Event('input'));
    fixture.detectChanges(); await fixture.whenStable();
    expect(panel.querySelector<HTMLTextAreaElement>('#talking-sponsor-message')?.value).toBe('Our conversation today has been generously supported by a grant from William Penn Foundation.');
    expect(panel.querySelector('details')).toBeNull();
    expect(panel.querySelector<HTMLTextAreaElement>('#talking-sponsor-message')?.value).toContain('William Penn Foundation.');
    expect(page.sponsorValid()).toBeTrue();
    panel.querySelectorAll<HTMLButtonElement>('.talking-editor__sponsor-options button')[0].click(); fixture.detectChanges();
    expect(panel.querySelector('input')).toBeNull(); expect(page.effectiveSponsor()).toBeNull();
    expect(page.sponsorValid()).toBeTrue(); fixture.destroy();
  });

  it('uploads an optional banner, requires a secure link, saves both and removes them together', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'sponsor-board');
    fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george'); page.setSponsorEnabled(true); page.updateSponsorName('Local Sponsor');
    const banner = { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/sponsor-board/${'a'.repeat(64)}.png`, width: 1200, height: 300 };
    atlasService.uploadSponsorBanner.and.resolveTo(banner);
    const file = new File(['png fixture'], 'sponsor.png', { type: 'image/png' });
    const input = document.createElement('input'); input.type = 'file';
    const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files;
    await page.onSponsorBannerSelected(input); fixture.detectChanges();
    expect(atlasService.uploadSponsorBanner).toHaveBeenCalledOnceWith('sponsor-board', file);
    expect(page.sponsorBanner()).toEqual(banner); expect(page.canSave()).toBeFalse();
    expect(fixture.nativeElement.querySelector('#talking-sponsor-url').getAttribute('aria-invalid')).toBe('true');
    page.sponsorUrl.set('javascript:alert(1)'); expect(page.canSave()).toBeFalse();
    page.sponsorUrl.set('https://sponsor.example/visit'); fixture.detectChanges();
    expect(page.canSave()).toBeTrue();
    expect(fixture.nativeElement.querySelector('.talking-editor__sponsor-footer-preview iframe').getAttribute('sandbox')).toBe('');
    const saved = spyOn(page.saved, 'emit'); await page.save();
    expect(saved.calls.mostRecent().args[0].sponsorship).toEqual(jasmine.objectContaining({ banner: { ...banner, url: 'https://sponsor.example/visit' } }));
    await page.completeSave('Retry fixture');
    page.setSponsorEnabled(false); expect(page.sponsorChoice()).toEqual({ mode: 'off' });
    page.setSponsorEnabled(true); expect(page.sponsorBanner()).toEqual(banner);
    page.removeSponsorBanner(); expect(page.sponsorBanner()).toBeNull(); expect(page.sponsorUrl()).toBe(''); expect(page.canSave()).toBeTrue();
    fixture.destroy();
  });

  it('accepts common image formats, including files with an empty browser MIME type', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'sponsor-board'); fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george'); page.setSponsorEnabled(true); page.updateSponsorName('Sponsor');
    const banner = { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/sponsor-board/${'a'.repeat(64)}.png`, width: 1200, height: 300 };
    atlasService.uploadSponsorBanner.and.resolveTo(banner);
    const input = document.createElement('input'); input.type = 'file';
    for (const [name, type] of [['logo.jpg', 'image/jpeg'], ['logo.jpeg', 'image/jpeg'], ['logo.JPEG', ''], ['logo.webp','image/webp'], ['logo.gif','image/gif'], ['logo.svg','image/svg+xml'], ['logo.avif','image/avif'], ['logo.bmp','image/bmp'], ['logo.tiff','image/tiff'], ['photo.heic','image/heic'], ['photo.heif','image/heif'], ['logo.ico','image/x-icon']]) {
      const file = new File(['jpeg fixture'], name, { type });
      const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files;
      await page.onSponsorBannerSelected(input);
      expect(atlasService.uploadSponsorBanner.calls.mostRecent().args).toEqual(['sponsor-board', file]);
      expect(page.sponsorBannerError()).toBe(''); expect(page.sponsorBanner()).toEqual(banner);
    }
    fixture.detectChanges();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.talking-editor__sponsor-banner');
    expect(panel.querySelector<HTMLInputElement>('input[type=file]')?.accept).toContain('image/jpeg');
    expect(panel.textContent).toContain('Replace image'); expect(panel.textContent).toContain('Common image formats up to 10 MB');
    expect(panel.textContent).toContain('Animated images use their first frame');
    page.sponsorUrl.set('https://sponsor.example'); expect(page.canSave()).toBeTrue();
    fixture.destroy();
  });

  it('preserves the previous banner on an invalid upload or a failed replacement and blocks save while uploading', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'sponsor-board'); fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george'); page.setSponsorEnabled(true); page.updateSponsorName('Sponsor');
    const banner = { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/sponsor-board/${'a'.repeat(64)}.png`, width: 1200, height: 300 };
    page.sponsorBanner.set(banner); page.sponsorUrl.set('https://sponsor.example');
    const input = document.createElement('input'); input.type = 'file';
    const choose = (file: File) => { const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files; };
    choose(new File(['pdf'], 'wrong.pdf', { type: 'application/pdf' })); await page.onSponsorBannerSelected(input);
    expect(atlasService.uploadSponsorBanner).not.toHaveBeenCalled(); expect(page.sponsorBannerError()).toContain('common image format');
    let reject!: (error: Error) => void;
    atlasService.uploadSponsorBanner.and.returnValue(new Promise((_resolve, fail) => reject = fail));
    choose(new File(['png'], 'logo.png', { type: 'image/png' })); const pending = page.onSponsorBannerSelected(input);
    expect(page.sponsorBannerBusy()).toBeTrue(); expect(page.canSave()).toBeFalse();
    reject(new Error('Upload unavailable')); await pending;
    expect(page.sponsorBanner()).toEqual(banner); expect(page.sponsorBannerError()).toContain('Upload unavailable'); expect(page.canSave()).toBeTrue();
    fixture.destroy();
  });

  it('restores sponsor artwork and its URL from a saved editor draft', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    const banner = { imageUrl: 'https://example.com/sponsor.png', storagePath: `sponsor-banners/sponsor-board/${'a'.repeat(64)}.png`, width: 1200, height: 300 };
    fixture.componentRef.setInput('boardId', 'sponsor-board'); fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george'); page.setSponsorEnabled(true); page.updateSponsorName('Sponsor'); page.sponsorBanner.set(banner); page.sponsorUrl.set('https://sponsor.example');
    await page.close();
    const draft = draftStore.save.calls.mostRecent().args[0]; fixture.destroy();
    draftStore.load.and.resolveTo(draft);
    const restored = TestBed.createComponent(TalkingCardEditorComponent); restored.componentRef.setInput('boardId', 'sponsor-board');
    restored.detectChanges(); await restored.whenStable();
    expect(restored.componentInstance.sponsorBanner()).toEqual(banner); expect(restored.componentInstance.sponsorUrl()).toBe('https://sponsor.example');
    expect(restored.componentInstance.sponsorChoice()).toEqual(jasmine.objectContaining({ banner: { ...banner, url: 'https://sponsor.example' } }));
    restored.destroy();
  });

  it('saves a new avatar sponsorship as an explicit choice without changing a shared board default', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'new-avatar-board');
    fixture.componentRef.setInput('boardSponsorship', { name: 'Board sponsor', message: 'Keep this board setting.' });
    fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george');
    const saved = spyOn(page.saved, 'emit');
    await page.save(); expect(saved.calls.mostRecent().args[0].sponsorship).toEqual({ mode: 'off' });
    expect(saved.calls.mostRecent().args[0].boardSponsorship).toBeUndefined();
    await page.completeSave('Retry fixture');
    page.setSponsorEnabled(true); page.updateSponsorName('William Penn Foundation');
    await page.save();
    expect(saved.calls.mostRecent().args[0].sponsorship).toEqual({ mode: 'custom', name: 'William Penn Foundation', message: 'Our conversation today has been generously supported by a grant from William Penn Foundation.' });
    expect(saved.calls.mostRecent().args[0].boardSponsorship).toBeUndefined(); fixture.destroy();
  });

  it('restores older creation drafts without enabling inherited sponsorship or changing board settings', async () => {
    draftStore.load.and.resolveTo({ key: 'board:older-draft', version: 1, boardId: 'older-draft', mode: 'existing',
      selectedAtlasId: 'george', createdAtlasId: '', name: 'George Washington', role: '', personaPrompt: '',
      openingMessage: 'Ask me about history.', ctaLabel: 'Talk to me', placement: 'end', actions: [], catalogVoiceId: '',
      voiceChoice: 'default', publishAvatar: false, imageFile: null, uploadedImageUrl: '', documentFiles: [], updatedAt: '',
      sponsorDraft: { mode: 'inherit', name: '', message: '', boardEdited: true, boardEnabled: true, boardName: 'Old draft sponsor', boardMessage: 'Do not apply this shared draft setting.' } });
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'older-draft'); fixture.detectChanges(); await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(page.sponsorMode()).toBe('off'); expect(page.effectiveSponsor()).toBeNull();
    expect(page.sponsorChoice()).toEqual({ mode: 'off' }); fixture.destroy();
  });

  it('waits for saved settings before allowing sponsorship edits or saves', async () => {
    let finish!: (value: null) => void;
    draftStore.load.and.returnValue(new Promise(resolve => finish = resolve));
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'loading-board'); fixture.detectChanges();
    page.selectedAtlasId.set('george');
    const fields = fixture.nativeElement.querySelector('.talking-editor__sponsor-fields') as HTMLFieldSetElement;
    expect(fields.disabled).toBeTrue(); expect(page.canSave()).toBeFalse();
    finish(null); await fixture.whenStable(); fixture.detectChanges();
    expect(fields.disabled).toBeFalse(); expect(page.canSave()).toBeTrue(); fixture.destroy();
  });

  it('prefills actual editable wording without enabling sponsorship or accepting an unfinished sentence', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.detectChanges(); await fixture.whenStable();
    const prefix = 'Our conversation today has been generously supported by a grant from ';
    expect(page.sponsorMessage()).toBe(prefix);
    expect(page.sponsorMode()).toBe('off');
    expect(page.effectiveSponsor()).toBeNull(); expect(page.sponsorValid()).toBeTrue();
    page.sponsorMode.set('custom'); fixture.detectChanges(); await fixture.whenStable();
    const textarea = fixture.nativeElement.querySelector('.talking-editor__sponsorship textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe(prefix); expect(page.sponsorValid()).toBeFalse();
    textarea.value += 'William Penn Foundation of Philadelphia'; textarea.dispatchEvent(new Event('input'));
    fixture.detectChanges(); await fixture.whenStable();
    expect(page.sponsorMode()).toBe('custom'); expect(page.sponsorName()).toBe('William Penn Foundation of Philadelphia');
    expect(page.sponsorMessage()).toBe(prefix + 'William Penn Foundation of Philadelphia');
    expect(page.sponsorValid()).toBeTrue(); fixture.destroy();
  });

  it('completes the default sentence from a name while preserving custom wording', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.detectChanges(); await fixture.whenStable(); page.sponsorMode.set('custom');
    page.updateSponsorName('William Penn Foundation');
    expect(page.sponsorMessage()).toBe('Our conversation today has been generously supported by a grant from William Penn Foundation.');
    page.updateSponsorName('Another sponsor'); expect(page.sponsorMessage()).toContain('from Another sponsor.');
    const expandedMessage = page.sponsorMessage() + ' Thank you for joining this educational conversation.';
    page.updateSponsorMessage(expandedMessage);
    expect(page.sponsorName()).toBe('Another sponsor'); expect(page.sponsorMessage()).toBe(expandedMessage);
    page.updateSponsorMessage('Thank you to our local supporters.'); page.updateSponsorName('A new name');
    expect(page.sponsorMessage()).toBe('Thank you to our local supporters.');
    expect(page.sponsorValid()).toBeTrue(); fixture.destroy();
  });




  for (const editing of [false, true]) {
    it(`shows a directly editable default message in the ${editing ? 'edit' : 'creation'} form and saves custom wording`, async () => {
      const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
      fixture.componentRef.setInput('boardId', 'historic-board');
      if (editing) fixture.componentRef.setInput('editingCard', { id: 'guide-card', title: 'George Washington', subtitle: '', imageUrl: '', placement: 'keep', conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Ask me about history.', sponsorship: { mode: 'off' } } });
      fixture.detectChanges(); await fixture.whenStable(); await new Promise(resolve => setTimeout(resolve, 0));
      page.selectedAtlasId.set('george'); if (editing) page.setEditorSection('sponsorship'); fixture.detectChanges();
      const panel = fixture.nativeElement.querySelector('.talking-editor__sponsorship') as HTMLElement;
      expect(panel.querySelector('select')).toBeNull(); expect(panel.querySelector('details')).toBeNull();
      expect(panel.textContent?.toLowerCase()).not.toContain('board acknowledgement');
      page.setSponsorEnabled(true); fixture.detectChanges(); await fixture.whenStable();
      const name = panel.querySelector<HTMLInputElement>('#talking-sponsor-name')!;
      name.value = 'William Penn'; name.dispatchEvent(new Event('input')); fixture.detectChanges(); await fixture.whenStable();
      const message = panel.querySelector<HTMLTextAreaElement>('#talking-sponsor-message')!;
      expect(message.value).toBe('Our conversation today has been generously supported by a grant from William Penn.');
      expect(message.closest('details')).toBeNull(); expect(message.disabled).toBeFalse();
      message.value = 'This educational conversation is made possible by William Penn.'; message.dispatchEvent(new Event('input'));
      fixture.detectChanges(); await fixture.whenStable();
      page.updateSponsorName('William Penn Foundation');
      expect(page.sponsorMessage()).toBe(message.value);
      const saved = spyOn(page.saved, 'emit'); await page.save();
      expect(saved.calls.mostRecent().args[0].sponsorship).toEqual({ mode: 'custom', name: 'William Penn Foundation', message: message.value });
      expect(saved.calls.mostRecent().args[0].boardSponsorship).toBeUndefined(); fixture.destroy();
    });
  }

  it('preserves an existing inherited acknowledgement as editable text without exposing shared settings', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    const sponsor = { name: 'William Penn Foundation', message: 'An existing approved sponsor message.' };
    fixture.componentRef.setInput('boardId', 'historic-board'); fixture.componentRef.setInput('boardSponsorship', sponsor);
    fixture.componentRef.setInput('editingCard', { id: 'guide-card', title: 'George Washington', subtitle: '', imageUrl: '', placement: 'keep', conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Ask me about history.' } });
    fixture.detectChanges(); await fixture.whenStable(); await new Promise(resolve => setTimeout(resolve, 0));
    page.setEditorSection('sponsorship'); fixture.detectChanges(); await fixture.whenStable();
    expect(page.sponsorMode()).toBe('custom'); expect(page.effectiveSponsor()).toEqual(sponsor);
    const panel = fixture.nativeElement.querySelector('.talking-editor__sponsorship') as HTMLElement;
    expect(panel.querySelector<HTMLTextAreaElement>('#talking-sponsor-message')?.value).toBe(sponsor.message);
    expect(panel.textContent?.toLowerCase()).not.toContain('board acknowledgement');
    page.setSponsorEnabled(false); expect(page.effectiveSponsor()).toBeNull(); expect(page.sponsorValid()).toBeTrue();
    const saved = spyOn(page.saved, 'emit'); await page.save();
    expect(saved.calls.mostRecent().args[0].sponsorship).toEqual({ mode: 'off' });
    expect(saved.calls.mostRecent().args[0].boardSponsorship).toBeUndefined(); fixture.destroy();
  });

  it('finds cities with the shipped catalog even when the Firebase callable is unreachable', async () => {
    const service = TestBed.inject(LiveOpeningService);
    const backend = spyOn<any>(service, 'call').and.rejectWith(new Error('unavailable'));
    const request = spyOn(window, 'fetch').and.callThrough();
    expect(await service.cities('P')).toEqual([]);
    const [philly, qualified] = await Promise.all([service.cities('Philly'), service.cities('Philadelphia, PA')]);
    expect(philly[0]).toEqual({
      id:'US_399999_-751699', name:'Philadelphia', region:'Pennsylvania, US', zone:'America/New_York',
    });
    expect(qualified[0]).toEqual(philly[0]);
    expect((await service.cities('NYC'))[0].zone).toBe('America/New_York');
    expect((await service.cities('Washington, DC'))[0].name).toBe('Washington, D.C.');
    expect((await service.cities('London, U.K.'))[0].zone).toBe('Europe/London');
    expect((await service.cities('London, Ontario'))[0].zone).toBe('America/Toronto');
    expect((await service.cities('Paris, France'))[0].id).toBe('FR_488666_23333');
    expect((await service.cities('Sao Paulo'))[0].zone).toBe('America/Sao_Paulo');
    expect(await service.cities('nocityzzzz')).toEqual([]);
    expect(request.calls.allArgs().filter(args => args[0] === OPENING_CATALOG).length).toBe(1);
    expect(backend).not.toHaveBeenCalled();
  });

  it('recovers through Firebase if the city file fails and retries that file on the next search', async () => {
    const service = TestBed.inject(LiveOpeningService);
    const city = {id:'US_399999_-751699', name:'Philadelphia', region:'Pennsylvania, US', zone:'America/New_York'};
    const backend = spyOn<any>(service, 'call').and.resolveTo({cities:[city]});
    const request = spyOn(window, 'fetch').and.resolveTo(new Response('Unavailable',{status:503}));
    expect(await service.cities('Philly')).toEqual([city]);
    request.and.callThrough();
    expect((await service.cities('Philadelphia'))[0]).toEqual(city);
    expect(backend).toHaveBeenCalledOnceWith({action:'cities', query:'Philly'});
  });

  it('shows selectable matches as you type and ignores outdated results', async () => {
    let resolveOld!: (cities: any[]) => void;
    const old = new Promise<any[]>(resolve => resolveOld = resolve);
    const city = {id:'US_399999_-751699', name:'Philadelphia', region:'Pennsylvania, US', zone:'America/New_York'};
    const search = spyOn(TestBed.inject(LiveOpeningService),'cities').and.returnValues(old,Promise.resolve([city]));
    const f = TestBed.createComponent(LiveOpeningEditor);
    f.componentRef.setInput('field',document.createElement('textarea'));
    f.componentRef.setInput('template','It is {{local_time}}');
    f.componentRef.setInput('draft',{city:null, unit:'C',context:true,fallback:'Welcome!'});
    f.detectChanges();
    const host = f.nativeElement as HTMLElement;
    const field = host.querySelector<HTMLInputElement>('input[type=search]')!;
    field.value = 'Pa'; field.dispatchEvent(new Event('input')); f.detectChanges();
    host.querySelector<HTMLButtonElement>('.find-city')!.click();
    field.value = 'Philly'; field.dispatchEvent(new Event('input')); f.detectChanges();
    await new Promise(resolve=>setTimeout(resolve,300));
    resolveOld([]); await old; f.detectChanges();
    expect(search).toHaveBeenCalledTimes(2);
    const match = host.querySelector<HTMLButtonElement>('.cities button')!;
    expect(match.textContent).toContain('Philadelphia');
    expect(match.textContent).toContain('America/New_York');
    match.click(); f.detectChanges();
    expect(host.querySelector('.selected')?.textContent).toContain('Pennsylvania, US');
    expect(host.querySelector('.cities')).toBeNull();
    expect(f.componentInstance.draft().unit).toBe('F');
    f.destroy();
  });

  it('inserts variables at the selected text, validates the city, previews and saves a safe fallback', async () => {
    const city={id:'US_399999_-751699',name:'Philadelphia',region:'Pennsylvania, US',zone:'America/New_York'};
    const service=TestBed.inject(LiveOpeningService);
    spyOn(service,'cities').and.resolveTo([city]);
    const preview=spyOn(service,'preview').and.resolveTo({
      cityId:city.id,at:Date.now(),weatherAt:Date.now(),values:{temperature:'48 degrees Fahrenheit'},
    });
    const f=TestBed.createComponent(TalkingCardEditorComponent), page=f.componentInstance;
    f.componentRef.setInput('boardId','historic-board');
    f.componentRef.setInput('editingCard',{id:'guide-card',title:'Benjamin Franklin',subtitle:'',imageUrl:'',placement:'keep',
      conversation:{version:1,provider:'atlas',atlasId:'george',openingMessage:'Welcome to our Junto.'}});
    const settle=async()=>{f.detectChanges();await new Promise(resolve=>setTimeout(resolve,0));await f.whenStable();f.detectChanges();};
    await settle(); await new Promise(resolve=>setTimeout(resolve,0));
    page.setEditorSection('card'); await settle();
    const panel=f.nativeElement.querySelector('app-live-opening-editor') as HTMLElement;
    const click=async(selector:string)=>{panel.querySelector<HTMLButtonElement>(selector)!.click();await settle();};
    await click('.toggle');
    const field=panel.previousElementSibling!.querySelector('textarea')!;
    field.value='It is warm here.'; field.dispatchEvent(new Event('input')); await settle();
    field.setSelectionRange(6,10);
    await click('.variables button:nth-child(8)');
    expect(page.openingMessage()).toBe('It is {{temperature}} here.');
    expect(field.selectionStart).toBe('It is {{temperature}}'.length);
    expect(field.selectionEnd).toBe(field.selectionStart);
    expect(page.canSave()).toBeFalse();
    const search=panel.querySelector<HTMLInputElement>('input[type=search]')!;
    search.value='Philadelphia'; search.dispatchEvent(new Event('input')); await settle();
    await click('.row button'); await click('.cities button');
    expect(page.canSave()).toBeTrue();
    await click('button.primary');
    expect(panel.querySelector('.preview')?.textContent).toContain('It is 48 degrees Fahrenheit here.');
    await click('.unit:last-child');
    expect(panel.querySelector('.preview')).toBeNull();
    preview.and.rejectWith(new Error('offline'));
    await click('button.primary');
    expect(panel.querySelector('.preview')?.textContent).toContain('Welcome to our Junto.');
    page.openingMessage.set('{{unknown}}'); expect(page.canSave()).toBeFalse();
    page.openingMessage.set('It is (philly_temp) here.');
    const save=spyOn(page.saved,'emit'); await page.save();
    const saved=save.calls.mostRecent().args[0];
    expect(saved.openingMessage).toBe('Welcome to our Junto.');
    expect(saved.liveOpening).toEqual({city,unit:'C',context:true,template:'It is {{temperature}} here.'});
    f.destroy();
  });

  it('does not overwrite a board default changed elsewhere when only card settings are saved', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent), page = fixture.componentInstance;
    fixture.componentRef.setInput('boardId', 'historic-board');
    fixture.componentRef.setInput('boardSponsorship', { name: 'Original', message: 'Original acknowledgement.' });
    fixture.detectChanges(); await fixture.whenStable();
    page.selectedAtlasId.set('george');
    fixture.componentRef.setInput('boardSponsorship', { name: 'Updated elsewhere', message: 'New approved acknowledgement.' });
    fixture.detectChanges();
    const saved = spyOn(page.saved, 'emit'); await page.save();
    expect(saved.calls.mostRecent().args[0].boardSponsorship).toBeUndefined(); fixture.destroy();
  });

  it('offers workspace avatars by keyboard and keeps optional settings out of the initial form', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-quick-pick');
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const search = host.querySelector<HTMLInputElement>('#talking-avatar-search')!;
    const first = host.querySelector<HTMLButtonElement>('#talking-avatar-results [role="option"]')!;
    expect(first.textContent).toContain('George Washington');
    expect(atlasService.listPublicAtlases).not.toHaveBeenCalled();
    expect(host.querySelector('.talking-editor__opening textarea')?.closest('details')).toBeNull();
    expect(host.querySelector('.talking-editor__actions-section')?.closest('details')?.open).toBeFalse();
    const sponsor = host.querySelector<HTMLButtonElement>('[aria-controls="sponsor-settings"]')!;
    expect(sponsor.getAttribute('aria-expanded')).toBe('false');
    sponsor.click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('#sponsor-settings')?.hidden).toBeFalse();
    expect(fixture.componentInstance.sponsorMode()).toBe('off');
    search.focus();
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(first);
    first.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.querySelector('#talking-avatar-results')).toBeNull();
    expect(fixture.componentInstance.canSave()).toBeTrue();
  });

  it('searches existing avatars without rendering a long select menu', () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('#talking-avatar-search')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.talking-editor__avatar-search select')).toBeNull();

    fixture.componentInstance.avatarSearch.set('george');
    fixture.detectChanges();
    const results = fixture.nativeElement.querySelectorAll('#talking-avatar-results [role="option"]');
    expect(results.length).toBe(1);
    expect(results[0].textContent).toContain('George Washington');
  });

  it('prefills the real-estate guide and isolates its draft from the generic editor', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board');
    fixture.componentRef.setInput('prefill', {
      draftKey: 'listing-agent-setup',
      name: 'Jenny Morgan',
      role: 'North Star Realty · Listing agent',
      personaPrompt: 'Answer from the supplied property context.',
      openingMessage: 'Hi, I’m Jenny. Ask me about this home.',
      ctaLabel: 'Ask Jenny',
    });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.name()).toBe('Jenny Morgan');
    expect(fixture.componentInstance.role()).toContain('Listing agent');
    expect(fixture.componentInstance.openingMessage()).toContain('Ask me about this home');
    expect(fixture.componentInstance.ctaLabel()).toBe('Ask Jenny');
    expect(draftStore.load).toHaveBeenCalledWith('board:listing-board:listing-agent-setup');
  });

  it('shows the focused real-estate setup with the profile photo and default personal voice', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-focused');
    fixture.componentRef.setInput('boardTitle', '12 Garden Lane');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      propertyTitle: '12 Garden Lane',
      imageUrl: 'https://example.com/jenny-profile.jpg',
      contactEmail: 'jenny@example.com',
      contactPhone: '702-555-0102',
      name: 'Jenny Morgan',
      role: 'North Star Realty · Listing agent',
      personaPrompt: 'Prepared real-estate prompt.',
      openingMessage: 'Hi, I’m Jenny. Ask me about 12 Garden Lane.',
      ctaLabel: 'Ask Jenny',
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.mode()).toBe('new');
    expect(fixture.componentInstance.voiceChoice()).toBe('personal');
    expect(fixture.componentInstance.personalVoiceId()).toBe('voice-1');
    expect(fixture.componentInstance.imagePreviewUrl()).toBe('https://example.com/jenny-profile.jpg');
    expect((fixture.nativeElement.querySelector('.talking-editor__real-estate-portrait img') as HTMLImageElement).src)
      .toContain('jenny-profile.jpg');
    expect(fixture.nativeElement.textContent).toContain('Create your property guide');
    expect(fixture.nativeElement.textContent).toContain('Contact details already connected');
    expect(fixture.nativeElement.textContent).toContain('Create my Talking Card');
    expect(fixture.nativeElement.textContent).not.toContain('System prompt');
    expect(fixture.nativeElement.querySelector('.talking-editor__tabs')).toBeNull();
  });

  it('reuses an owned agent avatar without replacing its saved voice with the personal default', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-reuse');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      preferredAtlasId: 'george',
      imageUrl: 'https://example.com/profile-fallback.jpg',
      name: 'George Washington',
      role: 'Listing agent',
      personaPrompt: 'Prepared real-estate prompt.',
      openingMessage: 'Ask me about this property.',
    });
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.mode()).toBe('existing');
    expect(fixture.componentInstance.selectedAtlasId()).toBe('george');
    expect(fixture.componentInstance.voiceChoice()).toBe('default');
    expect(fixture.componentInstance.imagePreviewUrl()).toBe('https://example.com/profile-fallback.jpg');
  });

  it('turns the optional showing URL into one concise scheduling action', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-scheduling');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      name: 'Jenny Morgan',
      personaPrompt: 'Prepared real-estate prompt.',
      openingMessage: 'Ask me about this property.',
    });
    fixture.detectChanges();
    await fixture.whenStable();

    fixture.componentInstance.updateRealEstateScheduleUrl('https://cal.example.com/jenny');
    expect(fixture.componentInstance.actions()).toEqual([jasmine.objectContaining({
      kind: 'schedule',
      label: 'Schedule a showing',
      url: 'https://cal.example.com/jenny',
    })]);
    fixture.componentInstance.updateRealEstateScheduleUrl('');
    expect(fixture.componentInstance.actions()).toEqual([]);
  });

  it('creates the real-estate guide with its prepared prompt, profile photo, and personal voice', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-save');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      imageUrl: 'https://example.com/jenny-profile.jpg',
      name: 'Jenny Morgan',
      role: 'North Star Realty · Listing agent',
      personaPrompt: 'Prepared real-estate prompt with property safeguards.',
      openingMessage: 'Hi, I’m Jenny. Ask me about this home.',
      ctaLabel: 'Ask Jenny',
    });
    const saved = spyOn(fixture.componentInstance.saved, 'emit');
    fixture.detectChanges();
    await fixture.whenStable();

    await fixture.componentInstance.save();

    expect(atlasService.createTalkingCardAtlas).toHaveBeenCalledOnceWith({
      name: 'Jenny Morgan',
      role: 'North Star Realty · Listing agent',
      personaPrompt: 'Prepared real-estate prompt with property safeguards.',
      imageUrl: 'https://example.com/jenny-profile.jpg',
      isPublic: false,
    });
    expect(atlasService.updateAtlas).not.toHaveBeenCalled();
    expect(atlasService.updateChatGuideConfig).not.toHaveBeenCalled();
    expect(atlasService.selectAtlasPersonalVoice).toHaveBeenCalledWith('new-avatar', 'voice-1', 'quality');
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({
      atlasId: 'new-avatar',
      title: 'Jenny Morgan',
      imageUrl: 'https://example.com/jenny-profile.jpg',
      personaPrompt: 'Prepared real-estate prompt with property safeguards.',
      ctaLabel: 'Ask Jenny',
      placement: 'end',
    }));
    expect(fixture.componentInstance.saving()).toBeTrue();
    expect(draftStore.delete).not.toHaveBeenCalled();

    await fixture.componentInstance.completeSave();

    expect(fixture.componentInstance.saving()).toBeFalse();
    expect(draftStore.delete).toHaveBeenCalledWith('board:listing-board-save:listing-agent-setup');
  });

  for (const visibility of ['public', 'unlisted', 'private'] as const) {
    for (const realEstate of [false, true]) {
      it(`creates a private ${realEstate ? 'property guide' : 'avatar'} on a ${visibility} board without directory publication`, async () => {
        const fixture = TestBed.createComponent(TalkingCardEditorComponent);
        fixture.componentRef.setInput('boardId', 'board-private-avatar');
        fixture.componentRef.setInput('boardVisibility', visibility);
        if (realEstate) fixture.componentRef.setInput('prefill', {
          experience: 'real-estate', name: 'Edmond Mbadu',
          personaPrompt: 'Answer from the property context.', openingMessage: 'Ask me about this home.',
        });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.componentInstance.setMode('new');
        fixture.componentInstance.name.set('Edmond Mbadu');
        fixture.componentInstance.personaPrompt.set('Answer from the property context.');
        fixture.detectChanges();
        expect(fixture.componentInstance.publishAvatar()).toBeFalse();
        expect(fixture.componentInstance.canSave()).toBeTrue();
        await fixture.componentInstance.save();
        expect(atlasService.createTalkingCardAtlas).toHaveBeenCalledWith(jasmine.objectContaining({ isPublic: false }));
        expect(atlasService.updateAtlas).not.toHaveBeenCalledWith('new-avatar', { is_public: true });
      });
    }
  }

  it('allows optional directory publication on an unlisted board', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardVisibility', 'unlisted');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.setMode('new');
    fixture.componentInstance.name.set('New guide');
    fixture.componentInstance.personaPrompt.set('Answer from the documents.');
    fixture.componentInstance.publishAvatar.set(true);
    await fixture.componentInstance.save();
    expect(atlasService.updateAtlas).toHaveBeenCalledWith('new-avatar', { is_public: true });
  });

  it('reuses a private property guide without automatically publishing it', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'public-listing');
    fixture.componentRef.setInput('boardVisibility', 'public');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate', preferredAtlasId: 'james', name: 'James Madison',
      personaPrompt: 'Answer from the property context.', openingMessage: 'Ask me about this home.',
    });
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    await fixture.whenStable();
    expect(fixture.componentInstance.mode()).toBe('existing');
    expect(fixture.componentInstance.canSave()).toBeTrue();
    await fixture.componentInstance.save();
    expect(atlasService.updateAtlas).not.toHaveBeenCalledWith('james', { is_public: true });
  });

  it('clears optional publication when switching to a new avatar', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardVisibility', 'public');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectExistingAtlas('george');
    await fixture.whenStable();
    fixture.componentInstance.publishAvatar.set(true);
    fixture.componentInstance.setMode('new');
    fixture.componentInstance.personaPrompt.set('A new private avatar.');
    expect(fixture.componentInstance.publishAvatar()).toBeFalse();
    expect(fixture.componentInstance.canSave()).toBeTrue();
  });

  it('does not reupload successful knowledge documents when the board save is retried', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'retry-documents');
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.setMode('new');
    component.name.set('Guide');
    component.personaPrompt.set('Answer from the uploaded guide.');
    component.documentFiles.set([new File(['A short document'], 'guide.docx')]);
    await component.save();
    await component.completeSave('Firebase denied the board save.');
    await component.save();
    expect(documentsService.uploadFiles).toHaveBeenCalledTimes(1);
    expect(atlasService.createTalkingCardAtlas).toHaveBeenCalledTimes(1);
    expect(component.documentFiles()).toEqual([]);
  });

  it('keeps the editor retryable and preserves its draft when board persistence fails', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-failed-save');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      name: 'Jenny Morgan',
      personaPrompt: 'Prepared real-estate prompt.',
      openingMessage: 'Ask me about this property.',
    });
    fixture.detectChanges();
    await fixture.whenStable();

    await fixture.componentInstance.save();
    await fixture.componentInstance.completeSave('Your Talking Card could not be saved.');
    fixture.detectChanges();

    expect(fixture.componentInstance.saving()).toBeFalse();
    expect(fixture.componentInstance.errorMessage()).toContain('could not be saved');
    expect(draftStore.save).toHaveBeenCalled();
    expect(draftStore.delete).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('could not be saved');
  });

  it('cleans a legacy real-estate draft without restoring its automatic publication choice', async () => {
    draftStore.load.and.resolveTo({
      key: 'board:listing-board-legacy-draft:listing-agent-setup',
      version: 1,
      boardId: 'listing-board-legacy-draft',
      mode: 'new',
      selectedAtlasId: '',
      createdAtlasId: '',
      name: 'Edmond Mbadu',
      role: 'Edmond Mbadu Executive Realty Services Phone: · Listing agent',
      personaPrompt: 'Old prompt.',
      openingMessage: 'Ask me about this property.',
      ctaLabel: 'Ask Edmond',
      placement: 'end',
      actions: [],
      catalogVoiceId: '',
      personalVoiceId: '',
      voiceChoice: 'default',
      publishAvatar: true,
      imageFile: null,
      uploadedImageUrl: '',
      documentFiles: [],
      updatedAt: '2026-09-07T00:00:00.000Z',
    });
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'listing-board-legacy-draft');
    fixture.componentRef.setInput('boardVisibility', 'public');
    fixture.componentRef.setInput('prefill', {
      experience: 'real-estate',
      draftKey: 'listing-agent-setup',
      name: 'Edmond Mbadu',
      role: 'Executive Realty Services · Listing agent',
      personaPrompt: 'Prepared prompt.',
      openingMessage: 'Ask me about this property.',
    });

    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.role()).toBe('Executive Realty Services · Listing agent');
    expect(fixture.componentInstance.personaPrompt()).toContain('Executive Realty Services');
    expect(fixture.componentInstance.personaPrompt()).not.toContain('Phone:');
    expect(fixture.componentInstance.publishAvatar()).toBeFalse();
    expect(fixture.componentInstance.canSave()).toBeTrue();
    await fixture.componentInstance.save();
    expect(atlasService.createTalkingCardAtlas).toHaveBeenCalledWith(jasmine.objectContaining({ isPublic: false }));
    expect(atlasService.updateAtlas).not.toHaveBeenCalled();
  });

  it('selects a searched avatar and clears the result list', () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    fixture.componentInstance.avatarSearch.set('madison');
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('#talking-avatar-results [role="option"]') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedAtlasId()).toBe('james');
    expect(fixture.componentInstance.avatarSearch()).toBe('');
    expect(fixture.nativeElement.textContent).toContain('Selected avatar');
  });

  it('prefills an existing avatar’s role and allows a different subtitle on the board', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    const editor = fixture.componentInstance;
    const saved = jasmine.createSpy('saved');
    editor.saved.subscribe(saved);
    fixture.detectChanges();
    await fixture.whenStable();
    editor.selectExistingAtlas('george');
    fixture.detectChanges();
    await fixture.whenStable();
    const field: HTMLInputElement = fixture.nativeElement.querySelector('#talking-card-subtitle');
    expect(field.value).toBe('Historical guide');
    field.value = '  Commander of the Continental Army  ';
    field.dispatchEvent(new Event('input'));
    await editor.save();
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({
      title: 'George Washington', subtitle: 'Commander of the Continental Army',
    }));
    expect(atlasService.updateChatGuideConfig).not.toHaveBeenCalled();
    expect(atlasService.updateAtlas).not.toHaveBeenCalled();
  });

  it('includes public avatars in search without allowing their voice configuration to be changed', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-public-avatar');
    fixture.detectChanges();
    await draftStore.load.calls.mostRecent().returnValue;
    fixture.componentInstance.onAvatarSearchChange('glover');
    await atlasService.listPublicAtlases.calls.mostRecent().returnValue;
    await fixture.whenStable();
    fixture.detectChanges();

    const result = fixture.nativeElement.querySelector('#talking-avatar-results [role="option"]') as HTMLButtonElement;
    expect(result.textContent).toContain('Colonel John Glover');
    expect(result.textContent).toContain('Public library');
    result.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.selectedAtlasEditable()).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('keeps the persona and voice chosen by its creator');
    await fixture.componentInstance.save();
    expect(atlasService.selectAtlasCatalogVoice).not.toHaveBeenCalled();
  });

  it('does not load the public avatar library until the user searches', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-lazy-avatar-search');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(atlasService.listPublicAtlases).not.toHaveBeenCalled();

    fixture.componentInstance.onAvatarSearchChange('glover');
    await fixture.whenStable();

    expect(atlasService.listPublicAtlases).toHaveBeenCalledOnceWith(true);
    expect(fixture.componentInstance.publicAtlases()).toEqual([publicGlover]);
  });

  it('shows the available voice catalog before the user searches', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    fixture.componentInstance.setMode('new');
    fixture.detectChanges();

    await fixture.whenStable();
    fixture.detectChanges();
    const options = fixture.nativeElement.querySelectorAll('.talking-editor__voice-results [role="radio"]');
    const label = fixture.nativeElement.querySelector('.talking-editor__voice-library-label') as HTMLElement;

    expect(options.length).toBe(STACK_STUDIO_NARRATOR_VOICES.length);
    expect(options[options.length - 1].textContent).toContain(STACK_STUDIO_NARRATOR_VOICES.at(-1)!.name);
    expect(label.textContent).toContain(`All ${STACK_STUDIO_NARRATOR_VOICES.length} voices`);
  });

  it('shows only available choices and explains an unavailable saved voice', async () => {
    const available = STACK_NARRATOR_VOICES.find(voice => voice.id === 'confident-narrator')!;
    const missing = STACK_STUDIO_NARRATOR_VOICES.find(voice => voice.name === 'Jarnathan')!;
    atlasService.getAvailableAtlasCatalogVoices.and.resolveTo([available.id]);
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.setMode('new');
    // A previously saved selection can disappear while the editor is closed.
    page.voiceChoice.set('catalog');
    page.catalogVoiceId.set(missing.id);
    fixture.detectChanges();
    expect(page.displayedVoices().map(voice => voice.id)).toEqual([available.id]);
    expect(fixture.nativeElement.textContent).toContain('The selected voice is unavailable');
    expect(page.canSave()).toBeFalse();
    page.selectCatalogVoice(available);
    expect(page.selectedCatalogVoiceUnavailable()).toBeFalse();
    expect(page.catalogVoiceId()).toBe(available.id);
    page.selectCatalogVoice(missing);
    expect(page.catalogVoiceId()).toBe(available.id);
    expect(page.voiceErrorMessage()).toContain('unavailable');
  });

  it('does not offer unchecked voices when the provider fails and can retry', async () => {
    atlasService.getAvailableAtlasCatalogVoices.and.rejectWith(new Error('timeout'));
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    expect(page.displayedVoices()).toEqual([]);
    expect(page.catalogVoicesError()).toContain('could not be loaded');
    atlasService.getAvailableAtlasCatalogVoices.and.resolveTo(['confident-narrator']);
    await page.loadAvailableCatalogVoices();
    expect(page.catalogVoicesError()).toBeNull();
    expect(page.displayedVoices().map(voice => voice.id)).toEqual(['confident-narrator']);
  });

  it('refreshes alternatives and keeps the editor open if a voice disappears before saving', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    page.selectExistingAtlas('george');
    await fixture.whenStable();
    const voice = STACK_NARRATOR_VOICES[0];
    page.selectCatalogVoice(voice);
    const saved = spyOn(page.saved, 'emit');
    atlasService.selectAtlasCatalogVoice.and.rejectWith(Object.assign(new Error('This voice is no longer available.'), {
      details: { reason: 'voice-unavailable' },
    }));
    atlasService.getAvailableAtlasCatalogVoices.and.resolveTo(['confident-narrator']);
    await page.save();
    expect(saved).not.toHaveBeenCalled();
    expect(page.saving()).toBeFalse();
    expect(page.voiceErrorMessage()).toContain('no longer available');
    expect(page.displayedVoices().map(voice => voice.id)).toEqual(['confident-narrator']);
    expect(page.editorSection()).toBe('voice');
    atlasService.selectAtlasCatalogVoice.and.resolveTo({ source: 'catalog', provider: 'elevenlabs', catalogVoiceId: voice.id,
      personalVoiceId: null, name: voice.name, description: null, previewUrl: null, designModel: null, createdAt: null, updatedAt: null });
  });

  it('previews an included voice without changing the avatar selection', async () => {
    const play = spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    spyOn(HTMLMediaElement.prototype, 'pause');
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectExistingAtlas('george');
    await fixture.whenStable();
    const voice = STACK_STUDIO_NARRATOR_VOICES.at(-1)!;

    await fixture.componentInstance.toggleVoicePreview(`catalog:${voice.id}`, voice);

    expect(atlasService.previewAtlasSpeechVoice).toHaveBeenCalledWith('', voice.sampleText, voice.id);
    expect(play).toHaveBeenCalled();
    expect(fixture.componentInstance.voicePreviewPlayingKey()).toBe(`catalog:${voice.id}`);
  });

  it('saves a newly selected catalog voice to an existing avatar', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectExistingAtlas('george');
    await fixture.whenStable();
    const voice = STACK_NARRATOR_VOICES[0];
    fixture.componentInstance.selectCatalogVoice(voice);

    await fixture.componentInstance.save();

    expect(atlasService.selectAtlasCatalogVoice).toHaveBeenCalledWith('george', voice.id);
  });

  it('saves a selected catalog voice to a newly created avatar', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.componentInstance.setMode('new');
    fixture.componentInstance.name.set('Maya Chen');
    fixture.componentInstance.personaPrompt.set('You are Maya. Speak in the first person.');
    const voice = STACK_STUDIO_NARRATOR_VOICES.at(-1)!;
    fixture.componentInstance.selectCatalogVoice(voice);

    await fixture.componentInstance.save();

    expect(atlasService.createTalkingCardAtlas).toHaveBeenCalled();
    expect(atlasService.selectAtlasCatalogVoice).toHaveBeenCalledWith('new-avatar', voice.id);
  });

  it('loads My voices and shows the server-authoritative free account limit', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.setMode('new');
    fixture.detectChanges();

    expect(personalVoiceService.loadLibrary).toHaveBeenCalled();
    expect(fixture.componentInstance.personalVoices()).toEqual(personalLibrary.voices);
    expect(fixture.nativeElement.querySelector('.talking-editor__personal-library').textContent).toContain('1 of 1');
    expect(fixture.nativeElement.querySelector('.talking-editor__personal-add').textContent).toContain('Upgrade');
    const designer: HTMLElement = fixture.nativeElement.querySelector('app-studio-voice-designer');
    expect(designer.querySelector('summary')?.textContent).toContain('Design your own voice');
    expect(designer.querySelector<HTMLButtonElement>('.designer__generate')?.disabled).toBeTrue();
  });

  for (const editing of [false, true]) {
    it(`designs and applies a voice while ${editing ? 'editing' : 'creating'} an avatar`, async () => {
      const designed = { ...personalLibrary.voice!, id: 'designed-guide', narratorVoiceId: 'personal-voice:designed-guide', name: 'Museum guide', source: 'designed' as const };
      const library = { ...personalLibrary, voiceLimit: 4, canAddVoice: true };
      personalVoiceService.loadLibrary.and.resolveTo(library);
      personalVoiceService.designStudioVoice.and.resolveTo({
        sessionId: 'guide-design', previewText: 'Welcome to the museum.',
        previews: [0, 1, 2].map(index => ({ index, contentType: 'audio/mpeg', audioBase64: 'AAAA' })),
      });
      personalVoiceService.saveStudioVoice.and.resolveTo({ ...library, voice: designed, voices: [...library.voices, designed] });
      try {
        const fixture = TestBed.createComponent(TalkingCardEditorComponent);
        if (editing) fixture.componentRef.setInput('editingCard', {
          id: 'guide-card', title: 'George Washington', subtitle: '', imageUrl: '', placement: 'keep',
          conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Ask me about history.' },
        });
        fixture.detectChanges();
        await fixture.whenStable();
        const page = fixture.componentInstance;
        if (editing) page.setEditorSection('voice');
        else {
          page.setMode('new');
          page.name.set('Museum guide');
          page.personaPrompt.set('Welcome visitors to the museum.');
        }
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const root: HTMLElement = fixture.nativeElement;
        const button = (text: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('app-studio-voice-designer button'))
          .find(candidate => candidate.textContent?.trim() === text)!;
        const designer = root.querySelector('app-studio-voice-designer')!;
        expect(designer.querySelector('summary')?.textContent).toContain('Design your own voice');
        expect(root.querySelector('.talking-editor__personal-add')?.textContent).toContain('Record or upload');
        (designer.querySelector('summary') as HTMLElement).click();
        button('Museum guide').click();
        fixture.detectChanges();
        button('Generate previews').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(designer.querySelectorAll('audio').length).toBe(3);
        designer.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();
        fixture.detectChanges();
        button('Save to My voices').click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(personalVoiceService.saveStudioVoice).toHaveBeenCalledWith('guide-design', 1, 'Museum guide');
        expect(root.querySelector('.talking-editor__personal-list')?.textContent).toContain('Museum guide');
        expect(designer.textContent).not.toContain('Script tab');
        expect(page.personalVoiceId()).not.toBe(designed.id);
        button('Use this voice for the avatar').click();
        fixture.detectChanges();
        expect(page.personalVoiceId()).toBe(designed.id);
        expect(page.voiceChoice()).toBe('personal');
        await page.save();
        expect(atlasService.selectAtlasPersonalVoice).toHaveBeenCalledWith(editing ? 'george' : 'new-avatar', designed.id, 'quality');
      } finally {
        personalVoiceService.loadLibrary.and.resolveTo(personalLibrary);
      }
    });
  }

  it('previews a personal voice through its authenticated narrator id', async () => {
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    spyOn(HTMLMediaElement.prototype, 'pause');
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const voice = personalLibrary.voices[0];

    await fixture.componentInstance.toggleVoicePreview(
      `personal:${voice.id}:${voice.voiceRevision}`,
      undefined,
      voice.narratorVoiceId,
    );

    expect(atlasService.previewAtlasSpeechVoice).toHaveBeenCalledWith(
      '',
      jasmine.stringContaining('LivingWiki guide'),
      'personal-voice:voice-1',
      'quality',
    );
  });

  it('compares quality modes with the card greeting and saves a change on the same voice', async () => {
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('editingCard', {
      id: 'guide-card', title: 'George Washington', subtitle: '', imageUrl: '', placement: 'keep',
      conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Ask me about history.' },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    await new Promise(resolve => setTimeout(resolve, 0));
    page.setEditorSection('voice');
    expect(page.personalVoices()).toEqual(personalLibrary.voices);
    page.initialVoiceConfig.set({ ...page.initialVoiceConfig()!, source: 'personal', personalVoiceId: 'voice-1', speechQuality: 'quality' });
    page.selectPersonalVoice(personalLibrary.voices[0]);
    fixture.detectChanges();
    const preview = () => page.toggleVoicePreview('personal:voice-1:1', undefined, 'personal-voice:voice-1');
    await preview();
    const select = fixture.nativeElement.querySelector('.talking-editor__quality select') as HTMLSelectElement;
    select.value = 'fast';
    select.dispatchEvent(new Event('change'));
    await preview();
    expect(atlasService.previewAtlasSpeechVoice.calls.allArgs()).toEqual([
      ['', 'Ask me about history.', 'personal-voice:voice-1', 'quality'],
      ['', 'Ask me about history.', 'personal-voice:voice-1', 'fast'],
    ]);
    await page.save();
    expect(atlasService.selectAtlasPersonalVoice).toHaveBeenCalledWith('george', 'voice-1', 'fast');
  });

  it('previews a licensed catalog entry only in the context of its avatar', async () => {
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.selectExistingAtlas('george');
    await fixture.whenStable();
    page.initialVoiceConfig.set({ ...page.initialVoiceConfig()!, licensedVoice: { id: 'licensed-guide', name: 'Guide' } });
    const voice = page.displayedVoices()[0];
    expect(voice.id).toBe('licensed-guide');
    page.selectCatalogVoice(voice);
    expect(page.selectedCatalogVoiceUnavailable()).toBeFalse();
    await page.toggleVoicePreview('catalog:' + voice.id, voice);
    expect(atlasService.previewAtlasSpeechVoice).toHaveBeenCalledWith('george', voice.sampleText, voice.id);
    await page.save();
    expect(atlasService.selectAtlasCatalogVoice).toHaveBeenCalledWith('george', voice.id);
    page.selectExistingAtlas('james');
    await fixture.whenStable();
    expect(page.licensedVoice()).toBeNull();
  });

  it('requires fresh consent and offers the original recording beside the generated preview until close', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    page.setMode('new');
    page.openPersonalVoiceSetup(personalLibrary.voices[0]);
    fixture.detectChanges();
    const file = new File(['mock'], 'voice.wav', { type: 'audio/wav' });
    const sample = { file, durationSeconds: 60, removeBackgroundNoise: false, checkSpeakers: false };
    await page.createPersonalVoice(sample);
    expect(personalVoiceService.createVoice).not.toHaveBeenCalled();
    page.personalVoiceOwnVoiceConfirmed.set(true);
    page.personalVoiceConsentConfirmed.set(true);
    await page.createPersonalVoice(sample);
    fixture.detectChanges();
    const original = fixture.nativeElement.querySelector('.talking-editor__original audio') as HTMLAudioElement;
    expect(original.controls).toBeTrue();
    const url = original.src;
    expect(url.startsWith('blob:')).toBeTrue();
    const revoke = spyOn(URL, 'revokeObjectURL').and.callThrough();
    fixture.destroy();
    expect(revoke).toHaveBeenCalledWith(url);
  });

  it('saves a personal voice to an existing editable avatar', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.selectExistingAtlas('george');
    await fixture.whenStable();
    fixture.componentInstance.selectPersonalVoice(personalLibrary.voices[0]);

    await fixture.componentInstance.save();

    expect(atlasService.selectAtlasPersonalVoice).toHaveBeenCalledWith('george', 'voice-1', 'quality');
  });

  it('saves a personal voice after creating a new avatar', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.setMode('new');
    fixture.componentInstance.name.set('Maya Chen');
    fixture.componentInstance.personaPrompt.set('You are Maya.');
    fixture.componentInstance.selectPersonalVoice(personalLibrary.voices[0]);

    await fixture.componentInstance.save();

    expect(atlasService.createTalkingCardAtlas).toHaveBeenCalled();
    expect(atlasService.selectAtlasPersonalVoice).toHaveBeenCalledWith('new-avatar', 'voice-1', 'quality');
  });

  it('routes a full free voice library to upgrade while replacement remains available', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    fixture.componentInstance.openPersonalVoiceSetup();
    expect(router.navigate).toHaveBeenCalledWith(['/pricing'], { queryParams: { feature: 'personal-voice' } });

    fixture.componentInstance.openPersonalVoiceSetup(personalLibrary.voices[0]);
    expect(fixture.componentInstance.personalVoiceSetupOpen()).toBeTrue();
    expect(fixture.componentInstance.personalVoiceSetupVoiceId()).toBe('voice-1');
  });

  it('replaces a personal voice through the shared Stack Studio voice service', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const voice = personalLibrary.voices[0];
    const recording = new File(['recording'], 'voice.webm', { type: 'audio/webm' });
    fixture.componentInstance.openPersonalVoiceSetup(voice);
    fixture.componentInstance.personalVoiceOwnVoiceConfirmed.set(true);
    fixture.componentInstance.personalVoiceConsentConfirmed.set(true);

    const sample = { file: recording, durationSeconds: 72, removeBackgroundNoise: false, checkSpeakers: true };
    await fixture.componentInstance.createPersonalVoice(sample);

    expect(personalVoiceService.createVoice).toHaveBeenCalledWith({
      ...sample,
      name: 'Edmond',
      replacingVoiceId: 'voice-1',
      onUploadProgress: jasmine.any(Function),
    });
    expect(fixture.componentInstance.voiceChoice()).toBe('personal');
    expect(fixture.componentInstance.personalVoiceId()).toBe('voice-1');
  });

  it('uploads a new avatar image through the user-owned avatar path', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-image-upload');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.setMode('new');
    fixture.componentInstance.name.set('Colonel John Glover');
    fixture.componentInstance.personaPrompt.set('You are Colonel John Glover.');
    const image = new File(['portrait'], 'glover.png', { type: 'image/png' });
    fixture.componentInstance.imageFile.set(image);
    const saved = jasmine.createSpy('saved');
    fixture.componentInstance.saved.subscribe(saved);

    await fixture.componentInstance.save();

    expect(atlasService.uploadTalkingCardAvatarImage).toHaveBeenCalledWith('new-avatar', image);
    expect(atlasService.updateAtlas).toHaveBeenCalledWith('new-avatar', {
      logo_url: 'https://example.com/avatar.png',
    });
    expect(atlasService.updateChatGuideConfig).toHaveBeenCalledWith('new-avatar', jasmine.objectContaining({ label: null }));
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({ subtitle: '' }));
  });

  it('downscales a large portrait before previewing or uploading it', async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1600;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#315f4c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const sourceBlob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not create test portrait.'));
    }, 'image/png'));
    const source = new File([sourceBlob], 'large-portrait.png', { type: 'image/png' });
    const input = document.createElement('input');
    Object.defineProperty(input, 'files', { value: [source] });
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-large-portrait');
    fixture.detectChanges();

    await fixture.componentInstance.onImageSelected({ target: input } as unknown as Event);

    const optimized = fixture.componentInstance.imageFile();
    expect(optimized).not.toBeNull();
    expect(optimized?.type).toBe('image/webp');
    expect(optimized!.size).toBeLessThan(source.size);
    const bitmap = await createImageBitmap(optimized!);
    expect(Math.max(bitmap.width, bitmap.height)).toBe(1200);
    bitmap.close();
  });

  it('restores and saves a board-scoped local draft, including selected files', async () => {
    const image = new File(['portrait'], 'glover.png', { type: 'image/png' });
    const document = new File(['facts'], 'glover-facts.txt', { type: 'text/plain' });
    const restored: TalkingCardDraftRecord = {
      key: 'board:board-draft',
      version: 1,
      boardId: 'board-draft',
      mode: 'new',
      selectedAtlasId: '',
      createdAtlasId: 'partially-created-atlas',
      name: 'Colonel John Glover',
      role: 'Marblehead commander',
      personaPrompt: 'You are Colonel John Glover.',
      openingMessage: 'We have an army to move before {{sunrise_time}}.',
      openingDraft: {
        city: {id:'US_399999_-751699',name:'Philadelphia',region:'Pennsylvania, US',zone:'America/New_York'},
        unit:'F', context:false, fallback:'We have an army to move before daylight.',
      },
      ctaLabel: 'Talk to Glover',
      placement: 'end',
      actions: [{ id: 'schedule-1', kind: 'schedule', label: 'Book a tour', url: 'https://cal.com/glover' }],
      catalogVoiceId: '',
      personalVoiceId: 'voice-1',
      voiceChoice: 'personal',
      publishAvatar: false,
      imageFile: image,
      uploadedImageUrl: '',
      documentFiles: [document],
      updatedAt: '2026-08-31T00:00:00.000Z',
    };
    const storage = TestBed.runInInjectionContext(() => new TalkingCardDraftStore());
    const record = {...restored, key: 'board:live-test-' + crypto.randomUUID()};
    try {
      await storage.save(record);
      const loaded = await storage.load(record.key);
      expect(loaded?.openingDraft).toEqual(restored.openingDraft);
      draftStore.load.and.resolveTo({...restored, openingDraft: loaded?.openingDraft});
    } finally {
      await storage.delete(record.key);
    }
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-draft');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.openingDraft()).toEqual(restored.openingDraft!);
    expect(fixture.componentInstance.name()).toBe('Colonel John Glover');
    expect(fixture.componentInstance.imageFile()?.name).toBe('glover.png');
    expect(fixture.componentInstance.documentFiles()[0]?.name).toBe('glover-facts.txt');
    expect(fixture.componentInstance.voiceChoice()).toBe('personal');
    expect(fixture.componentInstance.personalVoiceId()).toBe('voice-1');
    expect(fixture.componentInstance.actions()[0]?.url).toBe('https://cal.com/glover');
    await fixture.componentInstance.close();

    expect(draftStore.save).toHaveBeenCalledWith(jasmine.objectContaining({
      key: 'board:board-draft',
      createdAtlasId: 'partially-created-atlas',
      name: 'Colonel John Glover',
      personalVoiceId: 'voice-1',
      voiceChoice: 'personal',
      actions: [jasmine.objectContaining({ kind: 'schedule', url: 'https://cal.com/glover' })],
    }));
  });

  it('clears a card subtitle without writing to the shared avatar profile', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('editingCard', {
      id: 'card-1', title: 'George Washington', subtitle: 'First president', imageUrl: '', placement: 'keep',
      conversation: { version: 1, provider: 'atlas', atlasId: 'george', openingMessage: 'Hello!' },
    });
    const saved = jasmine.createSpy('saved');
    fixture.componentInstance.saved.subscribe(saved);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    const field: HTMLInputElement = fixture.nativeElement.querySelector('#talking-card-subtitle');
    expect(field.value).toBe('First president');
    field.value = '';
    field.dispatchEvent(new Event('input'));
    await fixture.componentInstance.save();
    expect(saved).toHaveBeenCalledWith(jasmine.objectContaining({ cardId: 'card-1', subtitle: '' }));
    expect(atlasService.updateChatGuideConfig).not.toHaveBeenCalled();
    expect(atlasService.updateAtlas).not.toHaveBeenCalled();
    expect(atlasService.updatePersonaPrompt).not.toHaveBeenCalled();
  });

  it('edits the card presentation, shared persona, and conversation actions in one flow', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('boardId', 'board-edit');
    fixture.componentRef.setInput('editingCard', {
      id: 'card-1',
      title: 'George Washington',
      subtitle: 'Historical guide',
      imageUrl: 'https://example.com/george.png',
      placement: 'keep',
      conversation: {
        version: 1,
        provider: 'atlas',
        atlasId: 'george',
        openingMessage: 'Welcome to Mount Vernon.',
        ctaLabel: 'Talk to George',
        actions: [{
          id: 'schedule-1',
          kind: 'schedule',
          label: 'Book a tour',
          url: 'https://cal.com/mount-vernon',
          description: 'Choose a time for a private tour.',
        }],
      },
    });
    let emitted: unknown;
    fixture.componentInstance.saved.subscribe((value) => { emitted = value; });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Edit Talking Card');
    expect(fixture.componentInstance.name()).toBe('George Washington');
    expect(talkingCardKnowledgeService.listOwnedAtlasDocuments).toHaveBeenCalledOnceWith('george');

    fixture.componentInstance.name.set('George at Mount Vernon');
    fixture.componentInstance.role.set('First president');
    fixture.componentInstance.personaPrompt.set('Answer as George Washington and cite the supplied documents.');
    fixture.componentInstance.updateAction(0, 'label', 'Schedule a private tour');
    fixture.componentInstance.addAction('link');
    fixture.componentInstance.updateAction(1, 'label', 'View the property guide');
    fixture.componentInstance.updateAction(1, 'url', 'https://example.com/property-guide');

    await fixture.componentInstance.save();

    expect(atlasService.updatePersonaPrompt).toHaveBeenCalledWith(
      'george',
      'Answer as George Washington and cite the supplied documents.',
    );
    expect(atlasService.updateChatGuideConfig).toHaveBeenCalledWith('george', jasmine.objectContaining({
      name: 'George at Mount Vernon', label: 'Historical guide',
    }));
    expect(atlasService.updateAtlas).not.toHaveBeenCalled();
    expect(emitted).toEqual(jasmine.objectContaining({
      cardId: 'card-1',
      atlasId: 'george',
      title: 'George at Mount Vernon',
      subtitle: 'First president',
      placement: 'keep',
      actions: [
        jasmine.objectContaining({ kind: 'schedule', label: 'Schedule a private tour' }),
        jasmine.objectContaining({ kind: 'link', url: 'https://example.com/property-guide' }),
      ],
    }));
  });

  it('keeps a public library avatar locked while allowing card-only presentation and actions', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('editingCard', {
      id: 'card-public',
      title: 'Colonel John Glover',
      subtitle: 'Marblehead commander',
      imageUrl: '',
      placement: 'keep',
      conversation: {
        version: 1,
        provider: 'atlas',
        atlasId: publicGlover.id,
        openingMessage: 'How can I help?',
        ctaLabel: 'Talk to Glover',
      },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.componentInstance.setEditorSection('knowledge');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('avatar creator manages its system prompt and knowledge');
    expect(talkingCardKnowledgeService.listOwnedAtlasDocuments).not.toHaveBeenCalled();

    await fixture.componentInstance.save();

    expect(atlasService.updatePersonaPrompt).not.toHaveBeenCalled();
    expect(atlasService.updateChatGuideConfig).not.toHaveBeenCalled();
  });

  it('presents the full avatar deep editor when editing a Talking Card', async () => {
    const fixture = TestBed.createComponent(TalkingCardEditorComponent);
    fixture.componentRef.setInput('editingCard', {
      id: 'listing-guide-card',
      title: 'Jenny Morgan',
      subtitle: 'North Star Realty · Listing agent',
      imageUrl: 'https://example.com/jenny.jpg',
      placement: 'keep',
      conversation: {
        version: 1,
        provider: 'atlas',
        atlasId: 'george',
        openingMessage: 'Ask me about this home.',
        ctaLabel: 'Ask Jenny',
      },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Edit Talking Card & avatar');
    expect(fixture.nativeElement.textContent).toContain('Deep-edit the card, avatar prompt, documents, voice, and visitor actions.');
    const tabs = Array.from(fixture.nativeElement.querySelectorAll('[role="tab"]'))
      .map((element: unknown) => (element as HTMLElement).textContent?.trim());
    expect(tabs).toEqual(['Card', 'Prompt & documents', 'Voice', 'Sponsorship', 'Actions']);

    fixture.componentInstance.setEditorSection('knowledge');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Avatar prompt & documents');
    expect(fixture.nativeElement.textContent).toContain('System prompt');
    expect(fixture.nativeElement.textContent).toContain('Knowledge documents');
    expect(talkingCardKnowledgeService.listOwnedAtlasDocuments).toHaveBeenCalledWith('george');
  });
});
