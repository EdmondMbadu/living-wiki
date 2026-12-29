import { RecapLandscape } from '../recap-landscape';
import { RecapWikiSave } from './recap-wiki-save';
import { takeawayText } from '../../../functions/src/recap-takeaway';
import { recapReturnPath } from '../../../functions/src/recap-visual';
import { answerRecapParagraphs } from '../../../functions/src/answer-card-recap';
import { isPlatformBrowser } from '@angular/common';
import { Component, computed, inject, PLATFORM_ID, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { AnswerCardItem } from '../atlas.models';
import { AnswerCardService } from '../answer-card.service';
import { AnswerQuizService } from '../answer-quiz.service';
import { AuthService } from '../auth.service';
import { ChatLocationMapComponent } from '../chat-location-map/chat-location-map';
import { CardProgress } from '../card-progress/card-progress';
import { ThemeToggleComponent } from '../theme-toggle/theme-toggle';
import { getPublicAppUrl } from '../firebase.config';

@Component({
  selector: 'app-answer-card',
  imports: [RecapLandscape, RecapWikiSave, RouterLink, ThemeToggleComponent, ChatLocationMapComponent, CardProgress],
  templateUrl: './answer-card.html',
  styleUrl: './answer-card.css',
})
export class AnswerCardComponent {
  readonly templateText = {
    message1: $localize`Making quiz...`,
    message2: $localize`Make quiz`,
    message3: $localize`Copied`,
    message4: $localize`Copy link`,
    message5: $localize`Copy`,
    message6: $localize`s`,
    message7: $localize`Unlike this answer card`,
    message8: $localize`Like this answer card`,
  };
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly answerCardService = inject(AnswerCardService);
  private readonly answerQuizService = inject(AnswerQuizService);
  private readonly authService = inject(AuthService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly card = signal<AnswerCardItem | null>(null);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly copied = signal(false);
  readonly shared = signal(false);
  readonly shareModalOpen = signal(false);
  readonly shareFeedback = signal<string | null>(null);
  readonly liking = signal(false);
  readonly liked = signal(false);
  readonly creatingQuiz = signal(false);
  readonly nextLabel = $localize`:@@recapNextMove:Your next move`;
  readonly showDestination = signal(this.route.snapshot.queryParamMap?.get('save') === 'takeaway');
  readonly signedIn = this.authService.isAuthenticated;
  readonly copyStatus = signal('');
  readonly takeaway = computed(() => {
    const value = this.card()?.visual?.takeaway;
    return value ? takeawayText(value, this.nextLabel) : '';
  });

  async copyTakeaway() {
    if (!this.takeaway()) return;
    const ok = await this.copyShareText(this.takeaway());
    this.copyStatus.set(ok ? this.templateText.message3 : $localize`:@@recapCopyError:Select the takeaway text to copy it manually.`);
  }

  async chooseWiki() {
    const card = this.card();
    if (!card || !this.takeaway()) return;
    if (!this.signedIn()) {
      const resume = this.resume();
      const path = resume ? resume.path + (resume.params ? '?card=' + resume.params.card : '') : '';
      const redirectTo = this.router.serializeUrl(this.router.createUrlTree(['/answer-card', card.id], {
        queryParams: { save: 'takeaway' }, fragment: path ? 'resume=' + path : undefined,
      }));
      await this.router.navigate(['/sign-in'], { queryParams: { redirectTo } });
      return;
    }
    this.showDestination.set(true);
  }

  // Angular has already decoded the fragment. Do not carry it into the share URL.
  readonly resume = computed(() => {
    if (!this.card()?.visual) return null;
    const fragment = this.route.snapshot.fragment ?? '';
    if (!fragment.startsWith('resume=')) return null;
    const [path, card] = recapReturnPath(fragment.slice(7)).split('?card=');
    return path ? { path, params: card ? { card } : null } : null;
  });

  readonly shareUrl = computed(() => {
    const card = this.card();
    if (!card) {
      return '';
    }
    if (this.isBrowser) {
      const baseUrl = getPublicAppUrl() || window.location.origin;
      return `${baseUrl}/share/answer-card/${card.id}`;
    }
    return `/share/answer-card/${card.id}`;
  });

  readonly storyImageUrl = computed(() => {
    const url = this.shareUrl();
    return url ? `${url}/story.png?v=recap-v2` : '';
  });

  readonly contextName = computed(() => this.card()?.atlasName?.trim() || 'LivingWiki');
  readonly contextInitials = computed(() =>
    this.contextName()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toLocaleUpperCase(),
  );
  readonly answerParagraphs = computed(() => answerRecapParagraphs(this.card()?.answerPreview));

  constructor() {
    const cardId = this.route.snapshot.paramMap.get('cardId')?.trim() ?? '';
    void this.loadCard(cardId);
  }

  async copyLink(): Promise<void> {
    const url = this.shareUrl();
    if (!url || !this.isBrowser) {
      return;
    }

    await this.copyShareText(url);
    this.copied.set(true);
    this.shareFeedback.set('Link copied');
    setTimeout(() => this.copied.set(false), 1400);
    setTimeout(() => this.shareFeedback.set(null), 1800);
  }

  openSharePage(): void {
    const url = this.shareUrl();
    if (!url || !this.isBrowser) {
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  downloadStoryCard(): void {
    const card = this.card();
    const url = this.storyImageUrl();
    if (!card || !url || !this.isBrowser) {
      return;
    }

    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `my-living-wiki-${card.id}-story.png`;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    this.shareFeedback.set('Story card downloading');
    setTimeout(() => this.shareFeedback.set(null), 1800);
  }

  openShareModal(): void {
    this.shareModalOpen.set(true);
    this.shareFeedback.set(null);
  }

  closeShareModal(): void {
    this.shareModalOpen.set(false);
    this.shareFeedback.set(null);
  }

  async nativeShareCard(): Promise<void> {
    const card = this.card();
    const url = this.shareUrl();
    if (!card || !url || !this.isBrowser) {
      return;
    }

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: card.title,
          text: card.subtitle,
          url,
        });
      } else {
        await this.copyShareText(url);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      this.shareFeedback.set('Share failed. Link copied instead.');
      await this.copyShareText(url);
      setTimeout(() => this.shareFeedback.set(null), 2200);
      return;
    }
    this.shared.set(true);
    this.shareFeedback.set(
      typeof navigator.share === 'function' ? 'Share sheet opened' : 'Link copied',
    );
    setTimeout(() => this.shared.set(false), 1400);
    setTimeout(() => this.shareFeedback.set(null), 1800);
  }

  async shareTo(platform: string): Promise<void> {
    const card = this.card();
    const url = this.shareUrl();
    if (!card || !url || !this.isBrowser) {
      return;
    }

    const text = this.shareText(card);
    await this.copyShareText(`${text}\n${url}`);
    this.shareFeedback.set(this.copyPlatformLabel(platform));
    setTimeout(() => this.shareFeedback.set(null), 2200);
  }

  async likeCard(): Promise<void> {
    const card = this.card();
    if (!card || this.liking()) {
      return;
    }

    this.liking.set(true);
    try {
      const visitorId = this.getVisitorId();
      const result = await this.answerCardService.likeAnswerCard(card.id, visitorId);
      this.liked.set(result.liked);
      this.card.set({ ...card, likeCount: result.likeCount });
      this.markLiked(card.id, result.liked);
      this.shareFeedback.set(result.liked ? 'Liked' : 'Like removed');
      setTimeout(() => this.shareFeedback.set(null), 1200);
    } catch {
      this.shareFeedback.set('Could not like this card. Try again.');
      setTimeout(() => this.shareFeedback.set(null), 2200);
    } finally {
      this.liking.set(false);
    }
  }

  async createQuiz(): Promise<void> {
    const card = this.card();
    if (!card || this.creatingQuiz()) {
      return;
    }

    if (!this.authService.isAuthenticated()) {
      await this.router.navigate(['/sign-in'], {
        queryParams: { redirectTo: `/answer-card/${card.id}` },
      });
      return;
    }

    this.creatingQuiz.set(true);
    this.shareFeedback.set(null);
    try {
      const quiz = await this.answerQuizService.createQuizFromAnswerCard(card.id);
      await this.router.navigate(['/quiz', quiz.id]);
    } catch (error) {
      this.shareFeedback.set(
        error instanceof Error ? error.message : 'Could not create a quiz from this card.',
      );
      setTimeout(() => this.shareFeedback.set(null), 2600);
    } finally {
      this.creatingQuiz.set(false);
    }
  }

  mapLink(searchQuery: string): string {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(searchQuery)}`;
  }

  shareText(card: AnswerCardItem): string {
    return `${card.title} — ${card.subtitle}`;
  }

  shareHref(platform: string): string {
    const card = this.card();
    const url = this.shareUrl();
    if (!card || !url) {
      return '#';
    }

    const text = this.shareText(card);
    const encodedUrl = encodeURIComponent(url);
    const encodedTitle = encodeURIComponent(card.title);
    const encodedText = encodeURIComponent(text);
    const encodedTextWithUrl = encodeURIComponent(`${text}\n${url}`);
    const shareTargets: Record<string, string> = {
      x: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
      facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      reddit: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
      whatsapp: `https://wa.me/?text=${encodedTextWithUrl}`,
      email: `mailto:?subject=${encodedTitle}&body=${encodedTextWithUrl}`,
    };
    return shareTargets[platform] ?? '#';
  }

  private async loadCard(cardId: string): Promise<void> {
    if (!cardId) {
      this.errorMessage.set($localize`Answer card not found.`);
      this.isLoading.set(false);
      return;
    }

    try {
      const card = await this.answerCardService.getAnswerCard(cardId);
      this.card.set(card);
      this.liked.set(this.hasLiked(card.id));
    } catch (error) {
      this.errorMessage.set(
        error instanceof Error ? error.message : $localize`Answer card not found.`,
      );
    } finally {
      this.isLoading.set(false);
    }
  }

  private getVisitorId(): string {
    if (!this.isBrowser) {
      return 'server';
    }

    const storageKey = 'living-wiki:answer-card-visitor-id';
    const existing = window.localStorage.getItem(storageKey);
    if (existing) {
      return existing;
    }

    const created =
      typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(storageKey, created);
    return created;
  }

  private hasLiked(cardId: string): boolean {
    return (
      this.isBrowser &&
      window.localStorage.getItem(`living-wiki:answer-card-liked:${cardId}`) === 'true'
    );
  }

  private markLiked(cardId: string, liked: boolean): void {
    if (this.isBrowser) {
      const key = `living-wiki:answer-card-liked:${cardId}`;
      if (liked) window.localStorage.setItem(key, 'true');
      else window.localStorage.removeItem(key);
    }
  }

  private async copyShareText(text: string): Promise<boolean> {
    if (!this.isBrowser) {
      return false;
    }

    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through for browsers that expose Clipboard API but deny this call.
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      textarea.remove();
    }
  }

  private copyPlatformLabel(platform: string): string {
    const labels: Record<string, string> = {
      instagram: 'Copied for Instagram',
      tiktok: 'Copied for TikTok',
      youtube: 'Copied for YouTube',
    };
    return labels[platform] ?? 'Copied';
  }
}
