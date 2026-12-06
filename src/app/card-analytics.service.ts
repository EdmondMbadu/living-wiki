import type { ChannelFilter, ChannelRow, RecordedChannel, ChannelAttribution } from '../../functions/src/sharing-channel-model';
import { BoardAnalyticsService } from './board-analytics.service';
import type { AnalyticsAudience, AnalyticsActivity } from './analytics-activity';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { httpsCallable } from 'firebase/functions';
import { getFirebaseFunctions } from './firebase.client';

export type AnalyticsConversation = {
  sharingChannel?:RecordedChannel; channelAttribution?:ChannelAttribution;
  internal?: boolean;
  canReadTranscript?: boolean;
  id: string; mode: 'text' | 'voice'; startedAt: string; visitor: string;
  participant?: { name?: string; email?: string; recapEmail?: string };
  durationSeconds: number | null; durationKind: 'estimated' | 'recorded';
  status: string; questions: number; knowledgeGaps: number; failedAnswers: number; firstQuestion: string;
};
export type CardAnalyticsReport = {
  sponsorEmail?: { sent: number; clicks: number; clickedEmails: number };
  channel?:ChannelFilter; channels?:ChannelRow[]; channelTotalVisitors?:number;channelTrackingStartedAt?:string|null;
  audience?: AnalyticsAudience; activity?: AnalyticsActivity;
  board: { id: string; title: string; customSlug?: string }; card: { id: string; title: string; talking: boolean };
  range: { days: number; from: string; to: string }; trackingStartedAt: string | null; internalTrackingStartedAt?: string | null;
  canViewBoardAnalytics: boolean; canReadTranscripts: boolean; visitors: number; visitorsWhoChatted: number;
  popularQuestions?: Array<{question:string;count:number}>;
  opens: number; outboundClicks: number; pendingVoice: number; conversations: AnalyticsConversation[];
};
export type AnalyticsTurn = { id: string; role: 'user' | 'assistant'; text: string; at: string; status: string };
export type ConversationPage = { conversation: AnalyticsConversation; turns: AnalyticsTurn[]; nextCursor: string | null; hasAudio?: boolean };

@Injectable({ providedIn: 'root' })
export class CardAnalyticsService {
  private readonly traffic=inject(BoardAnalyticsService);
  private readonly functions = isPlatformBrowser(inject(PLATFORM_ID)) ? getFirebaseFunctions() : null;
  private async call<T>(name: string, data: object): Promise<T> {
    if (!this.functions) throw new Error('Analytics are available in your browser.');
    return (await httpsCallable<object, T>(this.functions, name)(data)).data;
  }
  async report(boardId: string, cardId: string, days: number, audience:AnalyticsAudience='all',channel:ChannelFilter='all'): Promise<CardAnalyticsReport> {
    await this.traffic.flush();
    return this.call('getCardAnalytics', { boardId, cardId, days, audience, channel });
  }
  conversation(boardId: string, cardId: string, conversationId: string, cursor?: string | null): Promise<ConversationPage> {
    return this.call('getCardConversation', { boardId, cardId, conversationId, cursor });
  }
  eventConversationAudio(boardId: string, cardId: string, conversationId: string): Promise<{ audio: string; contentType: string }> {
    return this.call('getEventConversationAudio', { boardId, cardId, conversationId });
  }
  endText(boardId:string,cardId:string,sessionId:string,anonymousVisitorId:string):Promise<{accepted:boolean}>{
    return this.call('endCardTextAnalytics',{boardId,cardId,sessionId,anonymousVisitorId});
  }
  syncVoice(sessionId: string, conversationId: string, anonymousVisitorId: string): Promise<{ pending: boolean }> {
    return this.call('syncCardVoiceAnalytics', { sessionId, conversationId, anonymousVisitorId });
  }
}
