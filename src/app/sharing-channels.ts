import { Component, Injectable, PLATFORM_ID, inject, input, output } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from './firebase.client';
import { AuthService } from './auth.service';
import { type SharingChannel, type RecordedChannel, type ChannelFilter } from '../../functions/src/sharing-channel-model';
export const sharingChannelOptions: ReadonlyArray<{
    value: SharingChannel;
    label: string;
}> = [
    { value: 'flyer', label: $localize `Flyer` }, { value: 'mug', label: $localize `Mug` }, { value: 'online', label: $localize `Online` },
    { value: 'postcard', label: $localize `Postcard` }, { value: 'marker', label: $localize `Marker` },
];
export function sharingChannelLabel(value: RecordedChannel | ChannelFilter): string {
    return value === 'all' ? $localize `All channels` : sharingChannelOptions.find(option => option.value === value)?.label || $localize `Unknown`;
}
export type SharingSettings = {
    canManage: boolean;
    defaults: Record<string, SharingChannel>;
};
@Injectable({ providedIn: 'root' })
export class SharingChannelsService {
    private readonly functions = isPlatformBrowser(inject(PLATFORM_ID)) ? getFirebaseFunctions() : null;
    private readonly auth = inject(AuthService);
    private async call(data: object): Promise<SharingSettings> {
        if (!this.functions)
            throw Error($localize `Sharing settings are available in your browser.`);
        await this.auth.waitForReady();
        return (await httpsCallable<object, SharingSettings>(this.functions, 'manageSharingChannels')(data)).data;
    }
    load(boardId: string) { return this.call({ action: 'get', boardId }); }
    saveDefault(boardId: string, cardId: string, channel: SharingChannel | null) { return this.call({ action: 'set-default', boardId, cardId, channel }); }
}
@Component({ selector: 'app-sharing-channel-picker', templateUrl: './sharing-channel-picker.html', styles: [`
    :host{display:block}fieldset{border:0;padding:0;margin:0}legend{font-size:13px;font-weight:700;margin-bottom:9px;color:var(--ink,#213b32)}
    .choices{display:flex;flex-wrap:wrap;gap:7px}.choices button{min-height:44px;font:inherit;font-size:12px;font-weight:650;padding:8px 13px;border:1px solid var(--line,#dce4df);border-radius:999px;background:var(--surface,#fff);color:var(--ink,#213b32);cursor:pointer}
    .choices button.selected{background:#186a4b;border-color:#186a4b;color:white}.choices button:focus-visible{outline:3px solid #72cba5;outline-offset:2px}p{font-size:12px;color:var(--muted,#607069);margin:9px 0}
  `] })
export class SharingChannelPickerComponent {
    readonly options = sharingChannelOptions;
    readonly value = input<SharingChannel>('online');
    readonly disabled = input(false);
    readonly selected = output<SharingChannel>();
}
