import { Injectable, afterNextRender, computed, signal } from '@angular/core';
import { Mug, mugs, priceInCents } from './catalog';

const storageKey = 'livingwiki.shop.bag.v1';
type Quantities = Record<string, number>;

export function readBag(raw: string | null): Quantities {
  const quantities: Quantities = {};
  try {
    const saved = JSON.parse(raw || '{}');
    for (const { slug } of mugs) {
      const value = saved?.[slug];
      if (Number.isSafeInteger(value) && value > 0 && value <= 99) quantities[slug] = value;
    }
  } catch { /* Ignore malformed data from a previous visit. */ }
  return quantities;
}

@Injectable({ providedIn: 'root' })
export class ShopBag {
  private readonly quantities = signal<Quantities>({});
  readonly items = computed(() => mugs
    .filter(mug => this.quantities()[mug.slug])
    .map(mug => ({ mug, count: this.quantities()[mug.slug] })));
  readonly count = computed(() => this.items().reduce((sum, item) => sum + item.count, 0));
  readonly subtotal = computed(() => this.count() * priceInCents);
  readonly address = 'info@livingwiki.com';
  readonly request = computed(() => {
    const body = [
      'Hello LivingWiki,', '', 'Could you confirm availability, shipping and the final total for these mugs?', '',
      ...this.items().map(({ mug, count }) => count + ' × ' + mug.name),
      '', 'Merchandise subtotal in USD $' + (this.subtotal() / 100).toFixed(2), '', 'Thank you!',
    ].join('\n');
    return 'mailto:' + this.address + '?subject=LivingWiki%20mug%20order%20request&body=' + encodeURIComponent(body);
  });

  constructor() {
    afterNextRender(() => {
      try {
        this.quantities.set(readBag(localStorage.getItem(storageKey)));
      } catch { /* The in-memory bag works with storage disabled. */ }
    });
  }

  quantity(mug: Mug) {
    return this.quantities()[mug.slug] ?? 0;
  }

  set(mug: Mug, amount: number) {
    const next = { ...this.quantities() };
    if (amount === 0) delete next[mug.slug];
    else if (Number.isInteger(amount) && amount > 0 && amount <= 99) next[mug.slug] = amount;
    else return;
    this.quantities.set(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch { /* Storage may be unavailable or full. */ }
  }
}
