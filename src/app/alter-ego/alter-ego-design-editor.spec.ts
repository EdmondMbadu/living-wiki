import { Component, signal, provideZonelessChangeDetection, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AlterEgoDesignEditor } from './alter-ego-design-editor';
import { AlterEgoService } from './alter-ego.service';
import { ALTER_EGO_DEFAULTS, type AlterEgoSettings } from '../../../functions/src/alter-ego-model';
import { normalizeBoardCardConversation } from '../boards/talking-card';
@Component({
  imports: [AlterEgoDesignEditor],
  template: `<app-alter-ego-design-editor
    boardId="board"
    [settings]="settings()"
    (settingsChange)="settings.set($event)"
  />`,
})
class Host {
  settings = signal<AlterEgoSettings>(structuredClone(ALTER_EGO_DEFAULTS));
  editor = viewChild.required(AlterEgoDesignEditor);
}
describe('Alter Ego souvenir design editor', () => {
  let api: { call: jasmine.Spy };
  beforeEach(async () => {
    api = { call: jasmine.createSpy('call') };
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideZonelessChangeDetection(), { provide: AlterEgoService, useValue: api }],
    }).compileComponents();
  });
  async function fixture(settings = structuredClone(ALTER_EGO_DEFAULTS)) {
    const f = TestBed.createComponent(Host);
    f.componentInstance.settings.set(settings);
    f.detectChanges();
    await f.whenStable();
    return { f, h: f.componentInstance, c: f.componentInstance.editor() };
  }
  it('keeps the current default without uploading or generating anything on opening or saving', async () => {
    const { f, c } = await fixture();
    expect(c.custom()).toBeFalse();
    expect(c.valid()).toBeTrue();
    expect(api.call).not.toHaveBeenCalled();
    expect(f.nativeElement.textContent).toContain('Current default');
    f.destroy();
  });
  it('preserves old custom text and persists a new custom design through board normalization', async () => {
    const { f, h, c } = await fixture({
      ...ALTER_EGO_DEFAULTS,
      portraitStyle: 'Mona Lisa-inspired painting',
    });
    expect(c.custom()).toBeTrue();
    expect(h.settings().portraitStyle).toContain('Mona Lisa');
    c.frame('match');
    f.detectChanges();
    const normalized = normalizeBoardCardConversation({
      provider: 'atlas',
      atlasId: 'avatar',
      openingMessage: 'Hi',
      alterEgo: h.settings(),
    });
    expect(normalized?.alterEgo?.design?.frame).toBe('match');
    expect(normalized?.alterEgo?.portraitStyle).toContain('Mona Lisa');
    f.destroy();
  });
  it('requires words or a reference for custom design and restores the default completely', async () => {
    const { f, h, c } = await fixture();
    c.customize();
    f.detectChanges();
    expect(c.valid()).toBeFalse();
    c.describe('Renaissance painting');
    f.detectChanges();
    expect(c.valid()).toBeTrue();
    c.restoreDefault();
    f.detectChanges();
    expect(c.custom()).toBeFalse();
    expect(h.settings().portraitStyle).toBe(ALTER_EGO_DEFAULTS.portraitStyle);
    expect(h.settings().design?.reference).toBeUndefined();
    f.destroy();
  });
  it('uploads a separate style reference, supports image-only design, and leaves host/visitor images untouched', async () => {
    const { f, h, c } = await fixture();
    c.customize();
    f.detectChanges();
    api.call.and.resolveTo({
      reference: { boardId: 'board', id: 'a'.repeat(64) },
      image: 'data:image/jpeg;base64,style',
    });
    await c.upload(new File(['pixels'], 'painting.png', { type: 'image/png' }));
    f.detectChanges();
    await f.whenStable();
    expect(api.call.calls.first().args[1].action).toBe('upload');
    expect(h.settings().design?.reference?.id).toBe('a'.repeat(64));
    expect(h.settings().portraitStyle).toBe('');
    expect(c.valid()).toBeTrue();
    expect(c.referenceImage()).toContain('style');
    c.removeReference();
    f.detectChanges();
    expect(h.settings().design?.reference).toBeUndefined();
    expect(c.valid()).toBeFalse();
    f.destroy();
  });
  it('keeps the previous reference on failed replacement and rejects invalid files before calling the server', async () => {
    api.call.and.resolveTo({ image: 'data:image/jpeg;base64,old' });
    const { f, h, c } = await fixture({
      ...ALTER_EGO_DEFAULTS,
      portraitStyle: 'Watercolor',
      design: {
        mode: 'custom',
        frame: 'match',
        reference: { boardId: 'board', id: 'b'.repeat(64) },
      },
    });
    const count = api.call.calls.count();
    await c.upload(new File(['bad'], 'doc.pdf', { type: 'application/pdf' }));
    expect(api.call.calls.count()).toBe(count);
    api.call.and.rejectWith(new Error('Upload failed'));
    await c.upload(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }));
    expect(h.settings().design?.reference?.id).toBe('b'.repeat(64));
    expect(c.error()).toContain('previous design');
    f.destroy();
  });
  it('generates a sample only on demand, blocks duplicate actions and discards stale previews', async () => {
    const { f, h, c } = await fixture();
    let resolve!: (v: any) => void;
    api.call.and.returnValue(new Promise((r) => (resolve = r)));
    const work = c.testStyle();
    expect(c.savingBlocked()).toBeTrue();
    await c.testStyle();
    expect(api.call).toHaveBeenCalledTimes(1);
    h.settings.update((s) => ({ ...s, title: 'A changed title' }));
    f.detectChanges();
    resolve({ image: 'data:image/png;base64,stale' });
    await work;
    expect(c.previewImage()).toBe('');
    expect(c.busy()).toBeFalse();
    f.destroy();
  });
  it('restores managed references on reopen without generating a sample and reports missing references', async () => {
    api.call.and.rejectWith(new Error('Missing'));
    const { f, c } = await fixture({
      ...ALTER_EGO_DEFAULTS,
      portraitStyle: 'Oil paint',
      design: {
        mode: 'custom',
        frame: 'match',
        reference: { boardId: 'board', id: 'c'.repeat(64) },
      },
    });
    expect(api.call.calls.first().args[1].action).toBe('read');
    expect(c.referenceError()).toContain('could not be loaded');
    expect(c.savingBlocked()).toBeTrue();
    expect(api.call.calls.allArgs().some((a) => a[1].action === 'preview')).toBeFalse();
    f.destroy();
  });
});
