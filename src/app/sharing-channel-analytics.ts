import { DecimalPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import type { ChannelFilter, ChannelRow } from '../../functions/src/sharing-channel-model';
import { sharingChannelLabel } from './sharing-channels';
@Component({ selector: 'app-sharing-channel-analytics', imports: [DecimalPipe], templateUrl: './sharing-channel-analytics.html', styles: [`
    .scroll-hint{display:none}:host{display:block;margin:24px 0}.channels{padding:24px;border:1px solid var(--line,#dce4df);border-radius:18px;background:var(--surface,#fff);color:var(--ink,#213b32)}
    header{display:flex;justify-content:space-between;gap:16px;align-items:start}h2{margin:0;font-size:20px}p{font-size:12px;line-height:1.6;color:var(--muted,#607069);margin:10px 0}button{font:inherit;cursor:pointer;color:inherit;background:transparent;border:1px solid var(--line,#dce4df);border-radius:8px;padding:8px 10px;font-size:12px}button:focus-visible,.scroll:focus-visible{outline:3px solid #72cba5;outline-offset:2px}.scroll{overflow:auto;margin:15px 0}table{width:100%;border-collapse:collapse;font-size:12px;text-align:right;white-space:nowrap}th,td{padding:12px;border-bottom:1px solid var(--line,#dce4df)}th:first-child{text-align:left;position:sticky;inset-inline-start:0;background:var(--surface,#fff);z-index:1}.active th:first-child{background:color-mix(in srgb,var(--surface,#fff) 88%,#25a977)}thead th{font-weight:600;color:var(--muted,#607069)}tbody th button,tfoot th button{border:0;font-weight:700}.active{background:color-mix(in srgb,#25a977 12%,transparent)}tfoot{font-weight:700}.clear{color:#186a4b}small{display:block;font-size:10px;color:var(--muted,#607069)}@media(max-width:600px){.scroll-hint{display:block}.channels{padding:16px}th,td{padding:10px 8px}header{flex-wrap:wrap}}
  `] })
export class SharingChannelAnalyticsComponent {
    readonly title = input('');
    readonly from = input('');
    readonly to = input('');
    readonly audience = input('');
    readonly rows = input<ChannelRow[]>([]);
    readonly selected = input<ChannelFilter>('all');
    readonly totalVisitors = input(0);
    readonly interactive = input(true);
    readonly board = input(false);
    readonly startedAt = input<string | null>(null);
    readonly changed = output<ChannelFilter>();
    readonly label = sharingChannelLabel;
    readonly totals = computed(() => this.rows().reduce((sum, row) => ({ views: sum.views + row.views, opens: sum.opens + row.opens, conversations: sum.conversations + row.conversations, seconds: sum.seconds + row.seconds }), { views: 0, opens: 0, conversations: 0, seconds: 0 }));
    download(): void {
        const rows = this.selected() === 'all' ? this.rows() : this.rows().filter(row => row.channel === this.selected());
        const headers = [$localize `Report`, $localize `From (UTC)`, $localize `To (UTC)`, $localize `Activity audience`, $localize `Channel`, ...(this.board() ? [$localize `Board visits`] : []), $localize `Card opens`, $localize `Unique browsers`, $localize `Conversations`, $localize `Verified voice seconds`, $localize `Unavailable durations`];
        const body = [headers, ...rows.map(row => [this.title(), this.from(), this.to(), this.audience(), this.label(row.channel), ...(this.board() ? [row.views] : []), row.opens, ((row.views || row.opens || row.conversations) && !row.visitors ? '' : row.visitors), row.conversations, row.seconds, row.unknownDurations])];
        const csv = '\uFEFF' + body.map(row => row.map(value => '"' + (/^[\s]*[=+\-@]/.test(String(value)) ? "'" + String(value) : String(value)).replace(/"/g, '""') + '"').join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `sharing-channels-${this.selected()}-${this.from()}-${this.to()}.csv`;
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
}
