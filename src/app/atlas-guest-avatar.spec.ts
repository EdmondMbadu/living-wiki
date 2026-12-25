import { AtlasService } from './atlas.service';

describe('guest character preparation', () => {
  function setup() {
    const load = jasmine.createSpy('load').and.callFake(async (id: string) => ({ id }));
    const uid = jasmine.createSpy('uid').and.returnValue(null);
    const service: AtlasService = Object.assign(Object.create(AtlasService.prototype), {
      authService: { uid }, loadTalkingCardAvatar: load,
    });
    return { service, load, uid };
  }

  it('shares one request between pointer entry, focus, routing and the first conversation only', async () => {
    const { service, load } = setup();
    for (let i = 0; i < 3; i++) service.prepareGuestAvatar('guide', 'board', 'card');
    expect((await service.getTalkingCardAvatar('guide', 'board', 'card'))?.id).toBe('guide');
    expect(load).toHaveBeenCalledTimes(1);
    await service.getTalkingCardAvatar('guide', 'board', 'card');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not reuse another placement, an expired profile or a guest profile after sign-in', async () => {
    const { service, load, uid } = setup();
    const clock = spyOn(Date, 'now').and.returnValue(0);
    service.prepareGuestAvatar('guide', 'board', 'card');
    await service.getTalkingCardAvatar('guide', 'board', 'different');
    service.prepareGuestAvatar('guide', 'board', 'card');
    clock.and.returnValue(16000);
    await service.getTalkingCardAvatar('guide', 'board', 'card');
    service.prepareGuestAvatar('guide', 'board', 'card');
    uid.and.returnValue('signed-in');
    await service.getTalkingCardAvatar('guide', 'board', 'card');
    expect(load).toHaveBeenCalledTimes(6);
  });
});
