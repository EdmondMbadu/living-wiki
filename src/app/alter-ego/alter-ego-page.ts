import { Meta } from '@angular/platform-browser';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AlterEgoService, type AlterEgoView } from './alter-ego.service';
import { AlterEgoResult } from './alter-ego-result';
@Component({
  selector: 'app-alter-ego-page',
  standalone: true,
  imports: [AlterEgoResult],
  template: `<main class="ego-private-page">
    <a href="/">LivingWiki</a>
    @if (error()) {
      <p role="alert">{{ error() }}</p>
    } @else if (view()) {
      <app-alter-ego-result [view]="view()" /><button type="button" (click)="remove()">
        Delete my private web result
      </button>
    } @else {
      <p role="status">Opening your private card…</p>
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
    try {
      await this.api.delete(this.credential);
      this.view.set(null);
      this.error.set('Your private web result and stored images have been deleted.');
    } catch {
      this.error.set('The result could not be deleted. Please try again.');
    }
  }
}
