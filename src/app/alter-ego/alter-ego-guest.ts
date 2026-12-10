import { TalkingCardSwitcher } from '../talking-card-conversation/talking-card-switcher';
import { TalkingCardTransferService } from '../talking-card-conversation/talking-card-transfer.service';
import type { TalkingCardPeer } from '../../../functions/src/talking-card-transfer-model';
import { CardProgress } from '../card-progress/card-progress';
import {
  Component,
  computed,
  effect,
  OnInit,
  OnDestroy,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../auth.service';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { AlterEgoResult } from './alter-ego-result';
import { AlterEgoPhoto } from './alter-ego-photo';
import {
  ALTER_EGO_PRIVACY,
  type AlterEgoCredential,
  type AlterEgoSettings,
  type AlterEgoTurn,
} from '../../../functions/src/alter-ego-model';
@Component({
  selector: 'app-alter-ego-guest',
  standalone: true,
  imports: [
    TalkingCardSwitcher,
    FormsModule,
    TalkingCardConversationComponent,
    AlterEgoResult,
    AlterEgoPhoto,
    CardProgress,
  ],
  template: ` @if (talking() && credential(); as session) {
      <app-talking-card-conversation
        [atlasId]="atlasId()"
        [boardId]="boardId()"
        [cardId]="cardId()"
        [cardTitle]="hostName()"
        [imageUrl]="hostImage()"
        [openingMessage]="greeting()"
        [alterEgoSession]="session"
        [alterEgoSettings]="effectiveSettings()"
        [initialAlterEgoTurns]="turns()"
        [publicVoiceCredits]="publicVoiceCredits()"
        (alterEgoFinished)="finished($event)"
        (alterEgoTransferred)="transferInterview($event)"
        (closed)="talking.set(false)"
      />
    } @else {
      <div class="ego-backdrop">
        <section
          class="ego-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ego-title"
          (keydown.escape)="dismiss()"
        >
          <button
            class="ego-close"
            type="button"
            aria-label="Close character experience"
            (click)="dismiss()"
          >
            ×
          </button>
          <p class="ego-eyebrow">LIVINGWIKI · ALTER EGO CARD</p>
          <h1 id="ego-title">{{ settings().title }}</h1>
          @if (hostImage()) {
            <img class="ego-host" [src]="hostImage()" [alt]="hostName()" />
          }
          <p>
            Talk with {{ hostName() }}. Discover your fictional character. Keep a card that is yours
            on both sides.
          </p>
          <app-talking-card-switcher [peers]="transferPeers()" [busy]="busy()" [error]="transferError()" (selected)="switchGuide($event)" (retry)="loadTransferPeers()" />
          @if (busy()) {
            <app-card-progress
              [label]="operation()"
              detail="Please wait for this step to finish. Your progress is kept in this private session."
            />
          }
          @if (connectionIssue()) {
            <app-card-progress
              state="waiting"
              label="Connection interrupted"
              [detail]="connectionIssue()"
            />
          }
          @if (restoring()) {
            <app-card-progress
              label="Opening your private session…"
              detail="Checking for a saved interview or finished card."
            />
          } @else if (!credential()) {
            <form (submit)="$event.preventDefault(); start()">
              <label
                >Display name<input
                  name="egoName"
                  maxlength="40"
                  required
                  [(ngModel)]="name"
                  autocomplete="nickname"
                  [disabled]="busy()"
              /></label>
              @if (accountName()) {
                <p class="ego-hint">From your account. You can change it for this card.</p>
              }
              <app-alter-ego-photo
                [photo]="photo()"
                [disabled]="busy() || photoReading()"
                (selected)="choosePhoto($event)"
                (removed)="photo.set('')"
              />
              @if (photoReading()) {
                <app-card-progress
                  label="Reading your photo…"
                  detail="Preparing the portrait preview on this device."
                />
              }
              <p class="ego-privacy">{{ privacy }}</p>
              <p class="ego-hint">
                Use a clear photo of yourself with one face. We create the fictional traits from
                your answers, never your appearance.
              </p>
              <label class="ego-consent"
                ><input
                  type="checkbox"
                  name="egoConsent"
                  [(ngModel)]="consent"
                  [disabled]="busy()"
                />
                I am the person in the photo and agree to this use for my entertainment
                souvenir.</label
              >
              <label class="ego-consent"><input type="checkbox" name="egoPublicationConsent" [(ngModel)]="publicationConsent" [disabled]="busy()" />I agree that my finished fictional character card and chosen display name will be added automatically to this board, visible to people who can view it. I can remove my card using the link provided.</label>
              <button
                class="ego-primary"
                type="submit"
                [disabled]="busy() || photoReading() || !photo() || !consent || !publicationConsent || !name.trim()"
              >
                {{ busy() ? 'Preparing your interview…' : 'Begin my character interview' }}
              </button>
            </form>
          } @else if (view()?.status === 'unavailable') {
            <app-card-progress
              state="error"
              label="This private session is no longer available"
              detail="It may have expired or been deleted. Close this window and start a new character experience."
            />
          } @else if (view()?.status === 'ready') {
            @if (imageLoading()) {
              <app-card-progress
                label="Loading both card sides…"
                detail="Preparing your portrait, stats and downloads."
              />
            }
            @if (!busy()) {
              <app-card-progress
                [state]="emailProgressState()"
                [label]="emailProgressLabel()"
                [detail]="emailProgressDetail()"
              />
            }
            @if (view()?.emailStatus === 'failed') {
              <button type="button" [disabled]="busy()" (click)="retryEmail()">
                Retry email delivery
              </button>
            }
            <app-alter-ego-result [view]="view()" />
          } @else if (view()?.status === 'generating' || view()?.status === 'queued') {
            <app-card-progress
              [state]="view()?.status === 'queued' ? 'waiting' : 'working'"
              [label]="
                view()?.status === 'queued'
                  ? 'Your artwork is queued'
                  : 'Creating your portrait and both card sides…'
              "
              detail="Image generation can take a few minutes. You can leave this page; we will email your card when it is ready."
            />
            <ol class="ego-stages" aria-label="Souvenir progress">
              <li class="is-done">✓ Interview complete</li>
              <li class="is-active">
                {{
                  view()?.status === 'queued' ? 'Artwork waiting to start' : 'Artwork in progress'
                }}
              </li>
              <li>Email follows when artwork is ready</li>
            </ol>
            @if (lastChecked()) {
              <p class="ego-hint">Last checked: {{ lastChecked() }} · checks every 4 seconds.</p>
            }
            <button type="button" [disabled]="checking()" (click)="checkNow()">
              {{ checking() ? 'Checking status…' : 'Check status now' }}
            </button>
          } @else {
            <p>
              {{
                view()?.status === 'failed'
                  ? 'Your artwork was interrupted. Your interview is saved; retry below before your photo expires.'
                  : interrupted()
                    ? 'Your interview was paused. You can pick up where you left off.'
                    : 'Your interview is saved. Ready to meet your alter ego?'
              }}
            </p>
            @if (view()?.status !== 'failed') {
              <button type="button" [disabled]="busy()" (click)="talking.set(true)">
                Continue interview
              </button>
            }
            @if (turns().length || view()?.status === 'failed') {
              <form (submit)="$event.preventDefault(); complete()">
                <label
                  >Deliver my card to<input
                    name="egoEmail"
                    type="email"
                    required
                    [(ngModel)]="email"
                    autocomplete="email"
                    [disabled]="busy()"
                /></label>
                <p class="ego-hint">
                  Used only to deliver this card. No marketing signup or creator contact list.
                </p>
                <button class="ego-primary" [disabled]="busy() || !email.trim()">
                  {{
                    busy()
                      ? 'Preparing your character…'
                      : view()?.status === 'failed'
                        ? 'Retry artwork & email'
                        : 'Create & email my card'
                  }}
                </button>
              </form>
            }
          }
          @if (error() || view()?.error) {
            <p role="alert" class="ego-error">{{ error() || view()?.error }}</p>
          }
          @if (credential() && view()?.status !== 'unavailable') {
            <button class="ego-delete" type="button" [disabled]="busy()" (click)="remove()">
              Delete my session, images and board card
            </button>
          }
        </section>
      </div>
    }`,
  styleUrl: './alter-ego.css',
})
export class AlterEgoGuest implements OnInit, OnDestroy {
  readonly api = inject(AlterEgoService);
  private readonly auth = inject(AuthService);
  readonly accountName = computed(() => {
    const user = this.auth.user();
    return user && !user.isAnonymous ? this.auth.displayName().trim().slice(0, 40) : '';
  });
  readonly boardId = input.required<string>();
  readonly cardId = input.required<string>();
  readonly atlasId = input.required<string>();
  readonly hostName = input.required<string>();
  readonly hostImage = input('');
  readonly openingMessage = input('');
  readonly publicVoiceCredits = input(false);
  readonly settings = input.required<AlterEgoSettings>();
  readonly sessionSettings = signal<AlterEgoSettings | null>(null);
  readonly effectiveSettings = computed(() => this.sessionSettings() || this.settings());
  readonly closed = output<void>();
  readonly peerRequested=output<string>();
  private readonly transfers=inject(TalkingCardTransferService);
  readonly transferPeers=signal<TalkingCardPeer[]>([]);
  readonly transferError=signal('');
  private transferringOut=false;
  async loadTransferPeers(){try{const peers=await this.transfers.directory(this.boardId(),this.cardId());if(!this.destroyed)this.transferPeers.set(peers);}catch{/* Setup remains available when the optional directory fails. */}}
  async switchGuide(cardId:string){
    if(this.busy()||this.photoReading())return;
    this.busy.set(true);this.operation.set('Connecting to another guide…');this.transferError.set('');
    try{
      const {peer,source}=await this.transfers.prepare(this.boardId(),this.cardId(),cardId);
      if(this.destroyed)return;
      this.transfers.stage(this.boardId(),this.cardId(),peer,source.name,'text','en',{messages:[],transcript:[],voiceSessions:[],textSessions:[],threadId:null},'',true);
      this.transferringOut=true;this.peerRequested.emit(cardId);
    }catch{if(!this.destroyed)this.transferError.set('This guide could not be opened. Please try again.');}
    finally{if(!this.destroyed)this.busy.set(false);}
  }
  async transferInterview(value:{cardId:string;turns:AlterEgoTurn[];language:string}){
    this.transferringOut=true;this.error.set('');
    await this.finished({turns:value.turns,interrupted:true,language:value.language});
    if(this.error()){this.transferringOut=false;this.transfers.cancel();return;}
    if(!this.destroyed)this.peerRequested.emit(value.cardId);
  }
  readonly privacy = ALTER_EGO_PRIVACY;
  name = '';
  email = '';
  consent = false;
  publicationConsent = false;
  readonly photo = signal('');
  readonly credential = signal<AlterEgoCredential | null>(null);
  readonly talking = signal(false);
  readonly busy = signal(false);
  readonly operation = signal('Preparing your session…');
  readonly restoring = signal(true);
  readonly photoReading = signal(false);
  readonly checking = signal(false);
  readonly imageLoading = signal(false);
  readonly connectionIssue = signal('');
  readonly lastChecked = signal('');
  readonly emailProgressState = computed(() =>
    this.view()?.emailStatus === 'sent'
      ? 'success'
      : this.view()?.emailStatus === 'failed'
        ? 'error'
        : this.view()?.emailStatus === 'uncertain'
          ? 'notice'
          : this.view()?.emailStatus === 'sending'
            ? 'working'
            : 'waiting',
  );
  readonly emailProgressLabel = computed(() =>
    this.view()?.emailStatus === 'sent'
      ? 'Your card was emailed'
      : this.view()?.emailStatus === 'failed'
        ? 'Email delivery failed'
        : this.view()?.emailStatus === 'uncertain'
          ? 'Email confirmation unavailable'
          : this.view()?.emailStatus === 'sending'
            ? 'Sending your card by email…'
            : 'Your email is queued',
  );
  readonly emailProgressDetail = computed(() =>
    this.view()?.emailStatus === 'sent'
      ? 'The email service accepted your card. Check your inbox and spam folder.'
      : this.view()?.emailStatus === 'failed'
        ? 'Your card is ready. Download it below or use Retry email delivery.'
        : this.view()?.emailStatus === 'uncertain'
          ? 'Your card is ready to download. We will not automatically resend an unconfirmed email, to avoid duplicates.'
          : 'Your artwork is ready and safe to download. Waiting for the email service to confirm submission.',
  );
  readonly error = signal('');
  readonly view = signal<AlterEgoView | null>(null);
  readonly turns = signal<AlterEgoTurn[]>([]);
  readonly interrupted = signal(false);
  readonly missing = signal<string[]>([]);
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private language = 'en';
  constructor() {
    effect(() => {
      const name = this.accountName();
      if (name && !this.name.trim()) this.name = name;
    });
  }
  private storageKey() {
    return `livingwiki:alter-ego:${this.boardId()}:${this.cardId()}`;
  }
  async ngOnInit() {
    void this.loadTransferPeers();
    if (typeof sessionStorage === 'undefined') {
      this.restoring.set(false);
      return;
    }
    try {
      const raw = sessionStorage.getItem(this.storageKey());
      if (!raw) return;
      const c = JSON.parse(raw) as AlterEgoCredential;
      const view = await this.api.read(c, false, true);
      if (this.destroyed) return;
      this.credential.set(c);
      this.sessionSettings.set(view.settings);
      this.view.set(view);
      if (view.turns) this.turns.set(view.turns);
      if (view.status === 'ready' || view.status === 'queued' || view.status === 'generating')
        await this.poll();
    } catch {
      sessionStorage.removeItem(this.storageKey());
    } finally {
      this.restoring.set(false);
    }
  }
  greeting() {
    return this.turns().length
      ? `Welcome back. Let us continue. ${this.missing()[0] || 'Pick up the approved interview where we paused.'}`
      : `${this.openingMessage()} ${this.effectiveSettings().questions[0].text}`;
  }
  async choosePhoto(file: File) {
    if (this.busy() || this.photoReading()) return;
    this.error.set('');
    if (
      file.size > 4 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    ) {
      this.error.set('Choose a JPEG, PNG or WebP portrait under 4 MB.');
      return;
    }
    this.photo.set('');
    this.photoReading.set(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject();
        r.readAsDataURL(file);
      });
      this.photo.set(data);
    } catch {
      this.error.set('Your photo could not be read. Please try another.');
    } finally {
      this.photoReading.set(false);
    }
  }
  async start() {
    if (this.busy() || this.photoReading() || !this.photo() || !this.consent || !this.publicationConsent || !this.name.trim())
      return;
    this.operation.set('Uploading your photo and creating a private session…');
    this.busy.set(true);
    this.error.set('');
    try {
      const c = await this.api.create(this.boardId(), this.cardId(), this.name, this.photo(), this.publicationConsent);
      if (this.destroyed) {
        await this.api.delete(c);
        return;
      }
      this.credential.set(c);
      this.sessionSettings.set(c.settings);
      try {
        sessionStorage.setItem(this.storageKey(), JSON.stringify(c));
      } catch {}
      this.photo.set('');
      this.talking.set(true);
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async finished(value: { turns: AlterEgoTurn[]; interrupted: boolean; language?: string }) {
    this.turns.set(value.turns);
    this.language = value.language || 'en';
    this.interrupted.set(value.interrupted);
    this.talking.set(false);
    const c = this.credential();
    if (c) {
      this.operation.set('Saving your interview…');
      this.busy.set(true);
      try {
        const saved = await this.api.save(c, value.turns);
        this.missing.set(saved.missingQuestions);
      } catch {
        this.error.set('Your interview remains in this tab. You can continue or create your card.');
      } finally {
        this.busy.set(false);
      }
    }
  }
  async complete() {
    const c = this.credential();
    if (!c || this.busy()) return;
    this.operation.set('Checking your answers and preparing your character…');
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.complete(c, this.email, this.turns(), this.language);
      await this.poll();
    } catch (e) {
      const details = (
        e as {
          details?: {
            missingQuestions?: string[];
          };
        }
      )?.details;
      if (details?.missingQuestions) this.missing.set(details.missingQuestions);
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async poll() {
    const c = this.credential();
    if (!c || this.destroyed || this.checking()) return;
    this.checking.set(true);
    try {
      let v = await this.api.read(c);
      this.connectionIssue.set('');
      this.lastChecked.set(new Date().toLocaleTimeString());
      if (v.status === 'ready' && !this.view()?.images) {
        this.view.set(v);
        this.imageLoading.set(true);
        v = await this.api.read(c, true);
      } else if (this.view()?.images) v = { ...v, images: this.view()!.images };
      if (this.destroyed) return;
      this.view.set(v);
      if (
        ['queued', 'generating'].includes(v.status) ||
        (v.status === 'ready' && (['pending', 'sending'].includes(v.emailStatus) || ['pending','awaiting','retry','publishing'].includes(v.publicationStatus || '')))
      )
        this.timer = setTimeout(() => void this.poll(), 4000);
    } catch (e) {
      if (!this.destroyed) {
        const code = (e as { code?: string })?.code;
        if (
          code === 'functions/not-found' ||
          code === 'functions/permission-denied' ||
          code === 'functions/unauthenticated'
        ) {
          this.connectionIssue.set('');
          this.view.update((view) => (view ? { ...view, status: 'unavailable', error: '' } : null));
          return;
        }
        this.connectionIssue.set(
          'Rechecking in 10 seconds. You can keep this page open while the connection recovers.',
        );
        this.timer = setTimeout(() => void this.poll(), 10000);
      }
    } finally {
      this.checking.set(false);
      this.imageLoading.set(false);
    }
  }
  checkNow() {
    clearTimeout(this.timer);
    void this.poll();
  }
  async retryEmail() {
    const c = this.credential();
    if (!c || this.busy()) return;
    this.operation.set('Retrying email delivery…');
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.retryEmail(c);
      await this.poll();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  async remove() {
    const c = this.credential();
    if (!c || this.busy()) return;
    this.operation.set('Deleting your private session…');
    this.busy.set(true);
    try {
      await this.api.delete(c);
      try {
        sessionStorage.removeItem(this.storageKey());
      } catch {}
      this.credential.set(null);
      this.turns.set([]);
      this.view.set(null);
      this.closed.emit();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }
  dismiss() {
    if (!this.busy()) this.closed.emit();
  }
  private message(e: unknown) {
    return e instanceof Error
      ? e.message
      : 'The character experience could not continue. Please try again.';
  }
  ngOnDestroy() {
    this.destroyed = true;
    clearTimeout(this.timer);
    this.photo.set('');
    if(!this.transferringOut)this.transfers.clear();
  }
}
