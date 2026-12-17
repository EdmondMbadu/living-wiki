import { InterviewService } from './interview.service';
import { afterNextRender, Component, ElementRef, inject, Injector, input, model, signal, viewChild, viewChildren } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  INTERVIEW_DEFAULTS,
  discussionDefaults,
  discussionMinutes,
  type InterviewImport,
  interviewSettings,
  interviewWelcome,
  choicesFor,
  type InterviewQuestion,
  type InterviewSettings,
} from '../../../functions/src/interview-model';
@Component({
  selector: 'app-interview-setup',
  imports: [FormsModule],
  templateUrl: './interview-setup.html',
  styleUrls: ['./interview.css', './question-wizard.css'],
})
export class InterviewSetup {
  readonly settings = model<InterviewSettings>(structuredClone(INTERVIEW_DEFAULTS));
  readonly disabled = input(false);
  readonly boardId = input('');
  readonly minutes = discussionMinutes;
  private readonly api = inject(InterviewService);
  private readonly injector = inject(Injector);
  private readonly wizardHeading = viewChild<ElementRef<HTMLElement>>('wizardHeading');
  private readonly importButton = viewChild<ElementRef<HTMLElement>>('importButton');
  private readonly questionRows = viewChildren<ElementRef<HTMLDetailsElement>>('questionRow');
  private requestId = 0;
  readonly maxQuestions = 12;
  readonly inputMode = signal<'file' | 'text'>('file');
  readonly imported = signal(0);
  readonly wizard = model(false);
  readonly importing = signal(false);
  readonly importError = signal('');
  readonly preview = signal<InterviewImport | null>(null);
  readonly selected = signal<string[]>([]);
  readonly labels = {
    'yes-no': 'Yes / No',
    single: 'Choose one',
    multiple: 'Choose several',
    short: 'Short answer',
    long: 'Long answer',
    discussion: 'Open Field Conversation',
    rating: 'Rating · 1 to 5',
    date: 'Date',
  };
  source = '';
  file?: File;
  useSuggestions = false;
  private focusStep() {
    afterNextRender(() => {
      const target = this.wizard() ? this.wizardHeading() : this.importButton();
      target?.nativeElement.focus();
    }, { injector: this.injector });
  }
  openWizard() {
    this.imported.set(0);
    this.wizard.set(true);
    this.focusStep();
  }
  closeWizard() {
    // An outstanding callable can finish after the user has left or reopened the wizard.
    this.requestId++;
    this.importing.set(false);
    this.wizard.set(false);
    this.preview.set(null);
    this.selected.set([]);
    this.importError.set('');
    this.inputMode.set('file');
    this.file = undefined;
    this.source = '';
    this.focusStep();
  }
  changeSource(mode: 'file' | 'text') {
    this.inputMode.set(mode);
    this.preview.set(null);
    this.importError.set('');
    this.file = undefined;
    this.focusStep();
  }
  private fileError(file: File): string {
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) return 'Choose a PDF, DOCX or TXT file.';
    if (!file.size) return 'This file is empty. Choose a different document.';
    if (file.size > 3 * 1024 * 1024) return 'This file is too large. Choose a file up to 3 MB.';
    return '';
  }
  chooseFile(files: FileList | null) {
    if (!files?.length) return;
    const error = files.length === 1 ? this.fileError(files[0]) : 'Choose one document at a time.';
    this.importError.set(error);
    this.file = error ? undefined : files[0];
  }
  selectFirst(questions: InterviewQuestion[]) {
    this.selected.set(questions.slice(0, this.maxQuestions).map((q) => q.id));
  }
  async buildDraft() {
    const file = this.inputMode() === 'file' ? this.file : undefined;
    if (this.importing() || this.disabled() || (!file && !this.source.trim())) return;
    const request = ++this.requestId;
    this.importError.set('');
    this.importing.set(true);
    this.focusStep();
    try {
      const type = file?.name.split('.').pop()?.toLowerCase();
      const error = file && this.fileError(file);
      if (error) throw new Error(error);
      const base64 =
        file &&
        (await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () =>
            reject(new Error('Could not open this file. Try pasting the questions.'));
          reader.readAsDataURL(file);
        }));
      if (request !== this.requestId) return;
      const draft = await this.api.call<InterviewImport>('importQuestions', {
        boardId: this.boardId(),
        ...(file ? { file: { type, base64 } } : { text: this.source.trim() }),
      });
      if (request !== this.requestId) return;
      if (!draft.questions.length) throw new Error('No questions found. Try numbering each question.');
      this.selectFirst(draft.questions);
      this.useSuggestions =
        this.settings().title === INTERVIEW_DEFAULTS.title &&
        this.settings().purpose === INTERVIEW_DEFAULTS.purpose &&
        !this.settings().introduction &&
        this.settings().closing === INTERVIEW_DEFAULTS.closing;
      this.preview.set(draft);
    } catch (e) {
      if (request !== this.requestId) return;
      this.importError.set(
        (e as Error)?.message || 'Could not read the questions. Please try again.',
      );
    } finally {
      if (request === this.requestId) {
        this.importing.set(false);
        this.focusStep();
      }
    }
  }
  toggle(id: string) {
    this.selected.update((ids) => {
      if (ids.includes(id)) return ids.filter((i) => i !== id);
      return ids.length < this.maxQuestions ? [...ids, id] : ids;
    });
  }
  applyDraft(append: boolean) {
    const draft = this.preview();
    if (!draft || !this.selected().length || this.disabled()) return;
    const added = draft.questions
      .filter((q) => this.selected().includes(q.id))
      .map(({ warning, ...q }) => q);
    const questions = append ? [...this.settings().questions, ...added] : added;
    if (!added.length || questions.length > this.maxQuestions) return;
    this.settings.update((old) => ({
      ...old,
      ...(this.useSuggestions ? draft.suggestions : {}),
      mode: 'quick',
      questions,
    }));
    this.imported.set(added.length);
    this.closeWizard();
  }
  welcome = interviewWelcome;
  choices = choicesFor;
  update(field: keyof InterviewSettings, value: unknown) {
    this.settings.update((s) => ({ ...s, [field]: value }));
  }
  question(index: number, field: keyof InterviewQuestion, value: unknown) {
    this.settings.update((s) => ({
      ...s,
      questions: s.questions.map((q, i) => (i === index ? { ...q, [field]: value } : q)),
    }));
  }
  kind(index: number, kind: string) {
    if (kind === 'discussion' && this.settings().questions[index].kind !== kind) {
      this.settings.update((s) => ({
        ...s,
        questions: s.questions.map((q, i) =>
          i === index ? { ...q, kind: 'discussion', required: false, ...discussionDefaults } : q,
        ),
      }));
      return;
    }
    this.question(index, 'kind', kind);
    if (['single', 'multiple'].includes(kind) && !this.settings().questions[index].options)
      this.question(index, 'options', ['', '']);
  }
  option(index: number, position: number, value: string | null) {
    const values = [...(this.settings().questions[index].options || [])];
    if (value === null) values.splice(position, 1);
    else values[position] = value;
    this.question(index, 'options', values);
  }
  move(index: number, delta: number) {
    this.settings.update((s) => {
      const questions = [...s.questions],
        next = index + delta;
      if (next < 0 || next >= questions.length) return s;
      [questions[index], questions[next]] = [questions[next], questions[index]];
      return { ...s, questions };
    });
  }
  protected incompleteQuestion(question: InterviewQuestion): boolean {
    if (!question.text.trim()) return true;
    if (this.settings().mode !== 'quick' || !['single', 'multiple'].includes(question.kind || '')) return false;
    const options = (question.options || []).map(value => value.trim().toLowerCase());
    return options.length < 2 || options.includes('') || new Set(options).size !== options.length;
  }
  add() {
    if (this.settings().questions.length >= this.maxQuestions) return;
    this.settings.update((s) => ({
      ...s,
      questions: [...s.questions, { id: crypto.randomUUID(), text: '', required: true }],
    }));
    afterNextRender(() => {
      const row = this.questionRows().at(-1)?.nativeElement;
      if (!row) return;
      row.open = true;
      row.querySelector('textarea')?.focus();
    }, { injector: this.injector });
  }
  remove(index: number) {
    if (this.settings().questions.length > 1)
      this.settings.update((s) => ({ ...s, questions: s.questions.filter((_, i) => index !== i) }));
  }
  get valid() {
    return !!interviewSettings(this.settings());
  }
}
