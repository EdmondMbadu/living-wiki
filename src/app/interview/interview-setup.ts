import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  INTERVIEW_DEFAULTS,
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
