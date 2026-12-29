import { CurrencyPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, Routes } from '@angular/router';
import { AuthService } from '../auth.service';
import { Mug, categories, mugs, priceInCents } from './catalog';
import { ShopBag } from './bag';
import { MugGallery } from './mug-gallery';
import { ShopIcon } from './shop-icon';

function normalize(text: string) {
  return text.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').trim();
}

@Component({
  selector: 'app-shop',
  imports: [RouterLink, CurrencyPipe, NgTemplateOutlet, ShopIcon, MugGallery],
  templateUrl: './shop.html',
  styleUrl: './shop.css',
})
export class Shop {
  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { requireSync: true });
  private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });
  readonly signedIn = inject(AuthService).isAuthenticated;
  readonly bag = inject(ShopBag);
  readonly price = priceInCents;
  readonly categories = categories;
  readonly mugs = mugs;
  readonly slug = computed(() => this.params().get('slug'));
  readonly product = computed(() => mugs.find(mug => mug.slug === this.slug()));
  readonly quantity = linkedSignal({ source: this.product, computation: () => 1 });
  readonly category = computed(() => categories.find(c => c === this.query().get('category')));
  readonly filtered = computed(() => mugs.filter(m => !this.category() || m.category === this.category()));
  readonly recommendations = computed(() => mugs.filter(m => m !== this.product()).sort(
    (a, b) => Number(b.category === this.product()?.category) - Number(a.category === this.product()?.category)
  ).slice(0, 4));

  readonly finderMode = signal<'search' | 'talk'>('search');
  readonly term = signal('');
  readonly results = computed(() => {
    const terms = normalize(this.term()).split(/\s+/);
    return mugs.filter(m => {
      if (this.finderMode() === 'talk' && m.narrated) return false;
      const index = normalize([m.name, m.category, m.board, m.subject, m.artwork].join(' '));
      return terms.every(word => index.includes(word));
    });
  });

  find(mode: 'search' | 'talk', dialog: HTMLDialogElement) {
    this.finderMode.set(mode);
    this.term.set('');
    dialog.showModal();
    dialog.querySelector('input')?.focus();
    dialog.querySelector('.results')?.scrollTo(0, 0);
  }

  adjacent(mug: Mug, offset: number) {
    return mugs[(mugs.indexOf(mug) + offset + mugs.length) % mugs.length];
  }

  add(mug: Mug, amount: number, drawer: HTMLDialogElement) {
    this.bag.set(mug, this.bag.quantity(mug) + amount);
    this.quantity.set(1);
    drawer.showModal();
    drawer.querySelector('.bag-lines')?.scrollTo(0, 0);
  }
}

const data = { hideAssistant: true };
export const shopRoutes: Routes = [
  { path: '', pathMatch: 'full', component: Shop, data, title: 'Conversation mugs | LivingWiki Shop' },
  {
    path: ':slug', component: Shop, data,
    title: route => (mugs.find(m => m.slug === route.paramMap.get('slug'))?.name ?? 'Mug unavailable') + ' | LivingWiki Shop',
  },
];
