import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CardProgress } from './card-progress';

describe('Card activity feedback', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CardProgress],
      providers: [provideZonelessChangeDetection()],
    });
    jasmine.clock().install();
  });
  afterEach(() => {
    jasmine.clock().uninstall();
  });

  it('shows active work, elapsed time and a longer-wait explanation without inventing a percentage', () => {
    const f = TestBed.createComponent(CardProgress);
    f.componentRef.setInput('label', 'Creating your portrait…');
    f.detectChanges();
    jasmine.clock().tick(31000);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[role="status"]').getAttribute('aria-busy')).toBe('true');
    expect(f.nativeElement.textContent).toContain('0:31 elapsed');
    expect(f.nativeElement.textContent).toContain('Taking longer than usual');
    expect(f.nativeElement.textContent).not.toContain('%');
    expect(
      f.nativeElement.querySelector('.card-progress__elapsed').getAttribute('aria-hidden'),
    ).toBe('true');
    f.destroy();
  });

  it('clearly distinguishes success, rejection and unconfirmed delivery from pending work', () => {
    const f = TestBed.createComponent(CardProgress);
    for (const state of ['success', 'error', 'notice']) {
      f.componentRef.setInput('state', state);
      f.detectChanges();
      expect(f.nativeElement.querySelector('[aria-busy]').getAttribute('aria-busy')).toBe('false');
      expect(f.nativeElement.querySelector('.is-spinning')).toBeNull();
      expect(f.nativeElement.querySelector('.card-progress__elapsed')).toBeNull();
      if (state === 'error') expect(f.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
    }
    f.destroy();
  });

  it('starts a new elapsed clock for a new step and stops its timer when dismissed', () => {
    const f = TestBed.createComponent(CardProgress);
    f.detectChanges();
    jasmine.clock().tick(5000);
    expect(f.componentInstance.elapsed()).toBe(5);
    f.componentRef.setInput('label', 'Sending your email…');
    f.detectChanges();
    expect(f.componentInstance.elapsed()).toBe(0);
    jasmine.clock().tick(3000);
    expect(f.componentInstance.elapsed()).toBe(3);
    f.destroy();
    jasmine.clock().tick(5000);
    expect(f.componentInstance.elapsed()).toBe(3);
  });
});
