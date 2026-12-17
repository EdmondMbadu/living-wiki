import { Component, DestroyRef, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { WorkspaceSidebarComponent } from '../workspace-sidebar/workspace-sidebar';
import { ThemeToggleComponent } from '../theme-toggle/theme-toggle';
import { MobileMenuComponent } from '../mobile-menu/mobile-menu';
import { CardProgress } from '../card-progress/card-progress';
import { InterviewService, type InterviewReport, type InterviewView } from './interview.service';
import { generateQrSvgDataUrl } from '../qr-code';
import { prepareShareLink } from '../share-links';
import { publicCardUrl } from '../boards/card-share';
import { choicesFor, type InterviewTurn } from '../../../functions/src/interview-model';
import { trapCardDialogFocus } from '../boards/card-dialog-focus';

@Component({
  selector: 'app-interview-findings',
  imports: [
    RouterLink,
    FormsModule,
    DatePipe,
    DecimalPipe,
    WorkspaceSidebarComponent,
    ThemeToggleComponent,
    MobileMenuComponent,
    CardProgress,
  ],
  templateUrl: './interview-findings.html',
  styleUrls: ['./interview.css', './interview-findings.css'],
})
export class InterviewFindings implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(InterviewService);
  readonly boardId = signal('');
  readonly cardId = signal('');
  readonly report = signal<InterviewReport | null>(null);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly selected = signal<InterviewView | null>(null);
  readonly turns = signal<InterviewTurn[]>([]);
  readonly nextTurn = signal<number | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  readonly downloading = signal(false);
  readonly tab = signal<'answers' | 'transcript'>('answers');
  readonly actionBusy = signal(false);
  readonly confirmAction = signal<'delete' | 'resend' | null>(null);
  readonly supporting = signal<string[]>([]);
  readonly supportingLabel = signal('');
  search = '';
  status = 'submitted';
  private queryTimer?: ReturnType<typeof setTimeout>;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private loadRun = 0;
  private detailRun = 0;
  private previousFocus: HTMLElement | null = null;
  readonly section = signal<'Overview' | 'Questions' | 'Participants' | 'Explore' | 'Community Summary'>('Overview');
  readonly sections = ['Overview', 'Questions', 'Participants', 'Explore', 'Community Summary'] as const;
  readonly choices = choicesFor;
  readonly prompt = signal('');
  readonly exploring = signal(false);
  readonly exportBusy = signal(false);
  readonly answer = signal<{
    text: string;
    examined: number;
    matches: { sessionId: string; name: string }[];
  } | null>(null);
  readonly invite = signal('');
  readonly inviteFeedback = signal('');
  private inviteRun = 0;
  async shareInterview(dialog: HTMLDialogElement) {
    const run = ++this.inviteRun;
    this.invite.set('');
    this.inviteFeedback.set('');
    dialog.showModal();
    const destination = publicCardUrl(this.boardId(), this.cardId());
    const url = await prepareShareLink(destination);
    if (this.destroyed || run !== this.inviteRun || !dialog.open) return;
    this.invite.set(url);
  }
  readonly qr = computed(() => generateQrSvgDataUrl(this.invite()));
  readonly messageLink = computed(() =>
    encodeURIComponent((this.report()?.title || 'Join this interview') + '\n' + this.invite()),
  );
  readonly questionKey = signal('');
  readonly replies = signal<{ sessionId: string; name: string; text: string; summary: boolean }[]>(
    [],
  );
  readonly replyCursor = signal<string | null>(null);
  readonly replyBusy = signal(false);
  private replyRun = 0;
  private resetReplies() {
    this.replyRun++;
    this.questionKey.set('');
    this.replies.set([]);
    this.replyCursor.set(null);
    this.replyBusy.set(false);
  }
  async showReplies(version: string, questionId: string, more = false) {
    const key = version + questionId;
    if (!more) {
      const close = this.questionKey() === key;
      this.resetReplies();
      if (close) return;
      this.questionKey.set(key);
    }
    const run = ++this.replyRun;
    this.replyBusy.set(true);
    this.error.set('');
    try {
      const response = await this.api.call<{
        rows: ReturnType<InterviewFindings['replies']>;
        cursor: string | null;
      }>('byQuestion', { ...this.target(), questionId, version, cursor: this.replyCursor() });
      if (run !== this.replyRun) return;
      this.replies.set([...this.replies(), ...response.rows]);
      this.replyCursor.set(response.cursor);
    } catch (e) {
      if (run === this.replyRun) this.error.set(this.message(e));
    } finally {
      if (run === this.replyRun) this.replyBusy.set(false);
    }
  }
  readonly printMode = signal(false);
  private exportRun = 0;
  async copyInvite() {
    if (!this.invite()) return;
    try {
      await navigator.clipboard.writeText(this.invite());
      this.inviteFeedback.set('Interview link copied.');
    } catch {
      this.inviteFeedback.set('Select the invitation link to copy it.');
    }
  }
  async explore() {
    const question = this.prompt().trim();
    if (!question || this.exploring()) return;
    const run = this.exportRun;
    this.answer.set(null);
    this.exploring.set(true);
    this.error.set('');
    try {
      const result = await this.api.call<NonNullable<ReturnType<typeof this.answer>>>('explore', {
        ...this.target(),
        question,
      });
      if (run === this.exportRun) this.answer.set(result);
    } catch (e) {
      if (run === this.exportRun) this.error.set(this.message(e));
    } finally {
      this.exploring.set(false);
    }
  }
  async exportAll(format: 'csv' | 'xlsx') {
    if (this.exportBusy()) return;
    const run = this.exportRun;
    this.exportBusy.set(true);
    this.error.set('');
    try {
      const { saveExport } = await import('./interview-export');
      type Row = import('./interview-export').ExportRow;
      const rows: Row[] = [];
      let cursor: string | null = null;
      do {
        const result: { rows: Row[]; cursor: string | null } = await this.api.call('export', {
          ...this.target(),
          cursor,
        });
        if (this.destroyed || run !== this.exportRun) return;
        rows.push(...result.rows);
        cursor = result.cursor;
      } while (cursor);
      saveExport(rows, format);
      this.feedback.set('Exported ' + rows.length + ' confirmed interviews.');
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.exportBusy.set(false);
    }
  }
  print() {
    this.printMode.set(true);
    setTimeout(() => {
      window.print();
      this.printMode.set(false);
    }, 100);
  }
  ngOnInit() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      ++this.detailRun;
      ++this.exportRun;
      ++this.inviteRun;
      this.invite.set('');
      this.inviteFeedback.set('');
      this.resetReplies();
      this.answer.set(null);
      this.prompt.set('');
      this.section.set('Overview');
      this.selected.set(null);
      this.report.set(null);
      this.loading.set(true);
      this.boardId.set(params.get('boardId') || '');
      this.cardId.set(params.get('cardId') || '');
      this.supporting.set([]);
      this.supportingLabel.set('');
      this.search = '';
      this.status = 'submitted';
      void this.load();
    });
  }
  private target() {
    return { boardId: this.boardId(), cardId: this.cardId() };
  }
  async load(more = false) {
    const run = ++this.loadRun;
    this.error.set('');
    this.refreshing.set(true);
    try {
      const report = await this.api.call<InterviewReport>('findings', {
        ...this.target(),
        search: this.search,
        status: this.status,
        sessionIds: this.supporting(),
        cursor: more ? this.report()?.nextCursor : undefined,
      });
      if (this.destroyed || run !== this.loadRun) return;
      this.report.set({
        ...report,
        rows: more ? [...(this.report()?.rows || []), ...report.rows] : report.rows,
      });
      this.schedulePoll();
    } catch (e) {
      if (!this.destroyed && run === this.loadRun) this.error.set(this.message(e));
    } finally {
      if (!this.destroyed && run === this.loadRun) {
        this.loading.set(false);
        this.refreshing.set(false);
      }
    }
  }
  filter() {
    clearTimeout(this.queryTimer);
    this.queryTimer = setTimeout(() => {
      void this.load();
    }, 300);
  }
  showSupporting(label: string, ids: string[]) {
    this.search = '';
    this.section.set('Participants');
    this.supporting.set(ids);
    this.supportingLabel.set(label);
    this.status = 'submitted';
    void this.load();
  }
  clearSupporting() {
    this.supporting.set([]);
    this.supportingLabel.set('');
    void this.load();
  }
  async refreshFindings() {
    if (this.refreshing()) return;
    this.refreshing.set(true);
    this.feedback.set('');
    try {
      await this.api.call('refreshFindings', this.target());
      this.feedback.set('Findings are updating from the saved interview summaries.');
      await this.load();
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.refreshing.set(false);
    }
  }
  async refreshCommunity() {
    if (this.refreshing()) return;
    this.refreshing.set(true);
    try {
      await this.api.call('refreshCommunity', this.target());
      await this.load();
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.refreshing.set(false);
    }
  }
  private schedulePoll() {
    clearTimeout(this.pollTimer);
    if (this.destroyed || (this.report()?.state !== 'pending' &&
        this.report()?.community?.state !== 'pending')) return;
    this.pollTimer = setTimeout(() => void this.load(), 10000);
  }
  async openMatch(sessionId: string) {
    const run = ++this.detailRun;
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.exploring.set(true);
    this.error.set('');
    try {
      const v = await this.api.call<InterviewView>('detail', { ...this.target(), sessionId });
      if (this.destroyed || run !== this.detailRun) return;
      this.selected.set(v);
      this.turns.set(v.turns);
      this.nextTurn.set(v.nextCursor);
      this.tab.set('answers');
      this.confirmAction.set(null);
      this.detailError.set('');
      setTimeout(() => document.getElementById('close-interview-detail')?.focus());
    } catch (e) {
      this.error.set(this.message(e));
    } finally {
      this.exploring.set(false);
    }
  }
  async open(row: InterviewView) {
    this.previousFocus = document.activeElement as HTMLElement | null;
    this.selected.set(row);
    this.turns.set([]);
    this.nextTurn.set(null);
    this.tab.set('answers');
    this.confirmAction.set(null);
    await this.loadDetail(false);
  }
  async loadDetail(more: boolean) {
    const sessionId = this.selected()?.sessionId;
    if (!sessionId) return;
    const run = ++this.detailRun;
    this.detailLoading.set(true);
    this.detailError.set('');
    try {
      const view = await this.api.call<InterviewView>('detail', {
        ...this.target(),
        sessionId,
        cursor: more ? this.nextTurn() : undefined,
      });
      if (this.destroyed || run !== this.detailRun || this.selected()?.sessionId !== sessionId)
        return;
      this.selected.set(view);
      this.turns.set(more ? [...this.turns(), ...view.turns] : view.turns);
      this.nextTurn.set(view.nextCursor);
      if (!more) setTimeout(() => document.getElementById('close-interview-detail')?.focus());
    } catch (e) {
      if (!this.destroyed && run === this.detailRun) this.detailError.set(this.message(e));
    } finally {
      if (!this.destroyed && run === this.detailRun) this.detailLoading.set(false);
    }
  }
  close() {
    if (this.actionBusy()) return;
    ++this.detailRun;
    this.selected.set(null);
    this.confirmAction.set(null);
    this.previousFocus?.focus();
  }
  async evidence(ids: string[]) {
    this.tab.set('transcript');
    const sessionId = this.selected()?.sessionId;
    while (this.nextTurn() !== null && !ids.some((id) => this.turns().some((t) => t.id === id))) {
      await this.loadDetail(true);
      if (this.detailError() || this.selected()?.sessionId !== sessionId) return;
    }
    const id = ids.find((id) => this.turns().some((t) => t.id === id));
    if (id)
      setTimeout(() =>
        document
          .getElementById('evidence-' + id)
          ?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
      );
  }
  async retrySummary() {
    if (!this.selected() || this.actionBusy()) return;
    this.actionBusy.set(true);
    try {
      await this.api.call('retrySummary', {
        ...this.target(),
        sessionId: this.selected()!.sessionId,
      });
      await this.loadDetail(false);
      this.feedback.set('Summary queued for another attempt. The original transcript stays saved.');
      await this.load();
    } catch (e) {
      this.detailError.set(this.message(e));
    } finally {
      this.actionBusy.set(false);
    }
  }
  question(id: string) {
    return this.selected()?.settings?.questions?.find((q) => q.id === id)?.text || id;
  }
  label(status: string) {
    return (
      (
        {
          sent: 'Sent to email provider',
          queued: 'Queued',
          retry: 'Queued for resend',
          sending: 'Sending',
          failed: 'Failed',
          uncertain: 'Confirmation unavailable',
          not_requested: 'Not requested',
        } as Record<string, string>
      )[status] || status
    );
  }
  async act() {
    const selected = this.selected(),
      action = this.confirmAction();
    if (!selected || !action || this.actionBusy()) return;
    this.actionBusy.set(true);
    this.detailError.set('');
    try {
      await this.api.call(action === 'delete' ? 'delete' : 'retryEmail', {
        ...this.target(),
        sessionId: selected.sessionId,
      });
      this.confirmAction.set(null);
      if (action === 'delete') {
        ++this.detailRun;
        this.selected.set(null);
        this.answer.set(null);
        ++this.exportRun;
        this.resetReplies();
        this.feedback.set('Interview deleted. Combined findings are being refreshed.');
      } else {
        this.feedback.set('Recap queued for resend to the participant’s saved email.');
        await this.loadDetail(false);
      }
      await this.load();
    } catch (e) {
      this.detailError.set(this.message(e));
    } finally {
      this.actionBusy.set(false);
    }
  }
  async download() {
    const selected = this.selected();
    if (!selected || this.downloading()) return;
    this.downloading.set(true);
    this.detailError.set('');
    const run = this.detailRun;
    try {
      const all = [...this.turns()];
      let cursor = this.nextTurn();
      while (cursor !== null) {
        const page = await this.api.call<InterviewView>('detail', {
          ...this.target(),
          sessionId: selected.sessionId,
          cursor,
        });
        if (this.destroyed || run !== this.detailRun) return;
        all.push(...page.turns);
        cursor = page.nextCursor;
      }
      if (this.destroyed || run !== this.detailRun) return;
      const text = `${selected.title}\n${selected.name}\n${selected.email || ''}\n${selected.submittedAt || selected.createdAt}\n\n${all.map((t) => `${t.at ? `[${t.at}] ` : ''}${t.role === 'user' ? selected.name : 'Interviewer'}: ${t.text}`).join('\n\n')}`;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })),
        a = document.createElement('a');
      a.href = url;
      a.download = `livingwiki-interview-${selected.sessionId}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      this.detailError.set(this.message(e));
    } finally {
      this.downloading.set(false);
    }
  }
  onKey(event: KeyboardEvent, root: HTMLElement) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'Tab') trapCardDialogFocus(event, root);
  }
  private message(e: unknown) {
    return (
      (e as { message?: string })?.message || 'Unable to load interview findings. Please retry.'
    );
  }
  ngOnDestroy() {
    this.destroyed = true;
    ++this.loadRun;
    ++this.detailRun;
    clearTimeout(this.queryTimer);
    clearTimeout(this.pollTimer);
  }
}
