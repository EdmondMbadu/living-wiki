import { Component, computed, input, signal } from '@angular/core';
import { Mug } from './catalog';
import { ShopIcon } from './shop-icon';

const views = [
  { id: 'front', label: 'Front' },
  { id: 'above', label: 'From above' },
  { id: 'handle', label: 'Handle' },
  { id: 'back', label: 'Back' },
] as const;
type View = typeof views[number]['id'];
type Point = { x: number; y: number };
const center = { x: .5, y: .5 };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

// A focal point in image coordinates. At either edge keep the viewport filled.
export function boundFocus(point: Point, scale: number, viewport = { x: 1, y: 1 }) {
  const x = Math.min(.5, viewport.x / (2 * scale));
  const y = Math.min(.5, viewport.y / (2 * scale));
  return { x: clamp(point.x, x, 1 - x), y: clamp(point.y, y, 1 - y) };
}

function position(event: MouseEvent, viewport = { x: 1, y: 1 }): Point {
  const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return {
    x: .5 + ((event.clientX - left) / width - .5) * viewport.x,
    y: .5 + ((event.clientY - top) / height - .5) * viewport.y,
  };
}

@Component({
  selector: 'shop-mug-gallery',
  imports: [ShopIcon],
  templateUrl: './mug-gallery.html',
  styleUrl: './mug-gallery.css',
})
export class MugGallery {
  readonly mug = input.required<Mug>();
  readonly views = views;
  readonly base = computed(() => '/assets/shop/' + this.mug().slug);
  readonly view = signal<View>('front');
  readonly image = computed(() => this.base() + '-' + this.view() + '.webp');
  readonly alt = computed(() => this.mug().name + ' · ' + this.view() + ' view');
  readonly lens = signal<Point | null>(null);
  readonly lensScale = 3;

  readonly rotating = signal(false);
  readonly frame = signal(0);
  // The turntable sheet is six columns of four rows, one frame per 15 degrees.
  readonly framePosition = computed(() => (this.frame() % 6 * 20) + '% ' + (Math.floor(this.frame() / 6) * 100 / 3) + '%');
  private rotationOrigin?: { x: number; frame: number };

  readonly scale = signal(1);
  readonly focus = signal(center);
  readonly transform = computed(() => {
    const { x, y } = this.focus();
    const zoom = this.scale();
    return 'translate(' + (0.5 - x) * zoom * 100 + '%, ' + (0.5 - y) * zoom * 100 + '%) scale(' + zoom + ')';
  });
  private readonly touches = new Map<number, Point>();
  private tapStart?: Point;
  private viewport = { x: 1, y: 1 };

  preview(view: View) {
    return this.base() + (view === 'front' ? '' : '-' + view + '-preview') + '.webp';
  }

  select(view: View) {
    this.rotating.set(false);
    this.lens.set(null);
    this.view.set(view);
    this.reset();
  }

  turn(step: number) {
    this.frame.set((this.frame() + step + 24) % 24);
  }

  startRotation(event: PointerEvent) {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.rotationOrigin = { x: position(event).x, frame: this.frame() };
  }

  rotate(event: PointerEvent) {
    const target = event.currentTarget as HTMLElement;
    if (!this.rotationOrigin || !target.hasPointerCapture(event.pointerId)) return;
    const delta = Math.round((position(event).x - this.rotationOrigin.x) * 24);
    this.frame.set(((this.rotationOrigin.frame + delta) % 24 + 24) % 24);
  }

  inspect(event: PointerEvent) {
    if (event.pointerType === 'mouse' && window.matchMedia('(min-width: 1000px)').matches) {
      this.lens.set(boundFocus(position(event), this.lensScale));
    }
  }

  expand(dialog: HTMLDialogElement, event?: MouseEvent) {
    const point = event?.detail ? position(event) : null;
    this.lens.set(null);
    this.reset();
    dialog.showModal();
    this.measure(dialog);
    if (point) {
      this.scale.set(2.25);
      this.focus.set(boundFocus(point, this.scale(), this.viewport));
    }
  }

  // The 6:5 image initially fits inside the viewer. Let zoom fill its extra space.
  measure(dialog: HTMLDialogElement) {
    const canvas = dialog.querySelector('.canvas');
    if (!dialog.open || !canvas?.clientHeight || !canvas.clientWidth) return;
    const ratio = canvas.clientWidth / canvas.clientHeight / 1.2;
    this.viewport = { x: Math.max(1, ratio), y: Math.max(1, 1 / ratio) };
    this.focus.set(boundFocus(this.focus(), this.scale(), this.viewport));
  }

  reset() {
    this.touches.clear();
    this.tapStart = undefined;
    this.scale.set(1);
    this.focus.set(center);
  }

  // Keep the same piece of artwork under the pointer during wheel and pinch zoom.
  zoom(next: number, origin = center, destination = origin) {
    const old = this.scale();
    const scale = clamp(next, 1, 4);
    const point = this.focus();
    this.scale.set(scale);
    this.focus.set(boundFocus({
      x: point.x + (origin.x - .5) / old - (destination.x - .5) / scale,
      y: point.y + (origin.y - .5) / old - (destination.y - .5) / scale,
    }, scale, this.viewport));
  }

  wheel(event: WheelEvent) {
    event.preventDefault();
    this.zoom(this.scale() * Math.exp(-event.deltaY * .002), position(event, this.viewport));
  }

  key(event: KeyboardEvent) {
    const step = .2;
    switch (event.key) {
      case '+': case '=': this.zoom(this.scale() + .5); break;
      case '-': this.zoom(this.scale() - .5); break;
      case '0': this.reset(); break;
      case 'ArrowLeft': this.zoom(this.scale(), { ...center, x: center.x - step }); break;
      case 'ArrowRight': this.zoom(this.scale(), { ...center, x: center.x + step }); break;
      case 'ArrowUp': this.zoom(this.scale(), { ...center, y: center.y - step }); break;
      case 'ArrowDown': this.zoom(this.scale(), { ...center, y: center.y + step }); break;
      default: return;
    }
    event.preventDefault();
  }

  start(event: PointerEvent) {
    if (event.button !== 0 || this.touches.size >= 2) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const point = position(event, this.viewport);
    this.tapStart = this.touches.size ? undefined : point;
    this.touches.set(event.pointerId, point);
  }

  move(event: PointerEvent) {
    const prev = this.touches.get(event.pointerId);
    if (!prev) return;
    const next = position(event, this.viewport);
    if (this.tapStart && Math.hypot(next.x - this.tapStart.x, next.y - this.tapStart.y) > .01) {
      this.tapStart = undefined;
    }
    this.touches.set(event.pointerId, next);
    if (this.touches.size === 2) {
      const other = Array.from(this.touches.entries()).find(([id]) => id !== event.pointerId)![1];
      const distance = (p: Point) => Math.hypot((p.x - other.x) * 1.2, p.y - other.y);
      const middle = (p: Point) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
      this.zoom(this.scale() * distance(next) / Math.max(.001, distance(prev)), middle(prev), middle(next));
    } else {
      this.zoom(this.scale(), prev, next);
    }
  }

  end(event: PointerEvent) {
    if (!this.touches.delete(event.pointerId)) return;
    if (this.tapStart && event.type === 'pointerup') {
      this.zoom(this.scale() === 1 ? 2.5 : 1, position(event, this.viewport));
    }
    this.tapStart = undefined;
  }
}
