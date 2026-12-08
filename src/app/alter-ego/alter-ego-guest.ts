import {
  Component,
  computed,
  OnInit,
  OnDestroy,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TalkingCardConversationComponent } from '../talking-card-conversation/talking-card-conversation';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { AlterEgoResult } from './alter-ego-result';
import {
  ALTER_EGO_PRIVACY,
  type AlterEgoCredential,
  type AlterEgoSettings,
  type AlterEgoTurn,
} from '../../../functions/src/alter-ego-model';
@Component({
  selector: 'app-alter-ego-guest',
  standalone: true,
  imports: [FormsModule, TalkingCardConversationComponent, AlterEgoResult],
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
          @if (!credential()) {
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
              <label
                >Your portrait photo (required)<input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  [disabled]="busy()"
                  (change)="choosePhoto($event)"
              /></label>
              @if (photo()) {
                <img class="ego-selfie" [src]="photo()" alt="Your selected portrait" /><button
                  type="button"
                  (click)="photo.set('')"
                >
                  Remove photo
                </button>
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
              <button
                class="ego-primary"
                type="submit"
                [disabled]="busy() || !photo() || !consent || !name.trim()"
              >
                {{ busy() ? 'Preparing your interview…' : 'Begin my character interview' }}
              </button>
            </form>
          } @else if (view()?.status === 'ready') {
            <app-alter-ego-result [view]="view()" />
            <p role="status">
              {{
                view()?.emailStatus === 'sent'
                  ? 'Your card was emailed.'
                  : view()?.emailStatus === 'uncertain'
                    ? 'Your card is ready. Email delivery is awaiting confirmation; download your copy here.'
                    : view()?.emailStatus === 'failed'
                      ? 'Your card is ready, but email delivery failed.'
                      : 'Your card is ready. Preparing your email…'
              }}
            </p>
            @if (view()?.emailStatus === 'failed') {
              <button type="button" [disabled]="busy()" (click)="retryEmail()">
                Retry email delivery
              </button>
            }
          } @else if (view()?.status === 'generating' || view()?.status === 'queued') {
            <div class="ego-progress" role="status">
              <span class="material-symbols-outlined">auto_awesome</span>
              <h2>Creating both sides of your card…</h2>
              <p>
                Your interview is complete. You can leave this page; we will email your souvenir
                when it is ready.
              </p>
            </div>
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
          @if (credential()) {
            <button class="ego-delete" type="button" [disabled]="busy()" (click)="remove()">
              Delete my private session and images
            </button>
          }
        </section>
      </div>
    }`,
  styleUrl: './alter-ego.css',
})
export class AlterEgoGuest implements OnInit, OnDestroy {
  readonly api = inject(AlterEgoService);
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
  readonly privacy = ALTER_EGO_PRIVACY;
  name = '';
  email = '';
  consent = false;
  readonly photo = signal('');
  readonly credential = signal<AlterEgoCredential | null>(null);
  readonly talking = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly view = signal<AlterEgoView | null>(null);
  readonly turns = signal<AlterEgoTurn[]>([]);
  readonly interrupted = signal(false);
  readonly missing = signal<string[]>([]);
  private timer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private language = 'en';
  private storageKey() {
    return `livingwiki:alter-ego:${this.boardId()}:${this.cardId()}`;
  }
  async ngOnInit() {
    if (typeof sessionStorage === 'undefined') return;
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
    }
  }
  greeting() {
    return this.turns().length
      ? `Welcome back. Let us continue. ${this.missing()[0] || 'Pick up the approved interview where we paused.'}`
      : `${this.openingMessage()} ${this.effectiveSettings().questions[0].text}`;
  }
  async choosePhoto(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.error.set('');
    if (
      file.size > 4 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    ) {
      this.error.set('Choose a JPEG, PNG or WebP portrait under 4 MB.');
      return;
    }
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
    }
  }
  async start() {
    if (this.busy() || !this.photo() || !this.consent || !this.name.trim()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const c = await this.api.create(this.boardId(), this.cardId(), this.name, this.photo());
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
    if (!c || this.destroyed) return;
    try {
      let v = await this.api.read(c);
      if (v.status === 'ready' && !this.view()?.images) v = await this.api.read(c, true);
      else if (this.view()?.images) v = { ...v, images: this.view()!.images };
      if (this.destroyed) return;
      this.view.set(v);
      if (
        ['queued', 'generating'].includes(v.status) ||
        (v.status === 'ready' && ['pending', 'sending'].includes(v.emailStatus))
      )
        this.timer = setTimeout(() => void this.poll(), 4000);
    } catch (e) {
      if (!this.destroyed) {
        this.error.set(this.message(e));
        this.timer = setTimeout(() => void this.poll(), 10000);
      }
    }
  }
  async retryEmail() {
    const c = this.credential();
    if (!c) return;
    this.busy.set(true);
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
  }
}
