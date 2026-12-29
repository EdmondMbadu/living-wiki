import { Component, input } from '@angular/core';

const paths = {
  search: 'M20.5 20.5l-5-5 M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  bag: 'M4.4 7.5h15.2L21 19a2 2 0 0 1-2 2.2H5A2 2 0 0 1 3 19ZM8.5 9.5v-4a3.5 3.5 0 1 1 7 0v4',
  mic: 'M8.5 5a3.5 3.5 0 0 1 7 0v6a3.5 3.5 0 0 1-7 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
  listen: 'M3 16v-4a9 9 0 0 1 18 0v4M3 14h4v7H5a2 2 0 0 1-2-2Zm18 0h-4v7h2a2 2 0 0 0 2-2Z',
  close: 'M5 5l14 14M5 19 19 5',
  menu: 'M3 6h18M3 12h18M3 18h18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  zoom: 'M20.5 20.5l-5-5 M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM7.5 10.5h6M10.5 7.5v6',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  turn: 'M8 7C-3 9-1 16 12 16s15-7 4-9M9 13l3 3-3 3',
  mail: 'M4 5h16a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H4a1.5 1.5 0 0 1-1.5-1.5v-11A1.5 1.5 0 0 1 4 5Zm-1 1 9 7 9-7',
};

@Component({
  selector: 'shop-icon',
  host: { 'aria-hidden': 'true' },
  styles: ':host{display:inline-flex;flex-shrink:0;width:1.25em;height:1.25em}svg{width:100%;height:100%}',
  template: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path [attr.d]="icons[name()]"/></svg>`,
})
export class ShopIcon {
  readonly icons = paths;
  readonly name = input.required<keyof typeof paths>();
}
