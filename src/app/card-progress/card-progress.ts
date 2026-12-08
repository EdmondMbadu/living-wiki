import { Component, computed, effect, input, OnDestroy, signal } from '@angular/core';

/** Shared, truthful activity feedback for all conversational card experiences. */
@Component({
  selector: 'app-card-progress',
  standalone: true,
  template: `<div
    class="card-progress"
    [attr.data-state]="state()"
    [attr.role]="state() === 'error' ? 'alert' : 'status'"
    aria-live="polite"
    [attr.aria-busy]="active()"
  >
    <span class="card-progress__marker" [class.is-spinning]="active()" aria-hidden="true">{{
      active() ? '' : state() === 'success' ? '✓' : state() === 'error' ? '!' : 'i'
    }}</span>
    <div class="card-progress__copy">
      <span class="card-progress__state">{{ badge() }}</span>
      <strong>{{ label() }}</strong>
      @if (detail()) {
        <p>{{ detail() }}</p>
      }
      @if (active() && elapsed() >= 30) {
        <p class="card-progress__slow">Taking longer than usual. You can keep waiting.</p>
      }
    </div>
    @if (active()) {
      <span class="card-progress__elapsed" aria-hidden="true">{{ time() }} elapsed</span>
    }
  </div>`,
  styleUrl: './card-progress.css',
})
export class CardProgress implements OnDestroy {
  readonly label = input('Working…');
  readonly detail = input('');
  readonly state = input<'working' | 'waiting' | 'success' | 'error' | 'notice'>('working');
  readonly active = computed(() => this.state() === 'working' || this.state() === 'waiting');
  readonly badge = computed(
    () =>
      ({
        working: 'In progress',
        waiting: 'Waiting',
        success: 'Complete',
        error: 'Needs attention',
        notice: 'Not confirmed',
      })[this.state()],
  );
  readonly elapsed = signal(0);
  readonly time = computed(
    () => `${Math.floor(this.elapsed() / 60)}:${String(this.elapsed() % 60).padStart(2, '0')}`,
  );
  private timer?: ReturnType<typeof setInterval>;
  constructor() {
    effect(() => {
      this.label();
      const active = this.active();
      clearInterval(this.timer);
      this.elapsed.set(0);
      if (active)
        this.timer = setInterval(() => this.elapsed.update((seconds) => seconds + 1), 1000);
    });
  }
  ngOnDestroy() {
    clearInterval(this.timer);
  }
}
