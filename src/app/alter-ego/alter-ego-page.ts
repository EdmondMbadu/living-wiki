import { CardProgress } from '../card-progress/card-progress';
import { Meta } from '@angular/platform-browser';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { AlterEgoResult } from './alter-ego-result';
@Component({
  selector: 'app-alter-ego-page',
  standalone: true,
  imports: [AlterEgoResult, CardProgress],
  template: `<main class="ego-private-page">
    <a href="/">LivingWiki</a>
    @if (error()) {
      <app-card-progress
        [state]="deleted() ? 'success' : 'error'"
        [label]="deleted() ? 'Your private card was deleted' : 'Unable to open your private card'"
        [detail]="error()"
      />
    } @else if (view()) {
      <app-alter-ego-result [view]="view()" />
      @if (deleting()) {
        <app-card-progress
          label="Deleting your private web result…"
          detail="Removing the stored card and images."
        />
      }
      <button type="button" [disabled]="deleting()" (click)="remove()">
        Delete my web result and board card
      </button>
    } @else {
      <app-card-progress
        label="Opening your private card…"
        detail="Loading both sides of your card and the download files."
      />
    }
  </main>`,
  styleUrl: './alter-ego.css',
})
export class AlterEgoPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly meta = inject(Meta);
  private readonly api = inject(AlterEgoService);
  readonly view = signal<AlterEgoView | null>(null);
  readonly error = signal('');
  readonly deleting = signal(false);
  readonly deleted = signal(false);
  private credential = { sessionId: '', key: '' };
  async ngOnInit() {
    this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow, noarchive' });
    this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
    const key = new URLSearchParams(this.route.snapshot.fragment || '').get('key') || '';
    this.credential = { sessionId: this.route.snapshot.paramMap.get('sessionId') || '', key };
    try {
      this.view.set(await this.api.read(this.credential, true));
    } catch {
      this.error.set(
        'This private card link is invalid, deleted or expired. Downloaded and emailed copies remain with their recipient.',
      );
    }
  }
  async remove() {
    if (this.deleting()) return;
    this.deleting.set(true);
    try {
      await this.api.delete(this.credential);
      this.view.set(null);
      this.deleted.set(true);
      this.error.set('Your web result, board card and stored images have been deleted.');
    } catch {
      this.error.set('The result could not be deleted. Please try again.');
    } finally {
      this.deleting.set(false);
    }
  }
}
