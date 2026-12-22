import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { SOUL_API } from './board-soul-api';
import {
  SOUL_LIMIT,
  type SoulResponse,
  type SoulVersion,
} from '../../../functions/src/board-soul-model';

@Component({
  selector: 'app-board-soul-editor',
  imports: [DatePipe],
  templateUrl: './board-soul-editor.html',
  styleUrl: './board-soul-editor.css',
})
export class BoardSoulEditor {
  private readonly api = inject(SOUL_API);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  readonly data = input.required<SoulResponse>();
  readonly boardId = input('');
  readonly title = input.required<string>();
  readonly purpose = input('');
  readonly people = input.required<{ name: string; role: string }[]>();
  readonly dismiss = output<void>();
  readonly saved = output<SoulResponse>();
  readonly reload = output<void>();
  readonly text = signal('');
  readonly enabled = signal(true);
  readonly busy = signal('');
  readonly drafting = signal(false);
  readonly error = signal('');
  readonly conflict = signal(false);
  readonly suggestion = signal('');
  readonly index = signal(0);
  readonly member = computed(() => this.people()[this.index()] || this.people()[0]);
  readonly limit = SOUL_LIMIT;
  readonly dirty = computed(
    () =>
      this.text() !== (this.data().current?.text ?? '') ||
      this.enabled() !== (this.data().current?.enabled ?? true),
  );
  readonly invalid = computed(
    () => this.text().length > SOUL_LIMIT || (!this.text().trim() && !!this.boardId()),
  );
  readonly starter =
    'Help people think independently. Explore a different point of view before offering advice.\nDistinguish evidence from opinion and say when something is uncertain.\nLeave the visitor with one practical idea they can try.';
  ngOnInit() {
    this.text.set(this.data().current?.text ?? '');
    this.enabled.set(this.data().current?.enabled ?? true);
  }
  ngAfterViewInit() {
    this.dialog().nativeElement.showModal();
  }
  ngOnDestroy() {
    this.dialog().nativeElement.close();
  }
  close() {
    if (!this.busy() && (!this.dirty() || confirm('Discard your unsaved Board SOUL changes?')))
      this.dismiss.emit();
  }
  refresh() {
    if (!this.dirty() || confirm('Reload the saved version and discard these edits?'))
      this.reload.emit();
  }
  replace(text: string) {
    if (
      this.text().trim() &&
      this.text() !== text &&
      !confirm(
        'Replace the text in this editor? Your saved version stays unchanged until you save.',
      )
    )
      return false;
    this.text.set(text);
    this.suggestion.set('');
    this.error.set('');
    return true;
  }
  restore(v: SoulVersion) {
    if (this.replace(v.text)) this.enabled.set(v.enabled);
  }
  async importFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    this.busy.set('Reading file…');
    try {
      if (!/\.(txt|md)$/i.test(file.name)) throw Error('Choose a .txt or .md file.');
      if (file.size > SOUL_LIMIT * 4 + 3) throw Error('Choose a file with up to 4,000 characters.');
      const text = (await file.text()).replace(/\r\n?/g, '\n');
      if (!text.trim() || /[\u0000\uFFFD]/u.test(text))
        throw Error('Choose a non-empty UTF-8 text file.');
      if (text.length > SOUL_LIMIT)
        throw Error('This file has more than 4,000 characters. Shorten it and try again.');
      this.replace(text);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.busy.set('');
    }
  }
  async draft() {
    if (this.busy() || this.drafting() || !this.data().canDraft) return;
    this.drafting.set(true);
    this.error.set('');
    try {
      const source = this.boardId()
        ? { boardId: this.boardId() }
        : {
            title: this.title(),
            description: this.purpose(),
            people: this.people().map((p) => ({ name: p.name })),
          };
      const r = await this.api({ action: 'draft', ...source });
      if (!r.draft) throw Error();
      if (this.text().trim() || this.busy()) this.suggestion.set(r.draft);
      else this.replace(r.draft);
    } catch (e) {
      this.error.set(
        (e as Error).message || 'Couldn’t generate a draft. You can still write your own.',
      );
    } finally {
      this.drafting.set(false);
    }
  }
  async save(remove = false) {
    if (this.busy() || this.conflict() || (!remove && (!this.dirty() || this.invalid()))) return;
    if (
      remove &&
      !confirm('Remove Board SOUL and its saved versions? Individual SOULs will stay unchanged.')
    )
      return;
    const text = this.text().trim();
    const enabled = this.enabled();
    if (!this.boardId()) {
      this.saved.emit({
        current: text && !remove ? { text, enabled: true, revision: 0, updated: 0 } : null,
        history: [],
      });
      return;
    }
    this.busy.set(remove ? 'Removing…' : 'Saving…');
    this.error.set('');
    try {
      const result = await this.api({
        action: remove ? 'delete' : 'save',
        boardId: this.boardId(),
        revision: this.data().current?.revision ?? 0,
        ...(remove ? {} : { text, enabled }),
      });
      this.dialog().nativeElement.close();
      this.saved.emit({ ...result, canDraft: this.data().canDraft });
    } catch (e) {
      this.conflict.set((e as { code?: string }).code === 'functions/aborted');
      this.error.set((e as Error).message || 'Your edits are still here. Try saving again.');
    } finally {
      this.busy.set('');
    }
  }
}
