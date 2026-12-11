import { Component, OnInit, inject, signal } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { InterviewService, type InterviewView } from './interview.service';
import { CardProgress } from '../card-progress/card-progress';
@Component({
  selector: 'app-interview-recap',
  imports: [CardProgress],
  styleUrl: './interview.css',
  template: `<main style="max-width:760px;margin:40px auto;padding:24px">
    <a href="/">LivingWiki</a>
    @if (removed()) {
      <p class="notice" role="status">
        Your saved interview and contact details were deleted. Combined findings are being updated.
      </p>
    } @else if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    } @else if (view(); as interview) {
      <p class="eyebrow">YOUR PRIVATE INTERVIEW RECAP</p>
      <h1>{{ interview.title }}</h1>
      <p class="lead">Hi {{ interview.name }}. Here is your personal recap.</p>
      <section class="summary">
        <h2>Your summary</h2>
        <p>
          {{
            interview.summary?.text || 'Your summary is being prepared. Your transcript is saved.'
          }}
        </p>
      </section>
      @for (answer of interview.summary?.answers || []; track answer.questionId) {
        <article class="answer">
          <h3>{{ question(answer.questionId) }}</h3>
          <p>{{ answer.text }}</p>
        </article>
      }
      <h2>Full conversation transcript</h2>
      @for (turn of interview.turns; track turn.id) {
        <article class="transcript-message" [class.user]="turn.role === 'user'">
          <header>{{ turn.role === 'user' ? interview.name : 'Interviewer' }}</header>
          {{ turn.text }}
        </article>
      }
      @if (confirmDelete()) {
        <p class="notice">
          Delete this saved interview, its name, email and transcript? It will be removed from
          combined findings.
        </p>
        <div class="actions">
          <button type="button" [disabled]="removing()" (click)="confirmDelete.set(false)">
            Keep interview</button
          ><button class="danger" type="button" [disabled]="removing()" (click)="remove()">
            Delete my interview
          </button>
        </div>
      } @else {
        <button class="danger" type="button" (click)="confirmDelete.set(true)">
          Delete my saved interview
        </button>
      }
    } @else {
      <app-card-progress
        label="Opening your private recap…"
        detail="Loading only your own interview and its complete transcript."
      />
    }
  </main>`,
})
export class InterviewRecap implements OnInit {
  private readonly api = inject(InterviewService);
  private readonly route = inject(ActivatedRoute);
  private readonly meta = inject(Meta);
  readonly view = signal<InterviewView | null>(null);
  readonly error = signal('');
  readonly removed = signal(false);
  readonly removing = signal(false);
  readonly confirmDelete = signal(false);
  private credential = { sessionId: '', key: '' };
  async ngOnInit() {
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow, noarchive' });
    this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
    this.credential = {
      sessionId: this.route.snapshot.paramMap.get('sessionId') || '',
      key: new URLSearchParams(this.route.snapshot.fragment || '').get('key') || '',
    };
    try {
      this.view.set(await this.api.readAll(this.credential));
    } catch {
      this.error.set(
        'This private recap link is invalid, expired or deleted. Your emailed transcript remains available in your own inbox.',
      );
    }
  }
  async remove() {
    if (!this.confirmDelete() || this.removing()) return;
    this.removing.set(true);
    try {
      await this.api.call('remove', this.credential);
      this.view.set(null);
      this.removed.set(true);
    } catch {
      this.error.set('The interview could not be deleted. Please retry.');
    } finally {
      this.removing.set(false);
    }
  }
  question(id: string) {
    return this.view()?.settings.questions.find((q) => q.id === id)?.text || id;
  }
}
