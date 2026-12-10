import { inject, Injectable } from '@angular/core';
import { AuthService } from '../auth.service';
import { AlterEgoService } from './alter-ego.service';
import type { AlterEgoProfile } from '../../../functions/src/alter-ego-model';
export interface AlterEgoBoardCard {
  id: string;
  sourceCardId: string;
  title: string;
  hostName: string;
  profile: AlterEgoProfile;
  createdAt: string;
}
export interface AlterEgoBoardPage {
  cards: AlterEgoBoardCard[];
  total: number;
  cursor: string | null;
}
@Injectable({ providedIn: 'root' })
export class AlterEgoBoardService {
  private api = inject(AlterEgoService);
  private auth = inject(AuthService);
  private async readOnly<T>(data: unknown): Promise<T> {
    try {
      return await this.api.call<T>('alterEgoBoardCards', data);
    } catch (error) {
      const user = this.auth.user();
      if ((error as { code?: string })?.code !== 'functions/unauthenticated' || !user) throw error;
      await user.getIdToken(true);
      return this.api.call<T>('alterEgoBoardCards', data);
    }
  }
  list(boardId: string, cursor: string | null = null) {
    return this.readOnly<AlterEgoBoardPage>({
      action: 'list',
      boardId,
      cursor,
    });
  }
  detail(boardId: string, cardId: string) {
    return this.readOnly<AlterEgoBoardCard>({
      action: 'detail',
      boardId,
      cardId,
    });
  }
  read(boardId: string, cardId: string, full = false) {
    return this.readOnly<{ front: string; back: string; shareUrl?: string }>({
      action: 'read',
      boardId,
      cardId,
      full,
    });
  }
  remove(boardId: string, cardId: string) {
    return this.api.call('alterEgoBoardCards', { action: 'remove', boardId, cardId });
  }
  withdraw(publicationId: string, key: string) {
    return this.api.call('alterEgoBoardCards', { action: 'withdraw', publicationId, key });
  }
}
