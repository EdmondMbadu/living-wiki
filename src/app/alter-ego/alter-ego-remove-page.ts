import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Meta } from '@angular/platform-browser';
import { AlterEgoBoardService } from './alter-ego-board.service';
import { CardProgress } from '../card-progress/card-progress';
@Component({
  selector: 'app-alter-ego-remove-page',
  imports: [CardProgress],
  template: `<main class="ego-private-page">
    <a href="/">LivingWiki</a>
    <h1>Remove my Alter Ego board card</h1>
    <p>
      This removes your character card from the board. Downloaded and emailed copies remain with
      their recipients.
    </p>
    @if (done()) {
      <app-card-progress
        state="success"
        label="Your board card was removed"
        detail="It will no longer appear in the board’s collection."
      />
    } @else {
      <button type="button" [disabled]="busy()" (click)="remove()">
        {{ busy() ? 'Removing your card…' : 'Remove my board card' }}
      </button>
      @if (error()) {
        <p role="alert">{{ error() }}</p>
      }
    }
  </main>`,
  styleUrl: './alter-ego.css',
})
export class AlterEgoRemovePage {
  private route = inject(ActivatedRoute);
  private api = inject(AlterEgoBoardService);
  private meta = inject(Meta);
  busy = signal(false);
  done = signal(false);
  error = signal('');
  constructor() {
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow, noarchive' });
    this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
  }
  async remove() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const key = new URLSearchParams(this.route.snapshot.fragment || '').get('key') || '';
      await this.api.withdraw(this.route.snapshot.paramMap.get('publicationId') || '', key);
      this.done.set(true);
    } catch {
      this.error.set(
        'This removal link is invalid or temporarily unavailable. Please retry or contact the board owner.',
      );
    } finally {
      this.busy.set(false);
    }
  }
}
