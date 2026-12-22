import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// Critical call controls stay recognizable while offline or if external fonts are blocked.
const people =
  'M10 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M3 20v-1c0-5 14-5 14 0v1H3M17 4.8a4 4 0 0 1 0 6.6M18 15c2 .4 3.8 1.8 3.8 4v1h-2';
const paths = {
  call: 'M6.2 2.5a2 2 0 0 1 1.9 1.4l1 3.4a2 2 0 0 1-.5 2l-1.4 1.4a14 14 0 0 0 6.1 6.1l1.4-1.4a2 2 0 0 1 2-.5l3.4 1a2 2 0 0 1 1.4 1.9v1.7a2 2 0 0 1-2.2 2C10.4 20.8 3.2 13.6 2.5 4.7a2 2 0 0 1 2-2.2zM14 3q6 1 7 7m-7-3q2 .4 3 3',
  groups: people,
  group: people,
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8M4 20v-1c0-5 16-5 16 0v1H4',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v3M9 21h6',
  mic_off:
    'M3 3l18 18M9 4.6a3 3 0 0 1 6 1.4v5M9 9v2a3 3 0 0 0 4.8 2.4M5 10v1a7 7 0 0 0 11.9 5M19 10v1q0 1.2-.5 2.5M12 18v3M9 21h6',
  grid_view: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  close: 'M5 5l14 14M5 19L19 5',
  cloud_off: 'M3 3l18 18M6 8a5 5 0 0 0 0 10h11M10 5a6 6 0 0 1 8 5 4 4 0 0 1 3 6',
  arrow_forward: 'M4 12h16m-7-7 7 7-7 7',
  arrow_upward: 'M12 20V4m-7 7 7-7 7 7',
  push_pin: 'M7 4h10m-8 0v6l-3 3v2h12v-2l-3-3V4m-3 11v6',
  more_horiz:
    'M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2M12 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2M19 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2',
  sync: 'M4 10a8 8 0 0 1 14-3l2 2m0-5v5h-5M20 14a8 8 0 0 1-14 3l-2-2m0 5v-5h5',
  front_hand:
    'M7 14V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v7c0 7-8 9-12 4l-4-6c-1-2 1-3 2-2Z',
  play_arrow: 'M7 4l13 8-13 8Z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  volume_up: 'M4 9h4l5-4v14l-5-4H4zM16 9q3 3 0 6M19 6q6 6 0 12',
  volume_off: 'M3 3l18 18M4 9h4l5 5v5l-5-4H4zM10 7l3-2v4M18 6q4 4 2 10',
  forum: 'M4 4h16a1 1 0 0 1 1 1v11H9l-6 4V5a1 1 0 0 1 1-1zM7 9h10m-10 3h6',
  closed_caption: 'M3 5h18v14H3zM10 10a2.5 2.5 0 1 0 0 4M17 10a2.5 2.5 0 1 0 0 4',
  call_end: 'M2 13c3-7 17-7 20 0l-3 4-4-2v-3a12 12 0 0 0-6 0v3l-4 2z',
};
@Component({
  selector: 'app-panel-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template:
    '<svg width="100%" height="100%" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path [attr.d]="paths[icon()]" /></svg>',
})
export class PanelIcon {
  readonly paths = paths;
  readonly icon = input.required<keyof typeof paths>();
}
