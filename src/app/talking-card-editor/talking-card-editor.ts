import { InterviewSetup } from '../interview/interview-setup';
import { CommunitySetup } from '../interview/community-setup';
import { communityDraft, type SummaryCardOption } from '../interview/community-draft';
import { INTERVIEW_DEFAULTS, interviewSettings, interviewWelcome, type InterviewSettings } from '../../../functions/src/interview-model';
import { AlterEgoDesignEditor } from '../alter-ego/alter-ego-design-editor';
import { transferSettings, type TalkingCardTransferSettings } from '../../../functions/src/talking-card-transfer-model';
import { ALTER_EGO_DEFAULTS, alterEgoSettings, effectiveAlterEgoDesign, type AlterEgoSettings } from '../../../functions/src/alter-ego-model';
import { NgTemplateOutlet } from '@angular/common';
import { normalizeSponsorship, resolveSponsorship, sponsorHttpsUrl, sponsorBannerEmail, sponsorBannerFileError, SPONSOR_BANNER_ACCEPT, type SponsorBanner, type Sponsorship, type SponsorshipChoice } from '../../../functions/src/talking-card-sponsorship';
import { afterNextRender, Component, computed, effect, ElementRef, HostListener, inject, Injector, input, OnDestroy, OnInit, output, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { BackdropDismissDirective } from '../backdrop-dismiss.directive';
import type { AtlasItem, AtlasSpeechVoiceConfig, DocumentItem } from '../atlas.models';
import { AtlasService, type AtlasSpeechAudioResponse } from '../atlas.service';
import { DocumentsService } from '../documents.service';
import {
  STACK_STUDIO_NARRATOR_VOICES,
  personalStackNarratorVoiceId,
  stackNarratorVoiceById,
  type StackNarratorVoice,
} from '../boards/stack-voice';
import {
  normalizeTalkingCardActions,
  normalizeTalkingCardActionUrl,
  type TalkingCardAction,
  type TalkingCardActionKind,
  type TalkingCardEditorResult,
  type TalkingCardEditorPrefill,
  type TalkingCardEditorValue,
} from '../boards/talking-card';
import { buildListingAgentPersonaPrompt } from '../boards/listing-talking-card';
import {
  personalVoiceFileValidationError,
  PersonalVoiceService,
  type PersonalVoice,
  type PersonalVoiceLibrary,
} from '../personal-voice.service';
import { TalkingCardDraftStore, type TalkingCardDraftRecord } from './talking-card-draft.store';
import { CES_DEMO_GREETING, CES_DEMO_NAME, CES_DEMO_PERSONA } from '../event-guide/event-guide-ces2027';
import { EventGuideSetup } from '../event-guide/event-guide-setup';
import { EventGuideService } from '../event-guide/event-guide.service';
import { EVENT_MAX_DAYS, eventDate, eventDates, eventHttpsUrl, eventSettings, eventText, type EventDataset, type EventGuideSettings } from '../../../functions/src/event-guide-model';
import { renderEventEmail } from '../../../functions/src/event-guide-email';
import { EVENT_EMAIL_TEMPLATE_MAX_BYTES, prepareEventEmailTemplate } from '../../../functions/src/event-email-template';
import { TalkingCardKnowledgeService } from './talking-card-knowledge.service';
import { StudioVoiceDesigner } from '../boards/studio-voice-designer';

type EditorMode = 'existing' | 'new';
type VoiceChoice = 'default' | 'catalog' | 'personal' | 'saved';
type EditorSection = 'card' | 'knowledge' | 'voice' | 'actions' | 'sponsorship';
type EventEditorIssue = { message: string; target: string; section?: EditorSection };
const SPONSOR_MESSAGE_PREFIX = 'Our conversation today has been generously supported by a grant from ';
const CES_EMAIL_BANNER_PATH = '/assets/event-guide/ces-2027-amy-email.jpg';
const CES_EMAIL_BANNER_URL = `https://www.livingwiki.com${CES_EMAIL_BANNER_PATH}`;
const LOCAL_EMAIL_BANNER_PREVIEW = 'https://example.invalid/email-banner.jpg';

function defaultSponsorMessage(name: string): string {
  const sponsor = name.trim();
  return sponsor ? `${SPONSOR_MESSAGE_PREFIX}${sponsor}${/[.!?]$/.test(sponsor) ? '' : '.'}` : SPONSOR_MESSAGE_PREFIX;
}

function completeSponsorMessage(message: string): boolean {
  return !!message.trim() && message.trim() !== SPONSOR_MESSAGE_PREFIX.trim();
}

@Component({
  selector: 'app-talking-card-editor',
  imports: [FormsModule, BackdropDismissDirective, NgTemplateOutlet, EventGuideSetup, StudioVoiceDesigner, AlterEgoDesignEditor, InterviewSetup, CommunitySetup],
  templateUrl: './talking-card-editor.html',
  styleUrl: './talking-card-editor.css',
})
export class TalkingCardEditorComponent implements OnDestroy, OnInit {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly voiceDesigner = viewChild(StudioVoiceDesigner);
  readonly templateText = {
    message1: $localize`Edit Talking Card & avatar`,
    message2: $localize`Create your property guide`,
    message3: $localize`Add a Talking Card`,
    message4: $localize`Deep-edit the card, avatar prompt, documents, voice, and visitor actions.`,
    message5: $localize`Visitors can ask about this home, hear from you, and contact you when they’re ready.`,
    message7: $localize`Replace profile photo`,
    message8: $localize`Add profile photo`,
    message9: $localize`Your voice`,
    message10: $localize`Selected`,
    message11: $localize`Stop`,
    message12: $localize`Preview`,
    message13: $localize`Done`,
    message14: $localize`Change`,
    message15: $localize`Replace portrait`,
    message16: $localize`Add portrait`,
    message17: $localize`Public library`,
    message18: $localize`Conversational guide`,
    message19: $localize`adding the card`,
    message20: $localize`Loading…`,
    message21: $localize`Create my voice`,
    message22: $localize`Add voice`,
    message23: $localize`Upgrade`,
    message24: $localize`Deleting…`,
    message25: $localize`Delete`,
    message26: $localize`Replace this voice`,
    message27: $localize`Create a voice`,
    message28: $localize`Stop recording`,
    message29: $localize`Record my voice`,
    message30: $localize`Uploading… `,
    message31: $localize`Creating your voice…`,
    message32: $localize`Create this voice`,
    message33: $localize` matching voices`,
    message34: $localize`All `,
    message35: $localize` voices`,
    message36: $localize`Changing the voice updates this avatar anywhere it speaks.`,
    message37: $localize`This voice will be saved to the new avatar and used in live conversations.`,
    message38: $localize`Scheduling`,
    message39: $localize`Additional link`,
    message40: $localize`Shown prominently in recap emails.`,
    message41: $localize`Shown with the Talking Card actions.`,
    message42: $localize`Saving…`,
    message43: $localize`Save changes`,
    message44: $localize`Create my Talking Card`,
    message45: $localize`Add Talking Card`,
    message46: $localize`saving`,
    message47: $localize` profile photo`,
    message48: $localize`Remove `,
    message49: $localize`Stop default voice preview`,
    message50: $localize`Preview default voice`,
    message51: $localize`Stop saved voice preview`,
    message52: $localize`Preview saved voice`,
    message53: $localize`Search `,
    message54: $localize` voices by name, accent, or style…`,
    message55: $localize`Stop `,
    message56: $localize` preview`,
    message57: $localize`Preview `,
    message58: $localize`Choose a time to continue the conversation.`,
    message59: $localize`Optional context for visitors`,
  };
  private readonly atlasService = inject(AtlasService);
  private readonly eventGuide = inject(EventGuideService);
  private readonly documentsService = inject(DocumentsService);
  private readonly talkingCardKnowledgeService = inject(TalkingCardKnowledgeService);
  private readonly draftStore = inject(TalkingCardDraftStore);
  private readonly personalVoiceService = inject(PersonalVoiceService);
  private readonly router = inject(Router);
  private readonly createdAtlasId = signal('');
  private previewAudio: HTMLAudioElement | null = null;
  private previewRun = 0;
  private imageProcessingRun = 0;
  private readonly previewUrlCache = new Map<string, string>();
  private draftSaveChain = Promise.resolve();
  private publicAvatarLoadPromise: Promise<void> | null = null;
  private personalVoiceRecorder: MediaRecorder | null = null;
  private personalVoiceRecordingStream: MediaStream | null = null;
  private personalVoiceRecordingChunks: Blob[] = [];
  private personalVoiceRecordingStartedAt = 0;
  private personalVoiceRecordingTimer: ReturnType<typeof setInterval> | null = null;
  private discardPersonalVoiceRecording = false;
  private voiceSelectionTouched = false;
  private realEstatePromptBase = '';
  private sponsorNameFromMessage = false;

  readonly boardId = input('');
  readonly boardTitle = input($localize`Board`);
  readonly boardVisibility = input<'private' | 'public' | 'unlisted'>('private');
  readonly editingCard = input<TalkingCardEditorValue | null>(null);
  readonly prefill = input<TalkingCardEditorPrefill | null>(null);
  readonly closed = output<void>();
  readonly saved = output<TalkingCardEditorResult>();

  readonly mode = signal<EditorMode>('existing');
  readonly editorSection = signal<EditorSection>('card');
  readonly selectedAtlasId = signal('');
  readonly avatarSearch = signal('');
  readonly name = signal('');
  readonly role = signal('');
  readonly boardSponsorship = input<Sponsorship | null>(null);
  protected readonly sponsorExpanded = signal(false);
  readonly sponsorMode = signal<'custom' | 'off'>('off');
  readonly sponsorName = signal('');
  readonly sponsorMessage = signal(SPONSOR_MESSAGE_PREFIX);
  readonly sponsorPreviewError = signal('');
  readonly sponsorBanner = signal<Omit<SponsorBanner, 'url'> | null>(null);
  readonly sponsorUrl = signal('');
  readonly sponsorBannerBusy = signal(false);
  readonly sponsorBannerAccept = SPONSOR_BANNER_ACCEPT;
  readonly sponsorBannerError = signal('');
  readonly sponsorUrlValid = computed(() => !this.sponsorBanner() || !!sponsorHttpsUrl(this.sponsorUrl()));
  readonly sponsorFooterPreview = computed(() => {
    const sponsor = this.effectiveSponsor();
    if (!sponsor?.banner) return null;
    const banner = sponsorBannerEmail(sponsor);
    const previewHtml = banner.html.replace(/href="[^"]*"/g, 'aria-disabled="true" tabindex="-1"');
    return this.sanitizer.bypassSecurityTrustHtml(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"></head><body style="margin:0;background:#fff;font:14px Arial,sans-serif;color:#526057"><p style="margin:20px 16px 0">The Living Wiki Team</p>${previewHtml}</body></html>`);
  });
  readonly sponsorChoice = computed<SponsorshipChoice>(() => this.sponsorMode() === 'custom'
    ? { mode: 'custom', name: this.sponsorName().trim(), message: this.sponsorMessage().trim(),
      ...(this.sponsorBanner() && sponsorHttpsUrl(this.sponsorUrl()) ? { banner: { ...this.sponsorBanner()!, url: sponsorHttpsUrl(this.sponsorUrl())! } } : {}) } : { mode: 'off' });
  readonly effectiveSponsor = computed(() => this.sponsorMode() === 'custom' && completeSponsorMessage(this.sponsorMessage())
    ? normalizeSponsorship(this.sponsorChoice()) : null);
  readonly sponsorValid = computed(() => this.sponsorMode() === 'off' || (!!this.effectiveSponsor() && this.sponsorUrlValid() && !this.sponsorBannerBusy()));

  async onSponsorBannerSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.sponsorBannerBusy() || this.saving()) return;
    this.sponsorBannerError.set('');
    const validationError = sponsorBannerFileError(file);
    if (validationError) {
      this.sponsorBannerError.set(validationError);
      return;
    }
    this.sponsorBannerBusy.set(true);
    try {
      const banner = await this.atlasService.uploadSponsorBanner(this.boardId(), file);
      this.sponsorBanner.set(banner);
      await this.persistDraftNow();
    } catch (error) {
      this.sponsorBannerError.set(error instanceof Error ? error.message : 'The banner could not be uploaded. Try again.');
    } finally { this.sponsorBannerBusy.set(false); }
  }

  removeSponsorBanner(): void {
    if (this.sponsorBannerBusy() || this.saving()) return;
    this.sponsorBanner.set(null); this.sponsorUrl.set(''); this.sponsorBannerError.set('');
  }
  readonly personaRuntimeWarning = computed(() => this.personaPrompt().length > 7600);
  readonly personaPrompt = signal('');
  readonly openingMessage = signal($localize`Hi! I’m here to help. What would you like to know?`);
  readonly ctaLabel = signal($localize`Talk to me`);
  readonly placement = signal<'start' | 'end' | 'keep'>('end');
  readonly catalogVoiceId = signal('');
  readonly personalVoiceId = signal('');
  readonly voiceChoice = signal<VoiceChoice>('default');
  readonly voiceSearch = signal('');
  readonly voiceConfigLoading = signal(false);
  readonly voicePreviewLoadingKey = signal<string | null>(null);
  readonly voicePreviewPlayingKey = signal<string | null>(null);
  readonly voiceErrorMessage = signal<string | null>(null);
  readonly initialVoiceConfig = signal<AtlasSpeechVoiceConfig | null>(null);
  readonly personalVoices = signal<PersonalVoice[]>([]);
  readonly personalVoiceDefaultId = signal<string | null>(null);
  readonly personalVoiceLimit = signal<number | null>(1);
  readonly personalVoiceCanAdd = signal(true);
  readonly personalVoicePaid = signal(false);
  readonly personalVoiceAdmin = signal(false);
  readonly personalVoiceLoading = signal(false);
  readonly personalVoiceSetupOpen = signal(false);
  readonly personalVoiceSetupVoiceId = signal<string | null>(null);
  readonly personalVoiceName = signal('My voice');
  readonly personalVoiceFile = signal<File | null>(null);
  readonly personalVoiceDurationSeconds = signal(0);
  readonly personalVoiceRecording = signal(false);
  readonly personalVoiceRecordingSeconds = signal(0);
  readonly personalVoiceOwnVoiceConfirmed = signal(false);
  readonly personalVoiceConsentConfirmed = signal(false);
  readonly personalVoiceCreating = signal(false);
  readonly personalVoiceUploadProgress = signal<number | null>(null);
  readonly personalVoiceDeletingId = signal<string | null>(null);
  readonly publishAvatar = signal(false);
  readonly imageFile = signal<File | null>(null);
  readonly imagePreviewUrl = signal('');
  readonly imageProcessing = signal(false);
  readonly uploadedImageUrl = signal('');
  readonly documentFiles = signal<File[]>([]);
  readonly existingDocuments = signal<DocumentItem[]>([]);
  readonly documentsLoading = signal(false);
  readonly documentDeletingId = signal<string | null>(null);
  readonly transferDraft = signal<TalkingCardTransferSettings>(transferSettings(null));
  readonly transferTopicsText=signal('');
  readonly transferAliasesText=signal('');
  private restoreTransferDraft(value:unknown):void {const d=transferSettings(value);this.transferDraft.set(d);this.transferTopicsText.set(d.topics.join(', '));this.transferAliasesText.set(d.aliases.join(', '));}
  setTransferEnabled(value:boolean):void {this.transferDraft.update(d=>({...d,enabled:value}));}
  setTransferRecommendation(value:string):void {this.transferDraft.update(d=>({...d,recommendFor:value.slice(0,320)}));}
  updateTransferList(field:'topics'|'aliases',text:string):void {(field==='topics'?this.transferTopicsText:this.transferAliasesText).set(text);this.transferDraft.update(d=>transferSettings({...d,[field]:text.split(',')}));}
  readonly actions = signal<TalkingCardAction[]>([]);
  readonly actionValidationMessage = signal<string | null>(null);
  readonly saving = signal(false);
  readonly saveStage = signal('');
  readonly errorMessage = signal<string | null>(null);
  readonly publicAtlases = signal<AtlasItem[]>([]);
  readonly publicAtlasesLoading = signal(false);
  readonly publicAtlasesLoaded = signal(false);
  readonly draftReady = signal(false);
  readonly draftStatus = signal<'restored' | 'saved' | null>(null);
  private readonly editorDialog = viewChild.required<ElementRef<HTMLDialogElement>>('editorDialog');
  private readonly designEditor = viewChild(AlterEgoDesignEditor);
  readonly summaryCards = input<readonly SummaryCardOption[] | null>([]);
  readonly community = signal(communityDraft());
  readonly interviewStep = signal<'questions' | 'avatar'>('questions');
  readonly interviewWizard = signal(false);
  private readonly interviewSetup = viewChild(InterviewSetup);
  readonly interviewQuestionsValid = computed(() => !this.interviewWizard() && !!interviewSettings(this.interviewDraft()));
  readonly interviewDraft = signal<InterviewSettings>(structuredClone(INTERVIEW_DEFAULTS));
  readonly isCommunitySummary = computed(() => !!this.editingCard()?.conversation.communitySummary);
  readonly isInterviewSetup = computed(() => this.prefill()?.experience === 'interview' || !!this.editingCard()?.conversation.interview);
  readonly alterEgoDraft = signal<AlterEgoSettings>(structuredClone(ALTER_EGO_DEFAULTS));
  protected readonly souvenirDesign = computed(() => effectiveAlterEgoDesign(this.alterEgoDraft()));
  protected readonly incompleteDesign = computed(() => {
    const design = this.souvenirDesign();
    return !!this.designEditor()?.referenceError() || (!this.alterEgoDraft().portraitStyle.trim() && !design.reference);
  });
  protected readonly incompleteCharacterQuestions = computed(() => this.alterEgoDraft().questions.some(q => !q.text.trim() || !q.trait.trim()));
  readonly isAlterEgoSetup = computed(() => this.prefill()?.experience === 'alter-ego' || !!this.editingCard()?.conversation.alterEgo);
  updateAlterEgo(field: 'title'|'world'|'portraitStyle', value: string): void { this.alterEgoDraft.update(d => ({...d,[field]:value})); }
  updateAlterEgoQuestion(index: number, field: 'text'|'trait', value: string): void { this.alterEgoDraft.update(d=>({...d,questions:d.questions.map((q,i)=>i===index?{...q,[field]:value}:q)})); }
  moveAlterEgoQuestion(index: number, delta: number): void { this.alterEgoDraft.update(d=>{const questions=[...d.questions];const next=index+delta;if(next<0||next>=questions.length)return d;[questions[index],questions[next]]=[questions[next],questions[index]];return {...d,questions};}); }
  addAlterEgoQuestion(): void { if(this.alterEgoDraft().questions.length<8)this.alterEgoDraft.update(d=>({...d,questions:[...d.questions,{id:crypto.randomUUID(),text:'',trait:''}]})); }
  removeAlterEgoQuestion(index: number): void { if(this.alterEgoDraft().questions.length>3)this.alterEgoDraft.update(d=>({...d,questions:d.questions.filter((_,i)=>i!==index)})); }
  readonly isEventSetup = computed(() => this.prefill()?.experience === 'event' || !!this.editingCard()?.conversation.event);
  readonly eventSettingsDraft = signal<EventGuideSettings>({
    datasetId: '', name: '', startDate: '', endDate: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    informationUrl: '', privacyUrl: '', travelMinutes: 30,
  });
  readonly eventDatasetDraft = signal<Partial<EventDataset>>({});
  readonly eventImporting = signal(false);
  readonly eventReviewing = signal(false);
  readonly eventStep = signal<'event' | 'avatar'>('event');
  readonly eventEmailBannerFile = signal<File | null>(null);
  readonly eventEmailBannerObjectUrl = signal('');
  readonly eventEmailImageBusy = signal(false);
  readonly eventEmailImageError = signal('');
  readonly eventEmailTemplateBusy = signal(false);
  readonly eventEmailTemplateError = signal('');
  readonly eventEmailPreviewOpen = signal(false);
  readonly eventEmailTheme = computed(() => this.eventSettingsDraft().emailDesign?.theme || 'default');
  readonly eventEmailTemplateName = computed(() => {
    const design = this.eventSettingsDraft().emailDesign;
    return design?.theme === 'custom' ? design.filename : '';
  });
  readonly eventEmailTemplateSlot = '<!-- livingwiki:recap -->';
  readonly eventEmailBannerPreview = computed(() => {
    const design = this.eventSettingsDraft().emailDesign;
    const url = design?.theme === 'spotlight' ? design.bannerUrl : '';
    return this.eventEmailBannerObjectUrl() || (url === CES_EMAIL_BANNER_URL ? CES_EMAIL_BANNER_PATH : url || '');
  });
  readonly eventEmailPreview = computed(() => {
    if (!this.eventEmailPreviewOpen()) return null;
    const settings = this.eventSettingsDraft();
    const banner = this.eventEmailBannerPreview();
    const { html } = renderEventEmail({
      ...settings,
      name: settings.name || 'Sample event',
      emailDesign: settings.emailDesign?.theme === 'spotlight'
        ? { ...settings.emailDesign, bannerUrl: banner ? LOCAL_EMAIL_BANNER_PREVIEW : undefined } : settings.emailDesign,
    }, { days: [{
      date: eventDate(settings.startDate) || '2027-01-05', attending: true, alternatives: [],
      items: [{ start: 540, end: 600, title: 'Opening keynote', location: 'Main hall', note: '', url: '', kind: 'Keynote' }],
    }] }, 'en', this.effectiveSponsor(), [
      { role: 'user', text: 'What should I see first?' },
      { role: 'assistant', text: 'Start with the opening keynote.' },
    ], 'https://livingwiki.com/event-itinerary', source => source, {
      avatarName: this.selectedAtlas()?.chat_guide?.name || this.selectedAtlas()?.name || this.name(),
      returnUrl: 'https://livingwiki.com/boards/preview?voiceCard=preview&lang=en',
    });
    // The renderer escapes data. Only replace the fixture with locally controlled image URLs.
    const local = banner.startsWith('blob:') || banner === CES_EMAIL_BANNER_PATH;
    const safeBanner = local ? banner : eventHttpsUrl(banner);
    const preview = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: blob: 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`);
    return this.sanitizer.bypassSecurityTrustHtml(settings.emailDesign?.theme === 'spotlight'
      ? preview.replace(LOCAL_EMAIL_BANNER_PREVIEW,
        () => safeBanner.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
      : preview);
  });

  setEventEmailTheme(spotlight: boolean): void {
    this.clearEventEmailBanner();
    this.eventEmailTemplateError.set('');
    this.eventSettingsDraft.update(({ emailDesign: _design, ...settings }) => ({
      ...settings, ...(spotlight ? { emailDesign: { theme: 'spotlight' as const } } : {}),
    }));
  }

  async onEventEmailTemplateSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.eventEmailTemplateBusy()) return;
    this.eventEmailTemplateError.set('');
    if (!/\.html?$/i.test(file.name) || !file.size || file.size > EVENT_EMAIL_TEMPLATE_MAX_BYTES) {
      this.eventEmailTemplateError.set($localize`Choose an HTML file up to 48 KB.`);
      return;
    }
    this.eventEmailTemplateBusy.set(true);
    try {
      const template = prepareEventEmailTemplate(await file.text());
      if (!template) {
        this.eventEmailTemplateError.set($localize`Use plain HTML with visible content. Replace template variables with the recap marker.`);
        return;
      }
      this.clearEventEmailBanner();
      this.eventSettingsDraft.update(settings => ({ ...settings, emailDesign: { theme: 'custom', template, filename: file.name.slice(0, 120) } }));
      this.eventEmailPreviewOpen.set(true);
    } catch {
      this.eventEmailTemplateError.set($localize`The HTML template could not be read.`);
    } finally {
      this.eventEmailTemplateBusy.set(false);
    }
  }

  toggleEventEmailPreview(): void {
    this.eventEmailPreviewOpen.update(open => !open);
  }

  showEventEmailDesign(): void {
    this.focusEventField('event-email-design-title');
  }

  useCesEmailBanner(): void {
    this.clearEventEmailBanner();
    this.eventSettingsDraft.update(settings => ({ ...settings, emailDesign: { theme: 'spotlight', bannerUrl: CES_EMAIL_BANNER_URL } }));
  }

  clearEventEmailBanner(): void {
    this.eventEmailBannerFile.set(null);
    this.setEventEmailBannerObjectUrl('');
    this.eventEmailImageError.set('');
    this.eventSettingsDraft.update(settings => settings.emailDesign?.theme === 'spotlight' && settings.emailDesign.bannerUrl
      ? { ...settings, emailDesign: { theme: 'spotlight' } } : settings);
  }

  async onEventEmailBannerSelected(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.eventEmailImageBusy()) return;
    this.eventEmailImageError.set('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      this.eventEmailImageError.set($localize`Choose a JPG, PNG, or WebP image up to 10 MB.`);
      return;
    }
    this.eventEmailImageBusy.set(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const canvas = document.createElement('canvas');
        const size = this.scaledImageDimensions(bitmap.width, bitmap.height, 1200);
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error();
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.8));
        if (!blob || blob.type !== 'image/jpeg') throw new Error();
        const banner = new File([blob], 'event-email.jpg', { type: blob.type });
        this.clearEventEmailBanner();
        this.eventEmailBannerFile.set(banner);
        this.setEventEmailBannerObjectUrl(URL.createObjectURL(banner));
      } finally { bitmap.close(); }
    } catch {
      this.eventEmailImageError.set($localize`This image could not be prepared. Try a different image.`);
    } finally { this.eventEmailImageBusy.set(false); }
  }

  private setEventEmailBannerObjectUrl(url: string): void {
    const previous = this.eventEmailBannerObjectUrl();
    if (previous) URL.revokeObjectURL(previous);
    this.eventEmailBannerObjectUrl.set(url);
  }

  private readonly eventSetupAttempted = signal(false);
  protected readonly visibleEventIssue = computed(() => this.eventSetupAttempted() || this.isEditing() ? this.eventSetupIssue() : null);

  showEventStep(step: 'event' | 'avatar'): void {
    if (this.saving() || this.eventImporting()) return;
    if (step === 'avatar') this.eventSetupAttempted.set(true);
    const issue = this.eventSetupIssue();
    if (step === 'avatar' && issue) {
      this.errorMessage.set(null);
      this.revealEventIssue('event', issue);
      return;
    }
    if (step === 'event') this.stopVoicePreview();
    this.eventStep.set(step);
    this.focusEventField(step === 'event' ? 'event-guide-setup-heading' : 'event-avatar-heading');
  }
  readonly eventEditorTitle = computed(() => this.isEditing() ? $localize`Edit Event Talking Card` : $localize`Add Event Talking Card`);

  async loadCesEventDemo(): Promise<void> {
    if (this.eventImporting() || this.saving() || this.isEditing() || this.createdAtlasId()) return;
    this.eventImporting.set(true);
    this.errorMessage.set(null);
    try {
      const dataset = await this.eventGuide.demo(this.boardId());
      this.setMode('new');
      this.name.set('Amy');
      this.role.set($localize`CES 2027 demo concierge`);
      this.personaPrompt.set(CES_DEMO_PERSONA);
      this.openingMessage.set(CES_DEMO_GREETING);
      this.ctaLabel.set($localize`Talk to Amy`);
      this.eventSettingsDraft.set({
        datasetId: '', name: CES_DEMO_NAME, startDate: '2027-01-05', endDate: '2027-01-09', timeZone: 'America/Los_Angeles',
        informationUrl: 'https://www.ces.tech/schedule/', privacyUrl: '', travelMinutes: 30,
      });
      this.eventDatasetDraft.set(dataset);
    } catch (error) {
      this.errorMessage.set(this.saveErrorMessage(error));
    } finally {
      this.eventImporting.set(false);
    }
  }
  readonly eventSetupIssue = computed<EventEditorIssue | null>(() => {
    const settings = this.eventSettingsDraft();
    const sessions = this.eventDatasetDraft().sessions;
    if (this.eventReviewing()) return { message: $localize`Save your entry or finish reviewing the import.`, target: 'event-unfinished-entry' };
    if (!eventText(settings.name, 120)) return { message: $localize`Enter the event name.`, target: 'event-name' };
    if (!(sessions?.length ?? settings.datasetId)) return { message: $localize`Upload a schedule or add a session.`, target: 'event-schedule-upload' };
    if (!eventDate(settings.startDate)) return { message: $localize`Choose the first program day.`, target: 'event-start-date' };
    if (!eventDate(settings.endDate)) return { message: $localize`Choose the last program day.`, target: 'event-end-date' };
    if (settings.endDate < settings.startDate) return { message: $localize`The last program day must be on or after the first.`, target: 'event-end-date' };
    if (!eventDates(settings.startDate, settings.endDate).length) {
      return { message: $localize`The program can span up to ${EVENT_MAX_DAYS}:MAX_DAYS: days.`, target: 'event-end-date' };
    }
    try {
      const timeZone = eventText(settings.timeZone, 80);
      if (!timeZone) throw new Error();
      new Intl.DateTimeFormat('en', { timeZone });
    } catch {
      return { message: $localize`Enter a time zone like America/Los_Angeles.`, target: 'event-time-zone' };
    }
    if (settings.informationUrl && !eventHttpsUrl(settings.informationUrl)) {
      return { message: $localize`Enter an official event link starting with https:// or leave it blank.`, target: 'event-information-url' };
    }
    if (settings.privacyUrl && !eventHttpsUrl(settings.privacyUrl)) {
      return { message: $localize`Enter a privacy notice link starting with https:// or leave it blank.`, target: 'event-privacy-url' };
    }
    const travelMinutes = Number(settings.travelMinutes ?? 30);
    if (!Number.isInteger(travelMinutes) || travelMinutes < 5 || travelMinutes > 120) {
      return { message: $localize`Enter a whole number from 5 to 120 for travel minutes.`, target: 'event-travel-minutes' };
    }
    if (!eventSettings({ ...settings, datasetId: settings.datasetId || '0'.repeat(64) })) {
      return { message: $localize`Upload a schedule or add a session.`, target: 'event-schedule-upload' };
    }
    const outside = sessions?.find(session => session.date < settings.startDate || session.date > settings.endDate);
    if (outside) {
      return { message: $localize`Include the session on ${outside.date}:SESSION_DATE: in the program dates.`, target: outside.date < settings.startDate ? 'event-start-date' : 'event-end-date' };
    }
    const invalidHours = this.eventDatasetDraft().floorHours?.find(entry => entry.start >= entry.end && !(entry.start === 0 && entry.end === 0));
    if (invalidHours) {
      return { message: $localize`Closing time must be after opening time.`, target: `event-floor-close-${invalidHours.date}` };
    }
    return null;
  });

  readonly eventAvatarIssues = computed(() => {
    const issues: EventEditorIssue[] = [];
    if (this.mode() === 'existing' && !this.selectedAtlas()) {
      issues.push(this.isEditing()
        ? { message: $localize`The Talking Card could not be loaded for editing.`, target: 'event-avatar-heading' }
        : { message: $localize`Select an avatar or choose “Create a new avatar”.`, target: 'talking-avatar-search' });
    }
    if ((this.isEditing() || this.mode() === 'new') && !this.name().trim()) {
      issues.push({ message: $localize`Enter the avatar’s name.`, target: 'event-avatar-name', section: 'card' });
    }
    if (this.mode() === 'new' && !this.personaPrompt().trim()) {
      issues.push({ message: $localize`Add instructions for how the avatar should speak and answer questions.`, target: 'event-avatar-prompt' });
    }
    if (!this.openingMessage().trim()) {
      issues.push({ message: $localize`Enter an opening message.`, target: 'event-opening-message', section: 'card' });
    }
    this.actions().forEach((action, index) => {
      if (!action.label.trim()) issues.push({ message: $localize`Give each action a button label.`, target: `event-action-label-${index}`, section: 'actions' });
      if (!normalizeTalkingCardActionUrl(action.url)) issues.push({ message: $localize`Each action needs a secure public HTTPS link.`, target: `event-action-link-${index}`, section: 'actions' });
    });
    if (!this.sponsorValid()) {
      const message = $localize`Complete the sponsor’s name and message or choose Off.`;
      const name = this.sponsorName().trim();
      if (!name || name.length > 120) issues.push({ message, target: 'talking-sponsor-name', section: 'sponsorship' });
      if (!completeSponsorMessage(this.sponsorMessage()) || this.sponsorMessage().trim().length > 500) {
        issues.push({ message, target: 'talking-sponsor-message', section: 'sponsorship' });
      }
      if (!this.sponsorUrlValid()) issues.push({ message: 'Enter a secure public HTTPS link for the sponsor banner.', target: 'talking-sponsor-url', section: 'sponsorship' });
    }
    return issues;
  });
  readonly eventAvatarIssue = computed(() => this.eventAvatarIssues()[0] ?? null);
  readonly eventAvatarErrors = computed(() => this.isEventSetup()
    ? Object.fromEntries(this.eventAvatarIssues().map(({ target, message }) => [target, message]))
    : {});

  showEventSponsorship(): void {
    if (this.isEditing()) this.setEditorSection('sponsorship');
    this.focusEventField(this.eventAvatarIssues().find(issue => issue.section === 'sponsorship')?.target || 'sponsor-settings-title');
  }

  readonly eventBusyMessage = computed(() => {
    if (this.sponsorBannerBusy()) return 'Uploading sponsor banner…';
    if (this.eventImporting()) return $localize`Reading event records…`;
    if (!this.draftReady() || this.voiceConfigLoading()) return $localize`Loading…`;
    if (this.imageProcessing()) return $localize`Preparing your profile photo…`;
    if (this.eventEmailImageBusy()) return $localize`Preparing your email image…`;
    if (this.eventEmailTemplateBusy()) return $localize`Loading…`;
    if (this.personalVoiceCreating()) return $localize`Creating your voice…`;
    return '';
  });

  private revealEventIssue(step: 'event' | 'avatar', issue: EventEditorIssue): void {
    if (step === 'event') {
      this.eventSetupAttempted.set(true);
      this.stopVoicePreview();
    }
    this.eventStep.set(step);
    if (issue.section && this.isEditing()) this.setEditorSection(issue.section);
    this.focusEventField(issue.target);
  }

  private focusEventField(id: string): void {
    if (id.startsWith('talking-sponsor-') || id === 'sponsor-settings-title') this.sponsorExpanded.set(true);
    afterNextRender(() => {
      const target = this.host.nativeElement.querySelector<HTMLElement>(`#${id}`);
      if (!target) return;
      for (let parent = target.parentElement; parent && parent !== this.host.nativeElement; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      target.focus();
      target.scrollIntoView({ block: 'nearest' });
    }, { injector: this.injector });
  }

  readonly isEditing = computed(() => !!this.editingCard());
  readonly conversionLabel = computed(() => this.prefill()?.conversionCardId
    ? (this.isInterviewSetup() ? 'Convert to Interview Card' : 'Convert to Talking Card')
    : '');
  readonly isRealEstateSetup = computed(() => !this.isEditing() && this.prefill()?.experience === 'real-estate');
  readonly realEstateAdditionalGuidance = signal('');
  readonly realEstateVoiceOptionsOpen = signal(false);
  readonly realEstateScheduleUrl = computed(() => this.scheduleAction()?.url || '');

  readonly ownedAtlases = computed(() => this.atlasService.atlases()
    .filter((atlas) => this.atlasService.canAdminAtlas(atlas)));
  readonly availableAtlases = computed(() => {
    const byId = new Map<string, AtlasItem>();
    for (const atlas of [...this.ownedAtlases(), ...this.publicAtlases()]) byId.set(atlas.id, atlas);
    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name));
  });
  readonly selectedAtlas = computed<AtlasItem | null>(() =>
    this.availableAtlases().find((atlas) => atlas.id === this.selectedAtlasId()) ?? null,
  );
  readonly availableCatalogVoiceIds = signal<string[] | null>(null);
  readonly catalogVoicesLoading = signal(false);
  readonly catalogVoicesError = signal<string | null>(null);
  readonly availableCatalogVoices = computed(() => {
    const ids = new Set(this.availableCatalogVoiceIds() ?? []);
    return STACK_STUDIO_NARRATOR_VOICES.filter((voice) => ids.has(voice.id));
  });
  readonly catalogVoiceCount = computed(() => this.availableCatalogVoices().length);
  readonly selectedCatalogVoiceUnavailable = computed(() => this.voiceChoice() === 'catalog'
    && this.availableCatalogVoiceIds() !== null
    && !this.availableCatalogVoiceIds()!.includes(this.catalogVoiceId()));
  readonly selectedCatalogVoice = computed(() => stackNarratorVoiceById(this.catalogVoiceId()));
  readonly selectedPersonalVoice = computed(() =>
    this.personalVoices().find((voice) => voice.id === this.personalVoiceId()) ?? null,
  );
  readonly displayedVoices = computed(() => {
    const query = this.voiceSearch().trim().toLocaleLowerCase();
    if (!query) return this.availableCatalogVoices();
    const terms = query.split(/\s+/).filter(Boolean);
    return this.availableCatalogVoices().filter((voice) => {
      const searchable = [voice.name, voice.presentation, voice.accent, voice.style, voice.description]
        .join(' ')
        .toLocaleLowerCase();
      return terms.every((term) => searchable.includes(term));
    });
  });
  readonly savedVoiceLabel = computed(() => this.initialVoiceConfig()?.source === 'designed'
    ? this.initialVoiceConfig()?.name || $localize`Custom designed voice`
    : $localize`Current saved voice`);
  readonly filteredAvailableAtlases = computed(() => {
    const query = this.avatarSearch().trim().toLocaleLowerCase();
    if (!query) return this.selectedAtlas() ? [] : this.ownedAtlases().slice(0, 4);
    const terms = query.split(/\s+/).filter(Boolean);
    return this.availableAtlases()
      .filter((atlas) => {
        const searchable = [
          atlas.chat_guide?.name,
          atlas.chat_guide?.label,
          atlas.name,
          atlas.description,
          atlas.slug,
        ].filter(Boolean).join(' ').toLocaleLowerCase();
        return terms.every((term) => searchable.includes(term));
      })
      .slice(0, 12);
  });
  readonly publicBoard = computed(() => this.boardVisibility() === 'public');
  readonly canListAvatar = computed(() => {
    const atlas = this.mode() === 'new'
      ? this.availableAtlases().find((candidate) => candidate.id === this.createdAtlasId())
      : this.selectedAtlas();
    return atlas?.is_public !== true && (this.mode() === 'new' || (!!atlas && this.atlasService.isAtlasOwner(atlas)));
  });
  readonly selectedAtlasEditable = computed(() => {
    const atlas = this.selectedAtlas();
    return !!atlas && this.atlasService.canAdminAtlas(atlas);
  });
  readonly selectedAtlasOwned = computed(() => {
    const atlas = this.selectedAtlas();
    return !!atlas && this.atlasService.isAtlasOwner(atlas);
  });
  readonly scheduleAction = computed(() => this.actions().find((action) => action.kind === 'schedule') ?? null);
  readonly actionFormMessage = computed(() => {
    for (const action of this.actions()) {
      if (!action.label.trim()) return $localize`Give each action a button label.`;
      if (!normalizeTalkingCardActionUrl(action.url)) return $localize`Each action needs a secure public HTTPS link.`;
    }
    return null;
  });
  readonly canSave = computed(() => {
    if (this.isInterviewSetup() && !interviewSettings(this.interviewDraft())) return false;
    if (this.isAlterEgoSetup() && (!alterEgoSettings(this.alterEgoDraft()) || this.designEditor()?.savingBlocked())) return false;
    if (this.voiceChoice() === 'catalog' && (!this.availableCatalogVoiceIds()?.includes(this.catalogVoiceId()) || this.catalogVoicesLoading())) return false;
    if (this.isEventSetup()) {
      return !this.saving() && !this.eventBusyMessage() && !this.eventSetupIssue() && !this.eventAvatarIssue();
    }
    if (!this.draftReady()) return false;
    if (this.saving() || this.sponsorBannerBusy() || this.imageProcessing() || this.voiceConfigLoading() || this.personalVoiceCreating()) return false;
    if (!this.sponsorValid()) return false;
    if ((!this.isInterviewSetup() && !this.openingMessage().trim()) || !!this.actionFormMessage()) return false;
    if (this.isEditing() && !this.name().trim()) return false;
    if (this.mode() === 'existing') {
      return !!this.selectedAtlas();
    }
    return !!this.name().trim() && !!this.personaPrompt().trim();
  });

  constructor() {
    afterNextRender(() => this.editorDialog().nativeElement.showModal());
    effect((onCleanup) => {
      if (!this.draftReady()) return;
      const record = this.currentDraftRecord();
      if (!record) return;
      const timeout = setTimeout(() => {
        void this.queueDraftSave(record);
      }, 300);
      onCleanup(() => clearTimeout(timeout));
    });
  }

  async ngOnInit(): Promise<void> {
    if (this.isInterviewSetup()) this.community.set(communityDraft(this.summaryCards() || [], this.editingCard()?.id || ''));
    if (this.editingCard()) {
      const savedInterview = interviewSettings(this.editingCard()?.conversation.interview);
      if (savedInterview) this.interviewDraft.set(savedInterview);
      const savedAlterEgo = alterEgoSettings(this.editingCard()?.conversation.alterEgo);
      if (savedAlterEgo) this.alterEgoDraft.set(savedAlterEgo);
      const settings = this.editingCard()?.conversation.event;
      if (settings) this.eventSettingsDraft.set(settings);
      await this.initializeEditingCard();
    } else {
      this.applyPrefill();
      if (this.isRealEstateSetup() && this.prefill()?.preferredAtlasId?.trim()) {
        await this.initializePreferredRealEstateAtlas(this.prefill()!.preferredAtlasId!.trim());
      }
    }
    await Promise.all([this.restoreDraft(), this.loadPersonalVoices(), this.loadAvailableCatalogVoices()]);
    this.applyPreferredRealEstateVoice();
  }

  private applyPrefill(): void {
    const prefill = this.prefill();
    if (!prefill) return;
    if (prefill.name?.trim()) this.name.set(prefill.name.trim().slice(0, 120));
    if (prefill.role?.trim()) this.role.set(prefill.role.trim().slice(0, 240));
    if (prefill.personaPrompt?.trim()) this.personaPrompt.set(prefill.personaPrompt.trim().slice(0, 40_000));
    if (prefill.openingMessage?.trim()) this.openingMessage.set(prefill.openingMessage.trim().slice(0, 500));
    if (prefill.ctaLabel?.trim()) this.ctaLabel.set(prefill.ctaLabel.trim().slice(0, 48));
    const imageUrl = prefill.imageUrl?.trim();
    if (imageUrl) {
      // A photo just added to the basic form has no stored URL yet. Hand it
      // to the regular portrait uploader instead of truncating its data URL.
      const inline = /^data:image\/(jpeg|png|webp);base64,/i.exec(imageUrl);
      if (inline && prefill.conversionCardId) {
        try {
          const bytes = Uint8Array.from(atob(imageUrl.slice(inline[0].length)), ch => ch.charCodeAt(0));
          this.imageFile.set(new File([bytes], `portrait.${inline[1]}`, { type: `image/${inline[1]}` }));
          this.imagePreviewUrl.set(imageUrl);
        } catch { this.errorMessage.set('Choose a portrait to replace the unreadable card photo.'); }
      } else if (imageUrl.length <= 2000) {
        this.imagePreviewUrl.set(imageUrl);
        this.uploadedImageUrl.set(imageUrl);
      }
    }
    if (prefill.conversionCardId) {
      this.mode.set('new');
      this.placement.set('keep');
      return;
    }
    if (this.isEventSetup()) { this.mode.set('new'); return; }
    if (!this.isRealEstateSetup()) return;
    this.mode.set('new');
    this.placement.set('end');
    this.realEstatePromptBase = prefill.personaPrompt?.trim()
      || buildListingAgentPersonaPrompt(this.name(), this.realEstateAgency(this.role()));
    this.personaPrompt.set(this.realEstatePromptBase);
  }

  private async initializePreferredRealEstateAtlas(preferredAtlasId: string): Promise<void> {
    let atlas = this.availableAtlases().find((candidate) => candidate.id === preferredAtlasId) ?? null;
    if (!atlas) {
      atlas = await this.atlasService.getAccessibleAtlasById(preferredAtlasId);
      if (atlas && !this.availableAtlases().some((candidate) => candidate.id === atlas!.id)) {
        this.publicAtlases.update((items) => [...items, atlas!]);
      }
    }
    if (!atlas || !this.atlasService.canAdminAtlas(atlas)) return;
    const profileImageUrl = this.imagePreviewUrl();
    this.mode.set('existing');
    this.selectExistingAtlas(atlas.id);
    if (!this.imagePreviewUrl() && profileImageUrl) {
      this.imagePreviewUrl.set(profileImageUrl);
      this.uploadedImageUrl.set(profileImageUrl);
    }
    this.personaPrompt.set(this.realEstatePromptBase);
  }

  setMode(mode: EditorMode): void {
    if (this.isEditing()) return;
    if (this.mode() === mode) return;
    this.stopVoicePreview();
    this.mode.set(mode);
    this.publishAvatar.set(false);
    this.errorMessage.set(null);
    this.voiceErrorMessage.set(null);
    this.voiceSearch.set('');
    if (mode === 'new') {
      this.initialVoiceConfig.set(null);
      this.voiceChoice.set('default');
      this.catalogVoiceId.set('');
      this.personalVoiceId.set('');
    } else if (this.selectedAtlasId() && this.selectedAtlasEditable()) {
      void this.loadExistingVoiceConfig(this.selectedAtlasId());
    }
  }

  setEditorSection(section: EditorSection): void {
    this.stopVoicePreview();
    this.editorSection.set(section);
    this.errorMessage.set(null);
    this.actionValidationMessage.set(null);
  }

  addAction(kind: TalkingCardActionKind): void {
    if (this.actions().length >= 4 || (kind === 'schedule' && this.scheduleAction())) return;
    const id = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    this.actions.update((actions) => [...actions, {
      id,
      kind,
      label: kind === 'schedule' ? 'Schedule a meeting' : 'Open link',
      url: '',
      ...(kind === 'schedule' ? { description: $localize`Choose a time to continue the conversation.` } : {}),
    }]);
  }

  updateAction(index: number, key: 'label' | 'url' | 'description', value: string): void {
    this.actions.update((actions) => actions.map((action, actionIndex) =>
      actionIndex === index ? { ...action, [key]: value } : action));
    this.actionValidationMessage.set(null);
  }

  removeAction(index: number): void {
    this.actions.update((actions) => actions.filter((_action, actionIndex) => actionIndex !== index));
    this.actionValidationMessage.set(null);
  }

  testAction(action: TalkingCardAction): void {
    const url = normalizeTalkingCardActionUrl(action.url);
    if (!url) {
      this.actionValidationMessage.set($localize`Enter a secure public HTTPS link before testing it.`);
      return;
    }
    if (typeof window !== 'undefined') window.open(url, '_blank', 'noopener,noreferrer');
  }

  async deleteKnowledgeDocument(document: DocumentItem): Promise<void> {
    if (!this.selectedAtlasOwned() || this.documentDeletingId()) return;
    if (typeof window !== 'undefined' && !window.confirm(`Remove “${document.title || document.filename}” from this avatar’s knowledge?`)) return;
    this.documentDeletingId.set(document.id);
    this.errorMessage.set(null);
    try {
      await this.documentsService.deleteDocument(document.id);
      this.existingDocuments.update((documents) => documents.filter((item) => item.id !== document.id));
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : $localize`That knowledge document could not be removed.`);
    } finally {
      this.documentDeletingId.set(null);
    }
  }

  private async initializeEditingCard(): Promise<void> {
    const card = this.editingCard();
    if (!card) return;
    this.mode.set('existing');
    this.selectedAtlasId.set(card.conversation.atlasId);
    this.name.set(card.title);
    this.role.set(card.subtitle);
    this.imagePreviewUrl.set(card.imageUrl);
    this.restoreTransferDraft(card.conversation.transfer);
    this.openingMessage.set(card.conversation.openingMessage || $localize`Hi! I’m here to help. What would you like to know?`);
    this.ctaLabel.set(card.conversation.ctaLabel?.trim() || $localize`Talk to me`);
    this.actions.set(normalizeTalkingCardActions(card.conversation.actions));
    // Preserve an existing effective acknowledgement as an editable local setting.
    // Older cards may still refer to a shared default, but the editor never changes it.
    const sponsor = resolveSponsorship(this.boardSponsorship(), card.conversation.sponsorship);
    this.sponsorMode.set(sponsor ? 'custom' : 'off');
    if (sponsor) { this.sponsorName.set(sponsor.name); this.sponsorMessage.set(sponsor.message); this.sponsorBanner.set(sponsor.banner ?? null); this.sponsorUrl.set(sponsor.banner?.url ?? ''); }
    this.placement.set(card.placement);
    try {
      const atlas = await this.atlasService.getAccessibleAtlasById(card.conversation.atlasId);
      if (!atlas) throw new Error('The avatar connected to this Talking Card is unavailable.');
      if (!this.availableAtlases().some((candidate) => candidate.id === atlas.id)) {
        this.publicAtlases.update((items) => [...items, atlas]);
      }
      this.personaPrompt.set(atlas.persona_prompt ?? '');
      if (this.atlasService.canAdminAtlas(atlas)) await this.loadExistingVoiceConfig(atlas.id);
      if (!this.isCommunitySummary() && this.atlasService.isAtlasOwner(atlas)) await this.loadExistingDocuments(atlas.id);
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : $localize`The Talking Card could not be loaded for editing.`);
    }
  }

  private async loadExistingDocuments(atlasId: string): Promise<void> {
    this.documentsLoading.set(true);
    try {
      this.existingDocuments.set(await this.talkingCardKnowledgeService.listOwnedAtlasDocuments(atlasId));
    } catch (error) {
      this.errorMessage.set(error instanceof Error ? error.message : $localize`Knowledge documents could not be loaded.`);
    } finally {
      this.documentsLoading.set(false);
    }
  }

  protected navigateAvatarResults(event: KeyboardEvent): void {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const dialog = this.editorDialog().nativeElement;
    const options = Array.from(dialog.querySelectorAll<HTMLElement>('#talking-avatar-results [role="option"]'));
    if (!options.length) return;
    event.preventDefault();
    const index = options.indexOf(event.target as HTMLElement);
    const next = index + (event.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) dialog.querySelector<HTMLInputElement>('#talking-avatar-search')?.focus();
    else options[Math.min(next, options.length - 1)].focus();
  }

  onAvatarSearchChange(value: string): void {
    this.avatarSearch.set(value);
    if (value.trim()) void this.loadPublicAvatars();
  }

  async onImageSelected(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.errorMessage.set($localize`Choose an image file for the avatar.`);
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      this.errorMessage.set($localize`Avatar images must be under 10 MB.`);
      return;
    }
    const run = ++this.imageProcessingRun;
    this.imageProcessing.set(true);
    this.errorMessage.set(null);
    try {
      const optimized = await this.optimizeAvatarImage(file);
      if (run !== this.imageProcessingRun) return;
      const previous = this.imagePreviewUrl();
      if (previous.startsWith('blob:')) URL.revokeObjectURL(previous);
      this.imageFile.set(optimized);
      this.uploadedImageUrl.set('');
      this.imagePreviewUrl.set(URL.createObjectURL(optimized));
    } catch (error) {
      if (run !== this.imageProcessingRun) return;
      this.errorMessage.set(error instanceof Error && error.message.trim()
        ? error.message
        : $localize`That avatar image could not be prepared.`);
      (event.target as HTMLInputElement).value = '';
    } finally {
      if (run === this.imageProcessingRun) this.imageProcessing.set(false);
    }
  }

  onDocumentsSelected(event: Event): void {
    const files = Array.from((event.target as HTMLInputElement).files ?? []).slice(0, 10);
    this.documentFiles.set(files);
  }

  isEditableAtlas(atlas: AtlasItem): boolean {
    return this.atlasService.canAdminAtlas(atlas);
  }

  selectExistingAtlas(atlasId: string): void {
    this.stopVoicePreview();
    if (this.isEventSetup() && !this.isEditing()) {
      const preview = this.imagePreviewUrl();
      if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
      this.imageProcessingRun++;
      this.imageProcessing.set(false);
      this.imageFile.set(null);
      this.uploadedImageUrl.set('');
    }
    this.selectedAtlasId.set(atlasId);
    const atlas = this.availableAtlases().find((candidate) => candidate.id === atlasId);
    if (!atlas) return;
    // Keep the new-avatar form intact while comparing existing avatars for conversion.
    if (!this.conversionLabel()) {
      this.name.set(atlas.chat_guide?.name?.trim() || atlas.name);
      const description = atlas.description?.trim() || '';
      this.role.set(atlas.chat_guide?.label?.trim() || (description.length <= 240 ? description : ''));
      this.imagePreviewUrl.set(atlas.chat_guide?.image_url?.trim() || atlas.logo_url?.trim() || atlas.hero_url?.trim() || '');
    }
    this.publishAvatar.set(false);
    this.avatarSearch.set('');
    if (this.atlasService.canAdminAtlas(atlas)) {
      void this.loadExistingVoiceConfig(atlasId);
    } else {
      this.initialVoiceConfig.set(null);
      this.voiceChoice.set('default');
      this.catalogVoiceId.set('');
      this.personalVoiceId.set('');
      this.voiceConfigLoading.set(false);
    }
  }

  selectDefaultVoice(): void {
    this.voiceSelectionTouched = true;
    this.stopVoicePreview();
    this.voiceChoice.set('default');
    this.catalogVoiceId.set('');
    this.personalVoiceId.set('');
    this.voiceErrorMessage.set(null);
  }

  selectCatalogVoice(voice: StackNarratorVoice): void {
    if (!this.availableCatalogVoiceIds()?.includes(voice.id)) {
      this.voiceErrorMessage.set($localize`That voice is unavailable. Choose a voice from the available voices below.`);
      return;
    }
    this.voiceSelectionTouched = true;
    this.stopVoicePreview();
    this.voiceChoice.set('catalog');
    this.catalogVoiceId.set(voice.id);
    this.personalVoiceId.set('');
    this.voiceErrorMessage.set(null);
  }

  selectPersonalVoice(voice: PersonalVoice): void {
    this.voiceSelectionTouched = true;
    this.stopVoicePreview();
    this.voiceChoice.set('personal');
    this.personalVoiceId.set(voice.id);
    this.catalogVoiceId.set('');
    this.voiceErrorMessage.set(null);
  }

  keepSavedVoice(): void {
    if (this.initialVoiceConfig()?.source !== 'designed') return;
    this.voiceSelectionTouched = true;
    this.stopVoicePreview();
    this.voiceChoice.set('saved');
    this.catalogVoiceId.set('');
    this.personalVoiceId.set('');
    this.voiceErrorMessage.set(null);
  }

  realEstateInitials(): string {
    return this.name().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('') || 'RE';
  }

  realEstateContactSummary(): string {
    return [this.prefill()?.contactPhone?.trim(), this.prefill()?.contactEmail?.trim()].filter(Boolean).join(' · ');
  }

  conversationVoiceLabel(): string {
    if (this.voiceConfigLoading() || this.personalVoiceLoading()) return 'Finding your voice…';
    if (this.voiceChoice() === 'personal') return this.selectedPersonalVoice()?.name || 'Your personal voice';
    if (this.voiceChoice() === 'catalog') return this.selectedCatalogVoice()?.name || 'Included voice';
    if (this.voiceChoice() === 'saved') return this.savedVoiceLabel();
    return 'Default conversation voice';
  }

  realEstateVoiceDescription(): string {
    if (this.voiceChoice() === 'personal') return 'Your private saved voice';
    if (this.voiceChoice() === 'catalog') {
      const voice = this.selectedCatalogVoice();
      return voice ? `${voice.accent} · ${voice.style}` : 'Included LivingWiki voice';
    }
    if (this.voiceChoice() === 'saved') return 'Already saved to your agent profile';
    return 'Clear, neutral LivingWiki voice';
  }

  async previewRealEstateVoice(): Promise<void> {
    if (this.voiceChoice() === 'personal') {
      const voice = this.selectedPersonalVoice();
      if (voice) await this.toggleVoicePreview(`personal:${voice.id}:${voice.voiceRevision}`, undefined, voice.narratorVoiceId);
      return;
    }
    if (this.voiceChoice() === 'catalog') {
      const voice = this.selectedCatalogVoice();
      if (voice) await this.toggleVoicePreview(`catalog:${voice.id}`, voice);
      return;
    }
    await this.toggleVoicePreview(this.voiceChoice() === 'saved' ? 'saved' : 'default');
  }

  toggleRealEstateVoiceOptions(): void {
    this.realEstateVoiceOptionsOpen.update((open) => !open);
  }

  updateRealEstateScheduleUrl(value: string): void {
    const url = value.trim().slice(0, 2000);
    const existing = this.scheduleAction();
    if (!url) {
      if (existing) this.actions.update((actions) => actions.filter((action) => action.id !== existing.id));
      this.actionValidationMessage.set(null);
      return;
    }
    const schedule: TalkingCardAction = {
      id: existing?.id || 'listing-showing-schedule',
      kind: 'schedule',
      label: $localize`Schedule a showing`,
      url,
      description: $localize`Choose a convenient time to tour this property.`,
    };
    this.actions.update((actions) => existing
      ? actions.map((action) => action.id === existing.id ? schedule : action)
      : [schedule, ...actions.filter((action) => action.kind !== 'schedule')]);
    this.actionValidationMessage.set(null);
  }

  updateRealEstateAdditionalGuidance(value: string): void {
    const guidance = value.slice(0, 600);
    this.realEstateAdditionalGuidance.set(guidance);
    const agency = this.realEstateAgency(this.role());
    this.personaPrompt.set(buildListingAgentPersonaPrompt(this.name(), agency, guidance));
  }

  updateSponsorName(value: string): void {
    this.sponsorNameFromMessage = false;
    const name = this.sponsorName;
    const message = this.sponsorMessage;
    const withoutPunctuation = (text: string) => text.trim().replace(/[.!?]$/, '');
    const usingDefault = message() === SPONSOR_MESSAGE_PREFIX
      || withoutPunctuation(message()) === withoutPunctuation(defaultSponsorMessage(name()));
    name.set(value);
    if (usingDefault) message.set(defaultSponsorMessage(value));
  }

  setSponsorEnabled(enabled: boolean): void {
    this.stopVoicePreview();
    this.sponsorPreviewError.set('');
    if (enabled) this.sponsorExpanded.set(true);
    this.sponsorMode.set(enabled ? 'custom' : 'off');
    if (enabled && this.isEventSetup()) this.focusEventField('talking-sponsor-name');
  }

  updateSponsorMessage(value: string): void {
    const name = this.sponsorName;
    const message = this.sponsorMessage;
    message.set(value);
    if (value.startsWith(SPONSOR_MESSAGE_PREFIX) && (!name().trim() || this.sponsorNameFromMessage)) {
      const sponsor = value.slice(SPONSOR_MESSAGE_PREFIX.length).trim().replace(/[.!?]$/, '');
      if (sponsor.length <= 120) { name.set(sponsor); this.sponsorNameFromMessage = true; }
    }
  }

  async previewSponsorship(): Promise<void> {
    const sponsor = this.effectiveSponsor();
    if (!sponsor || !this.selectedAtlasId() || this.saving()) return;
    if (this.voicePreviewPlayingKey() === 'sponsorship' || this.voicePreviewLoadingKey() === 'sponsorship') { this.stopVoicePreview(); return; }
    this.stopVoicePreview(); const run = ++this.previewRun;
    this.voicePreviewLoadingKey.set('sponsorship'); this.sponsorPreviewError.set('');
    try {
      const result = await this.atlasService.previewSponsorship(this.boardId(), this.selectedAtlasId(), sponsor);
      if (run !== this.previewRun) return;
      const url = this.voiceAudioUrl(result); if (!url) throw new Error('No preview audio was returned.');
      const audio = new Audio(url); this.previewAudio = audio;
      audio.onended = () => { if (this.previewAudio === audio) this.stopVoicePreview(); };
      audio.onerror = () => { if (this.previewAudio === audio) { this.stopVoicePreview(); this.sponsorPreviewError.set('The preview could not be played. Your message can still be saved.'); } };
      await audio.play(); if (run === this.previewRun) this.voicePreviewPlayingKey.set('sponsorship');
    } catch { if (run === this.previewRun) { this.stopVoicePreview(); this.sponsorPreviewError.set('The preview is unavailable. Your message can still be saved.'); } }
    finally { if (run === this.previewRun) this.voicePreviewLoadingKey.set(null); }
  }

  async toggleVoicePreview(
    key: string,
    voice?: StackNarratorVoice,
    narratorVoiceId?: string,
  ): Promise<void> {
    if (typeof Audio === 'undefined') return;
    if (this.voicePreviewPlayingKey() === key || this.voicePreviewLoadingKey() === key) {
      this.stopVoicePreview();
      return;
    }
    this.stopVoicePreview();
    const run = ++this.previewRun;
    this.voicePreviewLoadingKey.set(key);
    this.voiceErrorMessage.set(null);
    try {
      const cacheKey = key === 'saved' ? `saved:${this.selectedAtlasId()}` : key;
      const cached = this.previewUrlCache.get(cacheKey);
      let url = cached ?? '';
      if (!url) {
        const atlasId = key === 'saved' ? this.selectedAtlasId() : '';
        const result = await this.atlasService.previewAtlasSpeechVoice(
          atlasId,
          voice?.sampleText || this.voicePreviewScript(),
          narratorVoiceId ?? voice?.id ?? null,
        );
        if (run !== this.previewRun) return;
        url = this.voiceAudioUrl(result) ?? '';
        if (!url) throw new Error('No preview audio was returned.');
        this.previewUrlCache.set(cacheKey, url);
      }
      if (run !== this.previewRun) return;
      const audio = new Audio(url);
      audio.preload = 'auto';
      audio.onended = () => {
        if (this.previewAudio === audio) this.stopVoicePreview();
      };
      audio.onerror = () => {
        if (this.previewAudio !== audio) return;
        this.stopVoicePreview();
        this.voiceErrorMessage.set($localize`That voice preview could not be played.`);
      };
      this.previewAudio = audio;
      await audio.play();
      if (run === this.previewRun && this.previewAudio === audio) {
        this.voicePreviewPlayingKey.set(key);
      }
    } catch (error) {
      if (run === this.previewRun) {
        this.stopVoicePreview();
        this.voiceErrorMessage.set(error instanceof Error && error.message.trim()
          ? error.message
          : $localize`That voice preview could not be played.`);
      }
    } finally {
      if (run === this.previewRun) this.voicePreviewLoadingKey.set(null);
    }
  }

  personalVoiceUsageLabel(): string {
    const count = this.personalVoices().length;
    const limit = this.personalVoiceLimit();
    return limit === null ? `${count} saved` : `${count} of ${limit}`;
  }

  personalVoiceFileLabel(): string {
    const file = this.personalVoiceFile();
    if (!file) return 'No recording selected';
    const duration = Math.round(this.personalVoiceDurationSeconds());
    return `${file.name} · ${duration}s`;
  }

  openPersonalVoiceSetup(voice: PersonalVoice | null = null): void {
    if (!voice && !this.personalVoiceCanAdd()) {
      void this.router.navigate(['/pricing'], { queryParams: { feature: 'personal-voice' } });
      return;
    }
    this.stopPersonalVoiceRecording(true);
    this.personalVoiceFile.set(null);
    this.personalVoiceDurationSeconds.set(0);
    this.personalVoiceSetupVoiceId.set(voice?.id ?? null);
    this.personalVoiceName.set(voice?.name
      || `My voice${this.personalVoices().length ? ` ${this.personalVoices().length + 1}` : ''}`);
    this.personalVoiceOwnVoiceConfirmed.set(false);
    this.personalVoiceConsentConfirmed.set(false);
    this.personalVoiceSetupOpen.set(true);
    this.voiceErrorMessage.set(null);
  }

  closePersonalVoiceSetup(): void {
    if (this.personalVoiceCreating()) return;
    this.stopPersonalVoiceRecording(true);
    this.personalVoiceSetupOpen.set(false);
    this.personalVoiceSetupVoiceId.set(null);
    this.personalVoiceFile.set(null);
    this.personalVoiceDurationSeconds.set(0);
  }

  async choosePersonalVoiceFile(event: Event): Promise<void> {
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    const file = input?.files?.[0] ?? null;
    if (input) input.value = '';
    if (!file) return;
    this.stopPersonalVoiceRecording(true);
    await this.setPersonalVoiceFile(file);
  }

  async startPersonalVoiceRecording(): Promise<void> {
    if (this.personalVoiceRecording() || this.personalVoiceCreating()) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.voiceErrorMessage.set($localize`Voice recording is not supported in this browser. Upload an audio file instead.`);
      return;
    }
    this.voiceErrorMessage.set(null);
    this.personalVoiceFile.set(null);
    this.personalVoiceDurationSeconds.set(0);
    this.discardPersonalVoiceRecording = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const mimeType = [
        'audio/webm;codecs=opus',
        'audio/mp4',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ].find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      this.personalVoiceRecordingStream = stream;
      this.personalVoiceRecorder = recorder;
      this.personalVoiceRecordingChunks = [];
      this.personalVoiceRecordingStartedAt = Date.now();
      recorder.ondataavailable = (chunk) => {
        if (chunk.data.size) this.personalVoiceRecordingChunks.push(chunk.data);
      };
      recorder.onerror = () => {
        this.voiceErrorMessage.set($localize`The recording stopped unexpectedly. Please try again.`);
        this.stopPersonalVoiceRecording(true);
      };
      recorder.onstop = () => {
        const duration = Math.max(1, Math.round((Date.now() - this.personalVoiceRecordingStartedAt) / 1000));
        const chunks = this.personalVoiceRecordingChunks;
        const discard = this.discardPersonalVoiceRecording;
        this.cleanupPersonalVoiceRecorder();
        if (discard || !chunks.length) return;
        const type = recorder.mimeType || chunks[0]?.type || 'audio/webm';
        const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([new Blob(chunks, { type })], `my-voice-${Date.now()}.${extension}`, { type });
        void this.setPersonalVoiceFile(file, duration);
      };
      recorder.start(500);
      this.personalVoiceRecording.set(true);
      this.personalVoiceRecordingSeconds.set(0);
      this.personalVoiceRecordingTimer = setInterval(() => {
        const seconds = Math.floor((Date.now() - this.personalVoiceRecordingStartedAt) / 1000);
        this.personalVoiceRecordingSeconds.set(seconds);
        if (seconds >= 120) this.stopPersonalVoiceRecording();
      }, 500);
    } catch {
      this.cleanupPersonalVoiceRecorder();
      this.voiceErrorMessage.set($localize`Microphone access was not available. Allow access or upload an audio file.`);
    }
  }

  stopPersonalVoiceRecording(discard = false): void {
    this.discardPersonalVoiceRecording = discard;
    const recorder = this.personalVoiceRecorder;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
      return;
    }
    this.cleanupPersonalVoiceRecorder();
  }

  async createPersonalVoice(): Promise<void> {
    if (this.personalVoiceCreating()) return;
    const replacingVoiceId = this.personalVoiceSetupVoiceId();
    if (!replacingVoiceId && !this.personalVoiceCanAdd()) {
      void this.router.navigate(['/pricing'], { queryParams: { feature: 'personal-voice' } });
      return;
    }
    const file = this.personalVoiceFile();
    const durationSeconds = this.personalVoiceDurationSeconds();
    if (!file || durationSeconds < 20 || durationSeconds > 180) {
      this.voiceErrorMessage.set($localize`Choose a clear recording between 20 seconds and 3 minutes.`);
      return;
    }
    if (!this.personalVoiceOwnVoiceConfirmed() || !this.personalVoiceConsentConfirmed()) {
      this.voiceErrorMessage.set($localize`Confirm this is your voice and consent to creating the reusable voice.`);
      return;
    }
    this.personalVoiceCreating.set(true);
    this.personalVoiceUploadProgress.set(0);
    this.voiceErrorMessage.set(null);
    try {
      const library = await this.personalVoiceService.createVoice({
        file,
        durationSeconds,
        name: this.personalVoiceName(),
        replacingVoiceId,
        onUploadProgress: (percentage) => this.personalVoiceUploadProgress.set(percentage),
      });
      this.applyPersonalVoiceLibrary(library);
      const savedVoice = library.voices.find((voice) => voice.id === (library.voice?.id ?? replacingVoiceId))
        ?? library.voices.at(-1);
      if (savedVoice) this.selectPersonalVoice(savedVoice);
      this.personalVoiceSetupOpen.set(false);
      this.personalVoiceSetupVoiceId.set(null);
      this.personalVoiceFile.set(null);
      this.personalVoiceDurationSeconds.set(0);
    } catch (error) {
      this.voiceErrorMessage.set(this.personalVoiceErrorMessage(error, $localize`Your voice could not be created.`));
    } finally {
      this.personalVoiceCreating.set(false);
      this.personalVoiceUploadProgress.set(null);
    }
  }

  async renamePersonalVoice(voice: PersonalVoice): Promise<void> {
    if (typeof window === 'undefined') return;
    const name = window.prompt('Voice name', voice.name)?.replace(/\s+/g, ' ').trim().slice(0, 48);
    if (!name || name === voice.name) return;
    this.voiceErrorMessage.set(null);
    try {
      this.applyPersonalVoiceLibrary(await this.personalVoiceService.renameVoice(voice.id, name));
    } catch (error) {
      this.voiceErrorMessage.set(this.personalVoiceErrorMessage(error, $localize`The voice name could not be updated.`));
    }
  }

  async deletePersonalVoice(voice: PersonalVoice): Promise<void> {
    if (typeof window === 'undefined' || this.personalVoiceDeletingId()) return;
    if (!window.confirm(`Permanently delete “${voice.name}” and its source recording? Agents using it will return to the default voice.`)) return;
    this.stopVoicePreview();
    this.personalVoiceDeletingId.set(voice.id);
    this.voiceErrorMessage.set(null);
    try {
      this.applyPersonalVoiceLibrary(await this.personalVoiceService.deleteVoice(voice.id));
      if (this.personalVoiceId() === voice.id) this.selectDefaultVoice();
      if (this.personalVoiceSetupVoiceId() === voice.id) this.closePersonalVoiceSetup();
    } catch (error) {
      this.voiceErrorMessage.set(this.personalVoiceErrorMessage(error, $localize`Your voice could not be deleted.`));
    } finally {
      this.personalVoiceDeletingId.set(null);
    }
  }

  async close(): Promise<void> {
    if (this.interviewWizard()) {
      this.interviewSetup()?.closeWizard();
      return;
    }
    if (!this.saving() && !this.sponsorBannerBusy() && !this.personalVoiceCreating() && !this.eventEmailImageBusy() && !this.eventEmailTemplateBusy()) {
      this.stopVoicePreview();
      await this.persistDraftNow();
      this.closed.emit();
    }
  }

  onEscape(): void {
    void this.close();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.saving() && !this.sponsorBannerBusy()) return;
    event.preventDefault();
    event.returnValue = '';
  }

  ngOnDestroy(): void {
    this.imageProcessingRun += 1;
    this.stopVoicePreview();
    this.stopPersonalVoiceRecording(true);
    const preview = this.imagePreviewUrl();
    if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
    this.setEventEmailBannerObjectUrl('');
  }

  async save(): Promise<void> {
    if (this.isEventSetup()) {
      if (this.saving() || this.eventBusyMessage()) return;
      const eventIssue = this.eventSetupIssue();
      const avatarIssue = this.eventAvatarIssue();
      const issue = eventIssue || avatarIssue;
      if (issue) {
        this.errorMessage.set(null);
        this.revealEventIssue(eventIssue ? 'event' : 'avatar', issue);
        return;
      }
    }
    if (!this.canSave()) return;
    let handedOffForPersistence = false;
    this.saving.set(true);
    this.saveStage.set('Preparing avatar…');
    this.errorMessage.set(null);
    this.actionValidationMessage.set(null);
    try {
      let event: EventGuideSettings | undefined;
      if (this.isEventSetup()) {
        const banner = this.eventEmailBannerFile();
        if (banner && this.eventSettingsDraft().emailDesign?.theme === 'spotlight') {
          this.saveStage.set($localize`Uploading email image…`);
          const bannerUrl = await this.eventGuide.uploadEmailBanner(banner);
          this.eventSettingsDraft.update(settings => ({ ...settings, emailDesign: { theme: 'spotlight', bannerUrl } }));
          this.eventEmailBannerFile.set(null);
          this.setEventEmailBannerObjectUrl('');
          await this.persistDraftNow();
        }
        this.saveStage.set($localize`Saving the event program…`);
        event = await this.eventGuide.save(this.boardId(), this.eventSettingsDraft(), this.eventDatasetDraft());
        this.eventSettingsDraft.set(event);
        await this.persistDraftNow();
      }
      let atlas: AtlasItem | null = this.selectedAtlas();
      let atlasId = atlas?.id ?? '';
      let title = this.isEditing() || this.isRealEstateSetup()
        ? this.name().trim()
        : atlas?.chat_guide?.name?.trim() || atlas?.name || this.name().trim();
      const subtitle = this.role().trim();
      let imageUrl = this.isEditing() || this.isRealEstateSetup() || this.isEventSetup()
        ? this.uploadedImageUrl() || this.imagePreviewUrl()
        : atlas?.chat_guide?.image_url?.trim() || atlas?.logo_url?.trim() || atlas?.hero_url?.trim() || '';
      const rawActions = this.actions();
      const actions = normalizeTalkingCardActions(rawActions);
      if (actions.length !== rawActions.length) {
        const message = this.actionFormMessage() || 'Fix the action links before saving.';
        this.actionValidationMessage.set(message);
        throw new Error(message);
      }

      if (this.mode() === 'new') {
        const resumedAtlasId = this.createdAtlasId();
        const createdNow = !resumedAtlasId;
        const preloadedImageUrl = this.uploadedImageUrl() || this.imagePreviewUrl();
        const resumedAtlas = resumedAtlasId
          ? this.availableAtlases().find((candidate) => candidate.id === resumedAtlasId) ?? null
          : null;
        const imageAlreadySaved = !this.imageFile() && !!preloadedImageUrl && (createdNow
          || (resumedAtlas?.logo_url?.trim() === preloadedImageUrl
            && resumedAtlas.chat_guide?.image_url?.trim() === preloadedImageUrl));
        if (createdNow) {
          this.saveStage.set('Creating avatar…');
          atlasId = await this.atlasService.createTalkingCardAtlas({
            name: this.name(),
            role: this.role(),
            personaPrompt: this.personaPrompt(),
            imageUrl: imageAlreadySaved ? preloadedImageUrl : null,
            isPublic: false,
          }) ?? '';
        } else {
          atlasId = resumedAtlasId;
        }
        if (!atlasId) throw new Error('The conversational avatar could not be created.');
        this.createdAtlasId.set(atlasId);
        if (createdNow) await this.persistDraftNow();
        title = this.name().trim();

        const imageFile = this.imageFile();
        imageUrl = this.uploadedImageUrl();
        if ((imageFile || imageUrl) && !imageAlreadySaved) {
          if (!imageUrl) {
            this.saveStage.set('Uploading optimized portrait…');
            if (!imageFile) throw new Error('Choose the avatar portrait again before continuing.');
            imageUrl = await this.atlasService.uploadTalkingCardAvatarImage(atlasId, imageFile);
            this.uploadedImageUrl.set(imageUrl);
            await this.persistDraftNow();
          }
          this.saveStage.set('Saving portrait…');
          await Promise.all([
            this.atlasService.updateAtlas(atlasId, { logo_url: imageUrl }),
            this.atlasService.updateChatGuideConfig(atlasId, {
              name: title,
              label: subtitle || null,
              image_url: imageUrl,
              banner_url: null,
            }),
          ]);
        }
        if (this.voiceChoice() === 'catalog' && this.catalogVoiceId()) {
          this.saveStage.set('Saving conversation voice…');
          await this.atlasService.selectAtlasCatalogVoice(atlasId, this.catalogVoiceId());
        } else if (this.voiceChoice() === 'personal' && this.personalVoiceId()) {
          this.saveStage.set('Saving your conversation voice…');
          await this.atlasService.selectAtlasPersonalVoice(atlasId, this.personalVoiceId());
        }
        if (this.documentFiles().length) {
          this.saveStage.set('Uploading knowledge documents…');
          await this.documentsService.uploadFiles(this.documentFiles(), { atlasId });
          if (this.documentsService.uploadError()) {
            throw new Error(this.documentsService.uploadError() || 'One or more knowledge files could not be uploaded.');
          }
          this.documentFiles.set([]);
          await this.persistDraftNow();
        }
        if (this.publishAvatar() && resumedAtlas?.is_public !== true) {
          this.saveStage.set('Publishing avatar…');
          await this.atlasService.updateAtlas(atlasId, { is_public: true });
        }
      } else if (atlas) {
        const imageFile = this.imageFile();
        if ((this.isEditing() || this.isRealEstateSetup() || this.isEventSetup()) && imageFile && !this.uploadedImageUrl()) {
          this.saveStage.set('Uploading optimized portrait…');
          imageUrl = await this.atlasService.uploadTalkingCardAvatarImage(atlas.id, imageFile);
          this.uploadedImageUrl.set(imageUrl);
        }
        if (this.canListAvatar() && this.publishAvatar()) {
          await this.atlasService.updateAtlas(atlas.id, { is_public: true });
        }
        if (this.atlasService.canAdminAtlas(atlas)) {
          const card = this.editingCard();
          if ((card || this.isRealEstateSetup()) && !card?.conversation.communitySummary) {
            this.saveStage.set('Saving avatar profile…');
            // Only property setup edits the shared role. A card subtitle belongs to this board.
            const nameChanged = !card || title !== card.title;
            const portraitChanged = !card || imageUrl !== card.imageUrl;
            const profile = {
              ...(!card ? { description: subtitle || null, landing_summary: subtitle || null } : {}),
              ...(portraitChanged && imageUrl ? { logo_url: imageUrl } : {}),
            };
            await Promise.all([
              (nameChanged || portraitChanged) && this.atlasService.updateChatGuideConfig(atlas.id, {
                name: nameChanged ? title || atlas.name : atlas.chat_guide?.name ?? null,
                label: card ? atlas.chat_guide?.label ?? null : subtitle || null,
                image_url: portraitChanged ? imageUrl || null : atlas.chat_guide?.image_url ?? null,
                banner_url: atlas.chat_guide?.banner_url ?? null,
              }),
              Object.keys(profile).length && this.atlasService.updateAtlas(atlas.id, profile),
              this.personaPrompt() !== (atlas.persona_prompt ?? '') && this.atlasService.updatePersonaPrompt(atlas.id, this.personaPrompt()),
            ]);
          }
          await this.saveExistingVoiceIfChanged(atlas.id);
        }
        if (this.isEditing() && !this.isCommunitySummary() && this.documentFiles().length) {
          if (!this.atlasService.isAtlasOwner(atlas)) {
            throw new Error('Only the avatar owner can add knowledge documents.');
          }
          this.saveStage.set('Uploading knowledge documents…');
          await this.documentsService.uploadFiles(this.documentFiles(), { atlasId: atlas.id });
          if (this.documentsService.uploadError()) {
            throw new Error(this.documentsService.uploadError() || 'One or more knowledge files could not be uploaded.');
          }
          this.documentFiles.set([]);
          await this.persistDraftNow();
        }
      }

      this.saveStage.set(this.conversionLabel() ? 'Converting card…' : this.isEditing() ? 'Saving Talking Card…' : 'Adding Talking Card…');
      handedOffForPersistence = true;
      this.saved.emit({
        ...(this.editingCard()?.id ? { cardId: this.editingCard()!.id } : {}),
        ...(this.prefill()?.conversionCardId ? { conversionCardId: this.prefill()!.conversionCardId } : {}),
        atlasId,
        title,
        subtitle,
        imageUrl,
        ...(event ? { event } : {}),
        ...(this.isInterviewSetup() ? {interview:interviewSettings(this.interviewDraft())!} : {}),
        ...(this.isInterviewSetup() && this.summaryCards() && (this.community().choice || this.community().original)
          ? {communityDraft: this.community()} : {}),
        ...(this.isAlterEgoSetup() ? {alterEgo:alterEgoSettings(this.alterEgoDraft())!} : {}),
        ...(this.isEditing() || this.isRealEstateSetup() ? { personaPrompt: this.personaPrompt().trim().slice(0, 40000) } : {}),
        transfer:this.transferDraft(),
        openingMessage: (this.isInterviewSetup() ? interviewWelcome(this.interviewDraft()) : this.openingMessage().trim()).slice(0, 500),
        ctaLabel: this.ctaLabel().trim().slice(0, 48) || 'Talk to me',
        actions,
        sponsorship: this.sponsorChoice(),
        placement: this.placement(),
      });
    } catch (error) {
      this.errorMessage.set(this.saveErrorMessage(error));
      if (error && typeof error === 'object' && 'details' in error
        && (error.details as { reason?: string } | undefined)?.reason === 'voice-unavailable') {
        this.voiceErrorMessage.set(this.saveErrorMessage(error));
        this.editorSection.set('voice');
        this.voiceSearch.set('');
        await this.loadAvailableCatalogVoices();
      }
    } finally {
      if (!handedOffForPersistence) {
        this.saveStage.set('');
        this.saving.set(false);
      }
    }
  }

  async completeSave(errorMessage = ''): Promise<void> {
    this.saveStage.set('');
    if (errorMessage) {
      this.errorMessage.set(errorMessage);
      this.saving.set(false);
      await this.persistDraftNow();
      return;
    }
    this.draftReady.set(false);
    await this.draftStore.delete(this.draftStorageKey());
    this.draftStatus.set(null);
    this.saving.set(false);
  }

  private async loadPublicAvatars(): Promise<void> {
    if (this.publicAtlasesLoaded()) return;
    if (this.publicAvatarLoadPromise) return this.publicAvatarLoadPromise;
    this.publicAtlasesLoading.set(true);
    this.publicAvatarLoadPromise = (async () => {
      try {
        this.publicAtlases.set(await this.atlasService.listPublicAtlases(true));
      } catch {
        this.publicAtlases.set([]);
      } finally {
        this.publicAtlasesLoaded.set(true);
        this.publicAtlasesLoading.set(false);
        this.publicAvatarLoadPromise = null;
      }
    })();
    return this.publicAvatarLoadPromise;
  }

  private async restoreDraft(): Promise<void> {
    const key = this.draftStorageKey();
    if (!key) {
      this.draftReady.set(true);
      return;
    }
    const record = await this.draftStore.load(key);
    if (record) {
      if (this.isInterviewSetup() && record.communityDraft && !this.editingCard())
        this.community.set(record.communityDraft);
      const savedInterview = interviewSettings(record.interviewDraft, true);
      if (this.isInterviewSetup() && savedInterview) this.interviewDraft.set(savedInterview);
      const savedAlterEgo = alterEgoSettings(record.alterEgoDraft, true);
      if (this.isAlterEgoSetup() && savedAlterEgo) this.alterEgoDraft.set(savedAlterEgo);
      this.mode.set(record.mode);
      this.selectedAtlasId.set(record.selectedAtlasId);
      this.createdAtlasId.set(record.createdAtlasId);
      this.name.set(record.name);
      const restoredRole = this.isRealEstateSetup()
        ? this.normalizedRealEstateRole(record.role, record.name)
        : record.role;
      this.role.set(restoredRole);
      this.realEstateAdditionalGuidance.set(record.additionalGuidance ?? '');
      this.personaPrompt.set(this.isRealEstateSetup()
        ? buildListingAgentPersonaPrompt(
            record.name,
            this.realEstateAgency(restoredRole, record.name),
            record.additionalGuidance ?? '',
          )
        : record.personaPrompt);
      if(record.transferDraft)this.restoreTransferDraft(record.transferDraft);
      this.openingMessage.set(record.openingMessage);
      this.ctaLabel.set(record.ctaLabel);
      if (record.sponsorDraft) {
        const d = record.sponsorDraft;
        if (d.mode === 'inherit') {
          const legacy = this.isEditing() ? d.boardEdited
            ? d.boardEnabled ? { name: d.boardName, message: d.boardMessage } : null
            : this.boardSponsorship() : null;
          this.sponsorMode.set(legacy ? 'custom' : 'off');
          this.sponsorName.set(legacy?.name || '');
          this.sponsorMessage.set(legacy?.message || defaultSponsorMessage(legacy?.name || ''));
          const inheritedBanner = normalizeSponsorship(legacy)?.banner;
          this.sponsorBanner.set(inheritedBanner ?? null);
          this.sponsorUrl.set(inheritedBanner?.url ?? '');
        } else {
          this.sponsorMode.set(d.mode); this.sponsorName.set(d.name);
          this.sponsorMessage.set(d.message || defaultSponsorMessage(d.name));
          this.sponsorBanner.set(d.banner ?? null); this.sponsorUrl.set(d.url ?? '');
        }
      }
      this.actions.set(normalizeTalkingCardActions(record.actions));
      this.placement.set(record.placement);
      this.catalogVoiceId.set(record.catalogVoiceId);
      this.personalVoiceId.set(record.personalVoiceId ?? '');
      this.voiceChoice.set(record.voiceChoice);
      // Older drafts could have publication enabled automatically. Require a
      // fresh choice whenever the editor is reopened instead of replaying it.
      this.publishAvatar.set(false);
      this.imageFile.set(record.imageFile);
      const restoredImageUrl = record.uploadedImageUrl
        || (this.isRealEstateSetup() ? this.prefill()?.imageUrl?.trim() || '' : '');
      this.uploadedImageUrl.set(restoredImageUrl);
      this.documentFiles.set(record.documentFiles);
      if (this.isEventSetup() && record.eventDraft) {
        this.eventSettingsDraft.set(record.eventDraft.settings);
        this.eventDatasetDraft.set(record.eventDraft.dataset);
        if (record.emailBannerFile && record.eventDraft.settings.emailDesign?.theme === 'spotlight') {
          this.eventEmailBannerFile.set(record.emailBannerFile);
          this.setEventEmailBannerObjectUrl(URL.createObjectURL(record.emailBannerFile));
        }
      }
      if (record.imageFile) {
        const previous = this.imagePreviewUrl();
        if (previous.startsWith('blob:')) URL.revokeObjectURL(previous);
        this.imagePreviewUrl.set(URL.createObjectURL(record.imageFile));
      } else if (restoredImageUrl) {
        this.imagePreviewUrl.set(restoredImageUrl);
      }
      const selected = this.availableAtlases().find((atlas) => atlas.id === record.selectedAtlasId);
      if (record.mode === 'existing' && selected) {
        await this.loadExistingVoiceConfig(selected.id);
        this.voiceChoice.set(record.voiceChoice);
        this.catalogVoiceId.set(record.catalogVoiceId);
        this.personalVoiceId.set(record.personalVoiceId ?? '');
      }
      this.draftStatus.set('restored');
    }
    this.draftReady.set(true);
  }

  private currentDraftRecord(): TalkingCardDraftRecord | null {
    const key = this.draftStorageKey();
    if (!key) return null;
    return {
      key,
      version: 1,
      boardId: this.boardId().trim(),
      cardId: this.editingCard()?.id ?? '',
      mode: this.mode(),
      selectedAtlasId: this.selectedAtlasId(),
      createdAtlasId: this.createdAtlasId(),
      name: this.name(),
      role: this.role(),
      personaPrompt: this.personaPrompt(),
      additionalGuidance: this.realEstateAdditionalGuidance(),
      transferDraft:this.transferDraft(),
      openingMessage: this.openingMessage(),
      ctaLabel: this.ctaLabel(),
      actions: this.actions(),
      sponsorDraft: { mode: this.sponsorMode(), name: this.sponsorName(), message: this.sponsorMessage(), banner: this.sponsorBanner(), url: this.sponsorUrl(), boardEnabled: false, boardName: '', boardMessage: '' },
      placement: this.placement(),
      catalogVoiceId: this.catalogVoiceId(),
      personalVoiceId: this.personalVoiceId(),
      voiceChoice: this.voiceChoice(),
      publishAvatar: this.publishAvatar(),
      imageFile: this.imageFile(),
      uploadedImageUrl: this.uploadedImageUrl(),
      documentFiles: this.documentFiles(),
      emailBannerFile: this.eventEmailBannerFile(),
      ...(this.isInterviewSetup() ? {interviewDraft:this.interviewDraft(), communityDraft:this.community()} : {}),
      ...(this.isAlterEgoSetup() ? {alterEgoDraft:this.alterEgoDraft()} : {}),
      ...(this.isEventSetup() ? { eventDraft: { settings: this.eventSettingsDraft(), dataset: this.eventDatasetDraft() } } : {}),
      updatedAt: new Date().toISOString(),
    };
  }

  private draftStorageKey(): string {
    const boardId = this.boardId().trim();
    if (boardId) {
      if (this.editingCard()?.id) return `board:${boardId}:card:${this.editingCard()!.id}`;
      const sourceId = this.prefill()?.conversionCardId;
      if (sourceId) return `board:${boardId}:convert:${this.isInterviewSetup() ? 'interview' : 'talking'}:${sourceId}`;
      const prefillDraftKey = this.prefill()?.draftKey
        ?.trim()
        .toLocaleLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
      return prefillDraftKey ? `board:${boardId}:${prefillDraftKey}` : `board:${boardId}`;
    }
    const title = this.boardTitle().trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-');
    return title ? `board-title:${title}` : '';
  }

  private queueDraftSave(record: TalkingCardDraftRecord): Promise<void> {
    this.draftSaveChain = this.draftSaveChain
      .catch(() => undefined)
      .then(async () => {
        await this.draftStore.save(record);
        if (this.draftReady()) this.draftStatus.set('saved');
      });
    return this.draftSaveChain;
  }

  private async persistDraftNow(): Promise<void> {
    if (!this.draftReady()) return;
    const record = this.currentDraftRecord();
    if (!record) return;
    await this.queueDraftSave(record);
  }

  private saveErrorMessage(error: unknown): string {
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : '';
    if (code === 'storage/unauthorized') {
      return 'Your draft is safe. The avatar image could not be uploaded because Storage denied access. Please try again after refreshing.';
    }
    return error instanceof Error && error.message.trim()
      ? error.message
      : 'The Talking Card could not be saved.';
  }

  private realEstateAgency(role: string, agentName = this.name()): string {
    let normalized = role.replace(/\s+/g, ' ').trim();
    if (/^listing agent$/i.test(normalized)) return '';
    normalized = normalized.replace(/\s*·\s*listing agent$/i, '').trim();
    const name = agentName.replace(/\s+/g, ' ').trim();
    if (name && normalized.toLocaleLowerCase().startsWith(name.toLocaleLowerCase())) {
      normalized = normalized.slice(name.length).trim();
    }
    return normalized.replace(/\b(?:phone|email)\s*:.*$/i, '').trim();
  }

  private normalizedRealEstateRole(role: string, agentName: string): string {
    const normalized = role.replace(/\s+/g, ' ').trim();
    if (!/\b(?:phone|email)\s*:/i.test(normalized) && !/listing agent$/i.test(normalized)) {
      return normalized;
    }
    const agency = this.realEstateAgency(normalized, agentName);
    return agency ? `${agency} · Listing agent` : 'Listing agent';
  }

  private async optimizeAvatarImage(file: File): Promise<File> {
    const maxSide = 1200;
    const dimensions = await this.readRasterDimensions(file);
    if (dimensions && Math.max(dimensions.width, dimensions.height) <= maxSide && file.size <= 2 * 1024 * 1024) {
      return file;
    }
    if (typeof createImageBitmap !== 'function') {
      if (file.size <= 2 * 1024 * 1024) return file;
      throw new Error('This large portrait cannot be optimized in this browser. Choose an image under 2 MB.');
    }

    const target = dimensions
      ? this.scaledImageDimensions(dimensions.width, dimensions.height, maxSide)
      : null;
    let bitmap: ImageBitmap;
    try {
      bitmap = target
        ? await createImageBitmap(file, {
            imageOrientation: 'from-image',
            resizeWidth: target.width,
            resizeHeight: target.height,
            resizeQuality: 'high',
          })
        : await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      throw new Error('That portrait could not be decoded. Try a JPEG, PNG, or WebP image.');
    }

    try {
      const output = target ?? this.scaledImageDimensions(bitmap.width, bitmap.height, maxSide);
      const canvas = document.createElement('canvas');
      canvas.width = output.width;
      canvas.height = output.height;
      const context = canvas.getContext('2d', { alpha: true });
      if (!context) throw new Error('This browser could not prepare the portrait.');
      context.drawImage(bitmap, 0, 0, output.width, output.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.84));
      if (!blob) throw new Error('This browser could not compress the portrait.');
      const baseName = file.name.replace(/\.[^.]+$/, '').trim() || 'avatar';
      return new File([blob], `${baseName}.webp`, { type: 'image/webp', lastModified: Date.now() });
    } finally {
      bitmap.close();
    }
  }

  private scaledImageDimensions(width: number, height: number, maxSide: number): { width: number; height: number } {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    return {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
  }

  private async readRasterDimensions(file: File): Promise<{ width: number; height: number } | null> {
    const bytes = new Uint8Array(await file.slice(0, Math.min(file.size, 256 * 1024)).arrayBuffer());
    if (bytes.length >= 24
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) break;
        if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
          return {
            width: (bytes[offset + 7] << 8) | bytes[offset + 8],
            height: (bytes[offset + 5] << 8) | bytes[offset + 6],
          };
        }
        offset += 2 + segmentLength;
      }
    }
    return null;
  }

  private async loadPersonalVoices(): Promise<void> {
    if (this.personalVoiceLoading()) return;
    this.personalVoiceLoading.set(true);
    try {
      this.applyPersonalVoiceLibrary(await this.personalVoiceService.loadLibrary());
    } catch (error) {
      this.voiceErrorMessage.set(this.personalVoiceErrorMessage(error, $localize`Your voice library could not be loaded.`));
    } finally {
      this.personalVoiceLoading.set(false);
    }
  }

  applyPersonalVoiceLibrary(library: PersonalVoiceLibrary): void {
    this.personalVoices.set(library.voices);
    this.personalVoiceDefaultId.set(library.defaultVoiceId);
    this.personalVoiceLimit.set(library.voiceLimit);
    this.personalVoiceCanAdd.set(library.canAddVoice);
    this.personalVoicePaid.set(library.paid);
    this.personalVoiceAdmin.set(library.admin);
    this.applyPreferredRealEstateVoice();
  }

  private applyPreferredRealEstateVoice(): void {
    if (!this.isRealEstateSetup()
      || this.mode() !== 'new'
      || this.voiceSelectionTouched
      || this.draftStatus() === 'restored'
      || this.voiceChoice() !== 'default') return;
    const defaultVoiceId = this.personalVoiceDefaultId();
    if (!defaultVoiceId || !this.personalVoices().some((voice) => voice.id === defaultVoiceId)) return;
    this.voiceChoice.set('personal');
    this.personalVoiceId.set(defaultVoiceId);
    this.catalogVoiceId.set('');
  }

  private async setPersonalVoiceFile(file: File, knownDuration?: number): Promise<void> {
    this.voiceErrorMessage.set(null);
    const validationError = personalVoiceFileValidationError(file);
    if (validationError) {
      this.voiceErrorMessage.set(validationError);
      return;
    }
    try {
      const duration = knownDuration ?? await this.audioFileDuration(file);
      if (!Number.isFinite(duration) || duration < 20 || duration > 180) {
        this.voiceErrorMessage.set($localize`Use 20 seconds to 3 minutes of clear speech. Around 60–90 seconds works best.`);
        return;
      }
      this.personalVoiceFile.set(file);
      this.personalVoiceDurationSeconds.set(duration);
    } catch {
      this.voiceErrorMessage.set($localize`The recording duration could not be read. Try an MP3, WAV, M4A, OGG, or WebM file.`);
    }
  }

  private audioFileDuration(file: File): Promise<number> {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const audio = new Audio();
      const cleanup = () => {
        audio.onloadedmetadata = null;
        audio.onerror = null;
        URL.revokeObjectURL(url);
      };
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Audio metadata timed out.'));
      }, 10_000);
      audio.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        const duration = audio.duration;
        cleanup();
        Number.isFinite(duration) && duration > 0
          ? resolve(duration)
          : reject(new Error('Invalid audio duration.'));
      };
      audio.onerror = () => {
        window.clearTimeout(timeout);
        cleanup();
        reject(new Error('Audio metadata failed.'));
      };
      audio.preload = 'metadata';
      audio.src = url;
    });
  }

  private cleanupPersonalVoiceRecorder(): void {
    if (this.personalVoiceRecordingTimer) {
      clearInterval(this.personalVoiceRecordingTimer);
      this.personalVoiceRecordingTimer = null;
    }
    this.personalVoiceRecordingStream?.getTracks().forEach((track) => track.stop());
    this.personalVoiceRecordingStream = null;
    if (this.personalVoiceRecorder) {
      this.personalVoiceRecorder.ondataavailable = null;
      this.personalVoiceRecorder.onerror = null;
      this.personalVoiceRecorder.onstop = null;
    }
    this.personalVoiceRecorder = null;
    this.personalVoiceRecordingChunks = [];
    this.personalVoiceRecording.set(false);
    this.personalVoiceRecordingSeconds.set(0);
  }

  private personalVoiceErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof Error && error.message.trim()) return error.message;
    if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
      return error.message || fallback;
    }
    return fallback;
  }

  async loadAvailableCatalogVoices(): Promise<void> {
    if (this.catalogVoicesLoading()) return;
    this.catalogVoicesLoading.set(true);
    this.catalogVoicesError.set(null);
    try {
      this.availableCatalogVoiceIds.set(await this.atlasService.getAvailableAtlasCatalogVoices());
    } catch {
      this.availableCatalogVoiceIds.set(null);
      this.catalogVoicesError.set($localize`Available voices could not be loaded. Try again before choosing a voice.`);
    } finally {
      this.catalogVoicesLoading.set(false);
    }
  }

  private async loadExistingVoiceConfig(atlasId: string): Promise<void> {
    this.voiceConfigLoading.set(true);
    this.voiceErrorMessage.set(null);
    try {
      const config = await this.atlasService.getAtlasSpeechVoiceConfig(atlasId);
      if (this.selectedAtlasId() !== atlasId || this.mode() !== 'existing') return;
      this.initialVoiceConfig.set(config);
      if (config.source === 'catalog' && config.catalogVoiceId && stackNarratorVoiceById(config.catalogVoiceId)) {
        this.voiceChoice.set('catalog');
        this.catalogVoiceId.set(config.catalogVoiceId);
        this.personalVoiceId.set('');
      } else if (config.source === 'personal' && config.personalVoiceId) {
        this.voiceChoice.set('personal');
        this.personalVoiceId.set(config.personalVoiceId);
        this.catalogVoiceId.set('');
      } else if (config.source === 'designed') {
        this.voiceChoice.set('saved');
        this.catalogVoiceId.set('');
        this.personalVoiceId.set('');
      } else {
        this.voiceChoice.set('default');
        this.catalogVoiceId.set('');
        this.personalVoiceId.set('');
      }
    } catch (error) {
      if (this.selectedAtlasId() !== atlasId || this.mode() !== 'existing') return;
      this.initialVoiceConfig.set(null);
      this.voiceChoice.set('default');
      this.catalogVoiceId.set('');
      this.personalVoiceId.set('');
      this.voiceErrorMessage.set(error instanceof Error && error.message.trim()
        ? error.message
        : $localize`The saved conversation voice could not be loaded.`);
    } finally {
      if (this.selectedAtlasId() === atlasId) this.voiceConfigLoading.set(false);
    }
  }

  private async saveExistingVoiceIfChanged(atlasId: string): Promise<void> {
    const initial = this.initialVoiceConfig();
    if (this.voiceChoice() === 'saved') return;
    if (this.voiceChoice() === 'default') {
      if (initial?.source && initial.source !== 'default') {
        await this.atlasService.resetAtlasSpeechVoice(atlasId);
      }
      return;
    }
    if (this.voiceChoice() === 'personal') {
      const voiceId = this.personalVoiceId();
      if (voiceId && (initial?.source !== 'personal' || initial.personalVoiceId !== voiceId)) {
        await this.atlasService.selectAtlasPersonalVoice(atlasId, voiceId);
      }
      return;
    }
    const voiceId = this.catalogVoiceId();
    if (!voiceId) return;
    if (initial?.source !== 'catalog' || initial.catalogVoiceId !== voiceId) {
      await this.atlasService.selectAtlasCatalogVoice(atlasId, voiceId);
    }
  }

  private voicePreviewScript(): string {
    const subject = this.name().trim() || this.selectedAtlas()?.name || 'your LivingWiki guide';
    return `Hello, I’m ${subject}. Ask me a question and we’ll explore this story together.`;
  }

  private voiceAudioUrl(response: AtlasSpeechAudioResponse): string | null {
    if (response.audioUrl) return response.audioUrl;
    return response.audioBase64
      ? `data:${response.contentType || 'audio/mpeg'};base64,${response.audioBase64}`
      : null;
  }

  stopVoicePreview(pauseDesignedPreviews = true): void {
    if (pauseDesignedPreviews) this.voiceDesigner()?.pausePreviews();
    this.previewRun += 1;
    if (this.previewAudio) {
      this.previewAudio.pause();
      this.previewAudio.currentTime = 0;
      this.previewAudio.onended = null;
      this.previewAudio.onerror = null;
      this.previewAudio = null;
    }
    this.voicePreviewLoadingKey.set(null);
    this.voicePreviewPlayingKey.set(null);
  }
}
