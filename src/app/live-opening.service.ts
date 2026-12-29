import { loadOpeningCities } from './live-opening-cities';
import { Injectable } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from './firebase.client';
import type { ContentLanguage } from '../../functions/src/content-language';
import {
  usesWeather,
  type LiveOpening,
  type OpeningCity,
  type OpeningFacts,
} from '../../functions/src/live-opening-model';

@Injectable({ providedIn: 'root' })
export class LiveOpeningService {
  private async call<T>(input: Record<string, unknown>): Promise<T> {
    return (
      await httpsCallable<Record<string, unknown>, T>(
        getFirebaseFunctions(),
        'talkingCardOpening',
        { timeout: 6500 },
      )(input)
    ).data;
  }
  private directory?: ReturnType<typeof loadOpeningCities>;

  async cities(query: string) {
    if (query.trim().length < 2) return [];
    // Coalesce keystrokes during the first download. A failed download can be
    // retried, and older site deployments still have the signed-in lookup.
    this.directory ??= loadOpeningCities().catch((error) => {
      this.directory = undefined;
      throw error;
    });
    try {
      return (await this.directory)(query);
    } catch {
      return (await this.call<{ cities: OpeningCity[] }>({ action: 'cities', query })).cities;
    }
  }
  preview(opening: LiveOpening, language: ContentLanguage) {
    return this.call<OpeningFacts>({
      action: 'preview',
      cityId: opening.city.id,
      unit: opening.unit,
      language,
      weather: usesWeather(opening.template),
    });
  }
  resolve(boardId: string, cardId: string, atlasId: string, language: ContentLanguage) {
    return this.call<OpeningFacts>({ boardId, cardId, atlasId, language });
  }
}
