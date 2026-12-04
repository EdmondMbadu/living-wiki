export class VoiceAvailabilityError extends Error {}
export class VoiceActivationError extends Error {}

/** Only a confirmed missing voice is unavailable; outages must remain retryable. */
export class VoiceAvailability {
  private readonly cache = new Map<string, { available: boolean; checkedAt: number }>();

  constructor(
    private readonly request: (url: string, init?: RequestInit) => Promise<Response>,
    private readonly now: () => number = Date.now,
  ) {}

  async check(voiceId: string, fresh = false): Promise<boolean> {
    const cached = this.cache.get(voiceId);
    if (!fresh && cached && this.now() - cached.checkedAt < (cached.available ? 6 * 60 * 60_000 : 60_000)) {
      return cached.available;
    }
    const response = await this.request(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`);
    const available = response.ok;
    if (!available) {
      const body = await response.json().catch(() => null) as { detail?: { status?: string; code?: string } } | null;
      if (response.status !== 404 && body?.detail?.status !== 'voice_not_found' && body?.detail?.code !== 'voice_not_found') {
        throw new VoiceAvailabilityError('Voice availability could not be checked. Please try again.');
      }
    }
    this.cache.set(voiceId, { available, checkedAt: this.now() });
    return available;
  }

  /** A shared voice can exist in the public library before it is added to this account. */
  async ensureCatalogVoice(voiceId: string, name: string): Promise<string | null> {
    if (await this.check(voiceId, true)) return voiceId;
    const sharedVoice = await this.findSharedVoice(voiceId, name);
    if (!sharedVoice) return null;
    const response = await this.request(
      `https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(sharedVoice.public_owner_id)}/${encodeURIComponent(voiceId)}`,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ new_name: name }) },
    );
    if (!response.ok) {
      // Another request may already have enabled the same shared voice.
      if (await this.check(voiceId, true)) return voiceId;
      throw new VoiceActivationError('The selected shared voice could not be enabled.');
    }
    const body = await response.json() as { voice_id?: string };
    if (!body.voice_id || !await this.check(body.voice_id, true)) {
      throw new VoiceActivationError('The selected shared voice could not be verified after enabling it.');
    }
    return body.voice_id;
  }

  private async findSharedVoice(voiceId: string, name: string): Promise<{ public_owner_id: string } | null> {
    for (let page = 0; page < 5; page++) {
      const url = new URL('https://api.elevenlabs.io/v1/shared-voices');
      url.searchParams.set('search', name);
      url.searchParams.set('page_size', '100');
      url.searchParams.set('page', String(page));
      const response = await this.request(url.toString());
      if (!response.ok) throw new VoiceAvailabilityError('The shared voice library could not be checked.');
      const body = await response.json() as { voices?: Array<{ voice_id?: string; public_owner_id?: string }>; has_more?: boolean };
      if (!Array.isArray(body.voices)) throw new VoiceAvailabilityError('The shared voice library could not be checked.');
      // Names are only search hints. Never activate a different voice with a similar name.
      const exact = body.voices.find(voice => voice.voice_id === voiceId && voice.public_owner_id);
      if (exact?.public_owner_id) return { public_owner_id: exact.public_owner_id };
      if (!body.has_more) return null;
    }
    throw new VoiceAvailabilityError('The shared voice search could not be completed.');
  }
}
