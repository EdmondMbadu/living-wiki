export class VoiceAvailabilityError extends Error {}

/** Only a confirmed missing voice is unavailable; outages must remain retryable. */
export class VoiceAvailability {
  private readonly cache = new Map<string, { available: boolean; checkedAt: number }>();

  constructor(
    private readonly request: (url: string) => Promise<Response>,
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

  async availableIds(voiceIds: string[]): Promise<Set<string>> {
    const available = new Set<string>();
    for (let offset = 0; offset < voiceIds.length; offset += 100) {
      const ids = voiceIds.slice(offset, offset + 100);
      let token = '';
      const seen = new Set<string>();
      do {
        const url = new URL('https://api.elevenlabs.io/v2/voices');
        url.searchParams.set('page_size', '100');
        url.searchParams.set('include_total_count', 'false');
        for (const id of ids) url.searchParams.append('voice_ids', id);
        if (token) url.searchParams.set('next_page_token', token);
        const response = await this.request(url.toString());
        if (!response.ok) throw new VoiceAvailabilityError('Available voices could not be loaded. Please try again.');
        const body = await response.json() as { voices?: Array<{ voice_id?: string }>; has_more?: boolean; next_page_token?: string };
        if (!Array.isArray(body.voices)) throw new VoiceAvailabilityError('Available voices could not be loaded. Please try again.');
        for (const voice of body.voices) if (voice.voice_id && ids.includes(voice.voice_id)) available.add(voice.voice_id);
        token = body.has_more ? body.next_page_token || '' : '';
        if (body.has_more && (!token || seen.has(token))) throw new VoiceAvailabilityError('Available voices could not be loaded. Please try again.');
        seen.add(token);
      } while (token);
    }
    return available;
  }
}
