import { Component, computed, input, OnDestroy, signal } from '@angular/core';
import type { ReviewExpert, ReviewProgress } from '../../../functions/src/mastermind-model';

@Component({
  selector: 'app-mastermind-progress',
  template: `
    @if (step() === 3 && target()) {
      <div class="portraits" aria-hidden="true">
        @for (person of people(); track person.cardId; let last = $last) {
          <span class="portrait" [class.destination]="last">
            {{ person.name.charAt(0) }}
            @if (person.imageUrl) {
              <img
                [src]="person.imageUrl"
                alt=""
                referrerpolicy="no-referrer"
                (error)="$any($event.target).hidden = true"
              />
            }
          </span>
          @if (!last) {
            <span class="route"
              ><i></i><i></i><i></i
              ><span class="material-symbols-outlined">arrow_forward</span></span
            >
          }
        }
      </div>
    }
    <div class="copy" role="status" aria-live="polite" aria-atomic="true">
      <h2>{{ title() }}</h2>
      @if (detail()) {
        <p>{{ detail() }}</p>
      }
    </div>
    <div
      class="bar"
      role="progressbar"
      [attr.aria-label]="title()"
      [attr.aria-valuenow]="amount()"
      [attr.aria-valuetext]="counter() || null"
      aria-valuemin="0"
      aria-valuemax="100"
      [class.pending]="amount() === null"
    >
      <span [style.width.%]="amount()"></span>
    </div>
    <div class="meta">
      <strong>{{ counter() || stageName() }}</strong>
      <span>{{ time() }} elapsed</span>
    </div>
    @if (step() === 1 || step() === 2 || (step() === 3 && initial())) {
      <ol aria-label="Review progress">
        @for (item of [file() ? 'Upload' : 'Save', 'Read', 'Chat']; track $index) {
          <li
            [class.done]="step() > $index + 1"
            [attr.aria-current]="step() === $index + 1 ? 'step' : null"
          >
            <b aria-hidden="true">{{ step() > $index + 1 ? '✓' : $index + 1 }}</b
            >{{ item }}
          </li>
        }
      </ol>
    }
  `,
  styleUrl: './mastermind-progress.css',
})
export class MastermindProgress implements OnDestroy {
  readonly step = input(0);
  readonly label = input('');
  readonly file = input(false);
  readonly initial = input(false);
  readonly from = input<ReviewExpert | null>(null);
  readonly target = input<ReviewExpert | null>(null);
  readonly update = input<ReviewProgress | null>(null);
  readonly uploaded = input<number | null>(null);
  readonly leaving = input(false);
  readonly voice = input(false);
  readonly people = computed(() =>
    [this.from(), this.target()].filter((p): p is ReviewExpert => !!p),
  );
  private readonly seconds = signal(0);
  private readonly timer = setInterval(() => this.seconds.update((n) => n + 1), 1000);
  readonly time = computed(
    () => Math.floor(this.seconds() / 60) + ':' + String(this.seconds() % 60).padStart(2, '0'),
  );
  readonly title = computed(() => {
    const stage = this.update()?.stage;
    const name = this.target()?.name;
    if (this.leaving()) return 'Wrapping up with ' + (this.from()?.name || 'your advisor');
    if (this.step() === 3 && name) {
      if (stage === 'retry') return 'Reconnecting to ' + name;
      if (stage === 'assessment')
        return name + (this.file() ? ' is reviewing your document' : ' is reviewing your idea');
      if (stage === 'joining') return 'Opening your chat with ' + name;
      return 'Connecting to ' + name;
    }
    switch (stage) {
      case 'pages':
        return 'Reading the text';
      case 'visual':
        return 'Checking images and diagrams';
      case 'retry':
        return 'Retrying a section';
      case 'saving':
        return 'Saving your private review';
      default:
        return this.label();
    }
  });
  readonly detail = computed(() => {
    if (this.step() === 3) {
      if (this.leaving()) return 'Saving your conversation before the next advisor joins.';
      if (this.from())
        return (
          'Your document and conversation stay together. ' +
          (this.voice()
            ? 'Voice will reconnect automatically.'
            : 'Your chat will open automatically.')
        );
      return this.initial()
        ? 'Your chat will open as soon as the first assessment is ready.'
        : 'Opening your saved review and conversation.';
    }
    if (this.step() === 2) {
      if (this.update()?.stage === 'retry')
        return 'Your upload is safe. Only the interrupted section is being retried.';
      if (this.update()?.stage === 'visual')
        return 'Your file is saved. Scans and illustrations can take a little longer to read.';
      if (this.update()?.stage === 'saving')
        return 'Organizing the source references for your advisors.';
      return this.file()
        ? 'Upload complete. Your chat will open automatically.'
        : 'Your idea is saved. Your chat will open automatically.';
    }
    return this.step() === 1 ? 'Keep this window open while your private review starts.' : '';
  });
  readonly amount = computed(() => {
    if (this.step() === 1) return this.uploaded();
    const p = this.update();
    if (!p?.total || p.completed == null) return null;
    return Math.round((100 * p.completed) / p.total);
  });
  readonly counter = computed(() => {
    const p = this.update();
    if (this.step() === 1 && this.uploaded() !== null) return this.uploaded() + '% uploaded';
    if (p?.total && p.completed != null)
      return p.completed + ' of ' + p.total + (p.total === 1 ? ' page checked' : ' pages checked');
    return '';
  });
  readonly stageName = computed(() => {
    if (this.leaving()) return 'Saving conversation';
    if (this.step() === 3)
      return this.update()?.stage === 'joining'
        ? 'Joining chat'
        : this.from()
          ? 'Switching advisors'
          : 'Preparing chat';
    if (this.step() === 2)
      return this.update()?.stage === 'saving' ? 'Saving references' : 'Reading';
    return this.step() === 1 ? 'Starting review' : 'In progress';
  });
  ngOnDestroy() {
    clearInterval(this.timer);
  }
}
