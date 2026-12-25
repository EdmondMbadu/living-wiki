import { Component, computed, signal } from '@angular/core';

@Component({
  selector: 'button[appPasswordToggle]',
  exportAs: 'passwordToggle',
  host: {
    type: 'button',
    class: 'password-toggle',
    '[attr.aria-label]': 'label()',
    '[attr.title]': 'label()',
    '(click)': 'toggle()',
  },
  template: `
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      @if (visible()) {
        <path d="m3 3 18 18M9.5 5.7A10.5 10.5 0 0 1 12 5.4c6.2 0 10 6.6 10 6.6s-1.1 2-3.2 3.8M6 7.2C3.4 9.1 2 12 2 12s3.8 6.6 10 6.6c1.8 0 3.4-.5 4.8-1.3M9.9 9.9a3 3 0 0 0 4.2 4.2"/>
      } @else {
        <path d="M2 12s3.8-6.6 10-6.6S22 12 22 12s-3.8 6.6-10 6.6S2 12 2 12Z"/>
        <circle cx="12" cy="12" r="3"/>
      }
    </svg>
  `,
})
export class PasswordToggleComponent {
  readonly visible = signal(false);
  readonly label = computed(() => this.visible() ? $localize`Hide password` : $localize`Show password`);

  toggle(): void {
    this.visible.update(visible => !visible);
  }
}
