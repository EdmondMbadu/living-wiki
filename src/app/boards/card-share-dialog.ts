import { RouterLink } from '@angular/router';
import { channelLink, type SharingChannel } from '../../../functions/src/sharing-channel-model';
import { SharingChannelPickerComponent, SharingChannelsService, sharingChannelLabel } from '../sharing-channels';
import type { BoardTranslationLanguage } from './board-translation';
import { AfterViewInit, Component, ElementRef, HostListener, OnDestroy, ViewChild, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { generateQrSvg, generateQrSvgDataUrl } from '../qr-code';
import { prepareQrContent } from '../qr-links';
import { prepareShareLink, shareLinkUrl } from '../share-links';
import { canShareCardPublicly, directLiveCard, findCardPath, publicCardUrl, type ShareableBoard } from './card-share';
import { trapCardDialogFocus } from './card-dialog-focus';

@Component({
  selector: 'app-card-share-dialog',
  templateUrl: './card-share-dialog.html',
  imports:[SharingChannelPickerComponent,RouterLink],
})
export class CardShareDialogComponent implements AfterViewInit, OnDestroy {
  readonly boards = input.required<readonly ShareableBoard[]>();
  readonly target = input.required<{ boardId: string; cardId?: string }>();
  readonly contentLanguage = input<BoardTranslationLanguage | null>(null);
  readonly closed = output<void>();
  readonly feedback = signal<string | null>(null);
  private readonly channels=inject(SharingChannelsService);
  readonly channel=signal<SharingChannel>('online');readonly defaultChannel=signal<SharingChannel|null>(null);
  readonly canManage=signal(false);readonly saving=signal(false);readonly settingsLoading=signal(true);readonly settingsError=signal('');readonly busy=signal(false);
  readonly channelLabel=sharingChannelLabel;
  private readonly previousFocus=typeof document==='undefined'?null:document.activeElement as HTMLElement|null;
  private destroyed=false;private settingsSequence=0;private channelTouched=false;
  constructor(){effect(()=>{const target=this.target();untracked(()=>{this.channelTouched=false;this.channel.set('online');this.defaultChannel.set(null);this.canManage.set(false);void this.loadSettings(target);});});}
  async loadSettings(target=this.target()):Promise<void>{
    const sequence=++this.settingsSequence;this.settingsLoading.set(true);this.settingsError.set('');
    try{const settings=await this.channels.load(target.boardId);if(sequence!==this.settingsSequence)return;
      this.canManage.set(settings.canManage);const value=settings.defaults[target.cardId || '']||null;this.defaultChannel.set(value);
      if(!this.channelTouched)this.channel.set(value||'online');
    }catch{if(sequence===this.settingsSequence)this.settingsError.set($localize`Channel defaults could not be loaded. You can still share a selected channel link.`);}
    finally{if(sequence===this.settingsSequence)this.settingsLoading.set(false);}
  }
  selectChannel(channel:SharingChannel):void{this.channelTouched=true;this.channel.set(channel);this.feedback.set(null);}
  async saveDefault(clear=false):Promise<void>{
    if(this.saving() || !this.target().cardId)return;const target=this.target(),value=clear?null:this.channel();this.saving.set(true);this.settingsError.set('');
    try{const settings=await this.channels.saveDefault(target.boardId,target.cardId!,value);if(this.target()!==target)return;this.defaultChannel.set(settings.defaults[target.cardId || '']||null);this.feedback.set($localize`Sharing default saved. Earlier activity is unchanged.`);}
    catch(e){this.settingsError.set(e instanceof Error?e.message:$localize`Could not save the sharing default.`);}finally{this.saving.set(false);}
  }
  readonly board = computed(() => this.boards().find((board) => board.id === this.target().boardId) ?? null);
  readonly path = computed(() => {
    const board = this.board();
    return board ? findCardPath(board.cards, this.target().cardId || '') : null;
  });
  readonly title = computed(() => this.target().cardId ? this.path()?.card.title || 'card' : this.board()?.title || $localize`Board`);
  readonly view=signal<'board'|'stack'>('board');
  readonly analyticsPath=computed(()=>this.target().cardId ? ['/manage/boards',this.target().boardId,'cards',this.target().cardId!,'analytics'] : ['/manage/boards',this.target().boardId,'analytics']);
  readonly opensTalkingCard = computed(() => this.opensLive() && !!this.path()?.card.conversation?.atlasId);
  readonly opensLive = computed(() => {
    const board = this.board();
    return !!board && !!directLiveCard(board.cards, this.target().cardId || '');
  });
  readonly allowed = computed(() => {
    const board = this.board();
    const path = this.path();
    // A QR encodes a link; the destination still enforces access permissions.
    return !!board && (!this.target().cardId || !!path);
  });
  readonly accessRestricted = computed(() => {
    const board = this.board();
    return !!board && !canShareCardPublicly(board.visibility, board.teamDraft, this.path()?.authorOnly || false);
  });
  readonly destination = computed(() => {
    if(!this.allowed())return '';
    const url=new URL(publicCardUrl(this.target().boardId,this.target().cardId || '',this.contentLanguage()));
    if(!this.target().cardId){url.searchParams.delete('card');if(this.view()==='stack')url.searchParams.set('view','stack');}
    return channelLink(url.toString(),this.channel());
  });
  readonly url = computed(() => shareLinkUrl(this.destination()));
  readonly qrImage = computed(() => this.url() ? generateQrSvgDataUrl(this.url()) : '');
  @ViewChild('closeButton') private closeButton?: ElementRef<HTMLButtonElement>;

  ngAfterViewInit(): void {
    this.closeButton?.nativeElement.focus();
  }

  ngOnDestroy(): void {
    this.destroyed=true;++this.settingsSequence;
    if (typeof window === 'undefined') return;
    const cardId = this.target().cardId;
    window.setTimeout(() => {
      if(!cardId && this.previousFocus?.isConnected){this.previousFocus.focus();return;}
      (document.querySelector<HTMLButtonElement>('.card-focus-dialog__close')
        ?? document.getElementById(`card-action-trigger-card:${cardId}`)
        ?? document.querySelector<HTMLButtonElement>('.stack-viewer-actions button'))?.focus();
    }, 0);
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') { event.preventDefault(); this.closed.emit(); }
    else if (event.key === 'Tab') {
      const root = this.closeButton?.nativeElement.closest<HTMLElement>('.card-share-dialog');
      if (root) trapCardDialogFocus(event, root);
    }
  }

  async copyUrl(): Promise<void> {
    const destination = this.destination();
    if (!destination) return;
    const url = await prepareShareLink(destination);
    if (this.destination() !== destination) return;
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        copied = await Promise.race([
          navigator.clipboard.writeText(url).then(() => true),
          new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), 700)),
        ]);
      } catch { /* Fall through to selection-based copying. */ }
    }
    if (!copied) {
      const field = document.createElement('textarea');
      field.value = url;
      field.readOnly = true;
      field.style.position = 'fixed';
      field.style.left = '-9999px';
      document.body.appendChild(field);
      field.select();
      copied = document.execCommand('copy');
      field.remove();
    }
    this.feedback.set(copied ? $localize`Card link copied.` : $localize`Copy failed. You can select the link above.`);
  }

  private downloadBlob(blob: Blob, extension: 'svg' | 'png', channel:SharingChannel): void {
    const filename = this.title().toLowerCase().normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'card';
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${filename}-${channel}-qr.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async download(format: 'svg' | 'png'): Promise<void> {
    if(this.busy())return;
    const destination=this.destination(), channel=this.channel();
    if(!destination)return;
    this.busy.set(true);this.feedback.set(null);
    try {
      const url=await prepareShareLink(destination);
      if(this.destroyed || this.destination()!==destination)return;
      const svg=generateQrSvg(url);
      if(format==='svg'){this.downloadBlob(new Blob([svg],{type:'image/svg+xml'}),'svg',channel);return;}
      const image=new Image();image.src=`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;await image.decode();
      if(this.destroyed || this.destination()!==destination)return;
      const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=1200;
      const context=canvas.getContext('2d');if(!context)throw Error('Canvas unavailable');
      context.imageSmoothingEnabled=false;context.drawImage(image,0,0,1200,1200);
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('PNG unavailable');
      if(!this.destroyed && this.destination()===destination)this.downloadBlob(blob,'png',channel);
    }catch{this.feedback.set($localize`QR download failed. Please try again or choose SVG.`);}finally{this.busy.set(false);}
  }
}
