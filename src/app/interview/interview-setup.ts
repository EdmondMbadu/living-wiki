import { InterviewService } from './interview.service';
import { Component, input, model, inject, signal } from '@angular/core';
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
  styleUrl: './interview.css',
})
export class InterviewSetup {
  readonly settings = model<InterviewSettings>(structuredClone(INTERVIEW_DEFAULTS));
  readonly disabled = input(false);
  readonly boardId = input('');
  readonly minutes = discussionMinutes;
  private readonly api = inject(InterviewService);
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
  closeWizard() {
    this.wizard.set(false);
    this.preview.set(null);
    this.importError.set('');
    this.file = undefined;
    this.source = '';
  }
  async buildDraft() {
    if (this.importing() || this.disabled()) return;
    this.importError.set('');
    this.importing.set(true);
    try {
      const file = this.file;
      const type = file?.name.split('.').pop()?.toLowerCase();
      if (
        file &&
        (!type ||
          !['txt', 'pdf', 'docx'].includes(type) ||
          file.size > 3 * 1024 * 1024 ||
          !file.size)
      )
        throw new Error('Choose a nonempty PDF, DOCX or TXT file up to 3 MB.');
      const base64 =
        file &&
        (await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.onerror = () =>
            reject(new Error('Could not open this file. Try pasting the questions.'));
          reader.readAsDataURL(file);
        }));
      const draft = await this.api.call<InterviewImport>('importQuestions', {
        boardId: this.boardId(),
        ...(file ? { file: { type, base64 } } : { text: this.source.trim() }),
      });
      this.selected.set(draft.questions.slice(0, 12).map((q) => q.id));
      this.useSuggestions =
        this.settings().title === INTERVIEW_DEFAULTS.title &&
        this.settings().purpose === INTERVIEW_DEFAULTS.purpose &&
        !this.settings().introduction &&
        this.settings().closing === INTERVIEW_DEFAULTS.closing;
      this.preview.set(draft);
    } catch (e) {
      this.importError.set(
        (e as Error)?.message || 'Could not read the questions. Please try again.',
      );
    } finally {
      this.importing.set(false);
    }
  }
  toggle(id: string) {
    this.selected.update((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  }
  applyDraft(append: boolean) {
    const draft = this.preview();
    if (!draft || !this.selected().length || this.disabled()) return;
    const added = draft.questions
      .filter((q) => this.selected().includes(q.id))
      .map(({ warning, ...q }) => q);
    const questions = append ? [...this.settings().questions, ...added] : added;
    if (questions.length > 12) return;
    this.settings.update((old) => ({
      ...old,
      ...(this.useSuggestions ? draft.suggestions : {}),
      mode: 'quick',
      questions,
    }));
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
  add() {
    if (this.settings().questions.length < 12)
      this.settings.update((s) => ({
        ...s,
        questions: [...s.questions, { id: crypto.randomUUID(), text: '', required: true }],
      }));
  }
  remove(index: number) {
    if (this.settings().questions.length > 1)
      this.settings.update((s) => ({ ...s, questions: s.questions.filter((_, i) => index !== i) }));
  }
  get valid() {
    return !!interviewSettings(this.settings());
  }
}
