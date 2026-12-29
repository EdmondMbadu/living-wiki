import {
  Component,
  computed,
  inject,
  input,
  LOCALE_ID,
  model,
  OnDestroy,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  contentLanguageForLocale,
  contentLanguageDetails,
} from '../../../functions/src/content-language';
import {
  openingTemplate,
  validOpeningTemplate,
  renderOpening,
  usesWeather,
  type OpeningCity,
  type OpeningDraft,
  type OpeningKey,
} from '../../../functions/src/live-opening-model';
import { LiveOpeningService } from '../live-opening.service';

export function liveTemplate(text: string) {
  return text.includes('{{') || text.includes('}}') || openingTemplate(text).includes('{{');
}
export function openingIssue(text: string, draft: OpeningDraft) {
  if (!liveTemplate(text)) return '';
  if (!validOpeningTemplate(openingTemplate(text)))
    return $localize`:@@openingInvalid:Use the buttons to insert complete variables within 500 characters.`;
  if (!draft.city) return $localize`:@@openingChoose:Choose a city for this greeting.`;
  if (!draft.fallback.trim() || draft.fallback.length > 500 || liveTemplate(draft.fallback))
    return $localize`:@@openingPlain:Enter a fallback greeting without variables.`;
  return '';
}
@Component({
  selector: 'app-live-opening-editor',
  imports: [FormsModule],
  templateUrl: './live-opening-editor.html',
  styleUrl: './live-opening-editor.css',
})
export class LiveOpeningEditor implements OnDestroy {
  readonly field = input.required<HTMLTextAreaElement>();
  readonly template = model.required<string>();
  readonly draft = model.required<OpeningDraft>();
  readonly api = inject(LiveOpeningService);
  readonly language = contentLanguageForLocale(inject(LOCALE_ID)) || 'en';
  readonly open = signal<boolean | null>(null);
  readonly expanded = computed(() => !!this.issue() || (this.open() ?? this.active()));
  readonly editingCity = signal(false);
  readonly query = signal('');
  readonly options = signal<OpeningCity[]>([]);
  readonly searching = signal(false);
  readonly searchNote = signal('');
  readonly previewing = signal(false);
  readonly issue = computed(() => openingIssue(this.template(), this.draft()));
  readonly active = computed(() => liveTemplate(this.template()));
  readonly weather = computed(() => usesWeather(openingTemplate(this.template())));
  private readonly version = computed(() => JSON.stringify([this.template(), this.draft()]));
  readonly result = signal<{ version: string; text: string; fallback: boolean } | null>(null);
  readonly preview = computed(() =>
    this.result()?.version === this.version() ? this.result() : null,
  );
  readonly voiceAvailable = typeof window !== 'undefined' && !!window.speechSynthesis;
  private speaking = false;
  private request = 0;
  private pendingSearch?: ReturnType<typeof setTimeout>;
  readonly variables: [OpeningKey, string][] = [
    ['day_of_week', $localize`:@@openingWeekday:Weekday`],
    ['time_of_day', $localize`:@@openingPeriod:Time of day`],
    ['local_time', $localize`:@@openingClock:Local time`],
    ['current_date', $localize`:@@openingDate:Date`],
    ['city', $localize`:@@openingCity:City`],
    ['sunrise_time', $localize`:@@openingSunrise:Sunrise`],
    ['sunset_time', $localize`:@@openingSunset:Sunset`],
    ['temperature', $localize`:@@openingTemp:Temperature`],
    ['weather_conditions', $localize`:@@openingConditions:Weather conditions`],
    ['humidity', $localize`:@@openingHumidity:Humidity`],
  ];
  insert(key: OpeningKey) {
    const field = this.field();
    const start = field.selectionStart,
      end = field.selectionEnd;
    const token = '{{' + key + '}}';
    this.open.set(true);
    field.setRangeText(token, start, end, 'end');
    this.template.set(field.value);
    field.focus();
  }
  fits(key: OpeningKey) {
    const el = this.field();
    return this.template().length - (el.selectionEnd - el.selectionStart) + key.length + 4 <= 500;
  }
  change(value: Partial<OpeningDraft>) {
    this.draft.update((old) => ({ ...old, ...value }));
  }
  changeQuery(text: string) {
    this.query.set(text);
    this.clearSearch();
    if (text.trim().length >= 2) this.pendingSearch = setTimeout(() => void this.search(), 250);
  }
  clearSearch() {
    clearTimeout(this.pendingSearch);
    this.request++;
    this.searching.set(false);
    this.options.set([]);
    this.searchNote.set('');
  }
  async search() {
    this.clearSearch();
    const query = this.query().trim();
    if (query.length < 2) return;
    const id = this.request;
    this.searching.set(true);
    try {
      const found = await this.api.cities(query);
      if (id !== this.request) return;
      this.options.set(found);
      if (!found.length)
        this.searchNote.set($localize`:@@openingNoCity:No match. Try a nearby city.`);
    } catch {
      if (id === this.request)
        this.searchNote.set($localize`:@@openingOffline:City search is unavailable. Try again.`);
    } finally {
      if (id === this.request) this.searching.set(false);
    }
  }
  select(city: OpeningCity) {
    this.change({
      city,
      unit: this.draft().city ? this.draft().unit : city.region.endsWith('US') ? 'F' : 'C',
    });
    this.editingCity.set(false);
    this.open.set(true);
    this.query.set('');
    this.clearSearch();
  }
  async refresh() {
    const draft = this.draft();
    if (!draft.city || this.issue() || this.previewing()) return;
    const live = {
      city: draft.city,
      template: openingTemplate(this.template()),
      context: draft.context,
      unit: draft.unit,
    };
    const version = this.version();
    this.previewing.set(true);
    this.result.set(null);
    try {
      const facts = await this.api.preview(live, this.language).catch(() => null);
      const text = renderOpening(live, facts);
      this.result.set({ version, text: text || draft.fallback, fallback: !text });
    } finally {
      this.previewing.set(false);
    }
  }
  listen() {
    const value = this.preview();
    if (!value || !this.voiceAvailable) return;
    if (this.speaking) window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(value.text);
    speech.lang = contentLanguageDetails(this.language).locale;
    this.speaking = true;
    speech.onend = speech.onerror = () => {
      this.speaking = false;
    };
    window.speechSynthesis.speak(speech);
  }
  ngOnDestroy() {
    if (this.speaking) window.speechSynthesis.cancel();
    this.clearSearch();
  }
}
