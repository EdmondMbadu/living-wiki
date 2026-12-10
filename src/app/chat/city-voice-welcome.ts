import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  inject,
  input,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';

export interface CityVoiceLanguage {
  code: string;
  country: string;
  language: string;
  flag: string;
}

@Component({
  selector: 'app-city-voice-welcome',
  imports: [FormsModule],
  templateUrl: './city-voice-welcome.html',
  styleUrl: './city-voice-welcome.css',
})
export class CityVoiceWelcome implements AfterViewInit, OnDestroy {
  readonly city = input.required<string>();
  readonly guideName = input('Picamo');
  readonly avatar = input('/assets/picamo/avatar.webp');
  readonly greeting = input.required<string>();
  readonly languages = input.required<readonly CityVoiceLanguage[]>();
  readonly selectedLanguage = input('en:United States');
  readonly starting = input(false);
  readonly error = input<string | null>(null);
  readonly languageChanged = output<string>();
  readonly started = output<void>();
  readonly closed = output<void>();
  @ViewChild('startButton') private startButton?: ElementRef<HTMLButtonElement>;
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly previousFocus =
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
  private destroyed = false;
  ngAfterViewInit(): void {
    setTimeout(() => {
      if (!this.destroyed) this.startButton?.nativeElement.focus();
    });
  }
  @HostListener('document:focusin', ['$event'])
  keepFocus(event: FocusEvent): void {
    if (this.destroyed) return;
    // Consent owns focus while Start is pending; otherwise keep background launchers out.
    if (
      !this.starting() &&
      event.target instanceof Node &&
      !this.element.nativeElement.contains(event.target)
    )
      this.startButton?.nativeElement.focus();
  }
  @HostListener('document:keydown', ['$event'])
  keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !this.starting()) {
      event.preventDefault();
      this.closed.emit();
    } else if (event.key === 'Tab') {
      const root = this.element.nativeElement.querySelector<HTMLElement>('.welcome');
      if (root) trapCardDialogFocus(event, root);
    }
  }
  ngOnDestroy(): void {
    this.destroyed = true;
    if (!this.starting() && this.previousFocus?.isConnected) this.previousFocus.focus();
  }
}
