import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PICAMO_CITY_GUIDE } from '../../functions/src/city-guide';
import { LanguageSwitcherComponent } from './language-switcher/language-switcher';
import { ThemeToggleComponent } from './theme-toggle/theme-toggle';

@Component({
  selector: 'app-auth-page',
  imports: [NgTemplateOutlet, RouterLink, LanguageSwitcherComponent, ThemeToggleComponent],
  templateUrl: './auth-page.html',
  styleUrls: ['./public-wikis/welcome-theme.css', './auth-page.css'],
})
export class AuthPageComponent {
  readonly mode = input.required<'sign-in' | 'create-account'>();
  readonly redirectUrl = input.required<string>();
  readonly submissionMethod = input.required<'email' | 'google' | null>();
  readonly submitError = input<string | null>(null);
  readonly infoMessage = input<string | null>(null);
  readonly google = output<void>();
  readonly creating = computed(() => this.mode() === 'create-account');
  readonly picamoArtwork = PICAMO_CITY_GUIDE;
  readonly googleButtonLabel = computed(() =>
    this.submissionMethod() === 'google' ? $localize`Working...` : $localize`Continue with Google`,
  );
}
