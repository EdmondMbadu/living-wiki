import type { ContentLanguage } from '../../../functions/src/content-language';

type Call = {
  setVolume(options: { volume: number }): void;
  setMicMuted(muted: boolean): void;
};

const confirmation: Record<ContentLanguage, string> = {
  en: 'Okay, I’ll transfer you to {name} now.',
  fr: 'D’accord, je vous passe {name}.',
  es: 'De acuerdo, te paso con {name}.',
  pt: 'Tudo bem, vou passar você para {name}.',
  de: 'Gut, ich verbinde Sie jetzt mit {name}.',
  it: 'Va bene, ti passo {name}.',
  ja: 'はい、{name}さんにおつなぎします。',
  ko: '네, 지금 {name}님께 연결해 드릴게요.',
  zh: '好的，现在为你转接到{name}。',
  ar: 'حسنًا، سأوصلك الآن مع {name}.',
  hi: 'ठीक है, अब आपकी बात {name} से होगी।',
  ru: 'Хорошо, передаю слово. С вами {name}.',
};

export function liveTransferReply(name: string, language: ContentLanguage): string | undefined {
  // Treat the verified board name as data. Never put an alias, prompt, or
  // the visitor's raw speech into the line.
  if (!/^\p{L}[\p{L}\p{M} ’'.-]{0,49}$/u.test(name) || name.split(' ').length > 6) return;
  return JSON.stringify({
    status: 'handoff_ready',
    line: confirmation[language].replace('{name}', () => name),
    instruction:
      'The chosen destination is verified and the visitor already agreed. Say only the line verbatim once in your current voice, then stop. No question, no extra words, no tool call. The app handles the switch.',
  });
}

/**
 * Let an approved handoff use the current ElevenLabs call's final turn.
 * The transcript and tool may arrive in either order. The tool must receive
 * its result before playback can start, while navigation waits for playback.
 */
export class LiveTransfer {
  private readonly waiting = new Set<() => void>();
  private pending?: {
    call: Call;
    result: string;
    finish: () => void;
    claimed: boolean;
    spoke: boolean;
  };
  private timeout?: ReturnType<typeof setTimeout>;
  private drain?: ReturnType<typeof setTimeout>;

  announce(call: Call, name: string, language: ContentLanguage): Promise<void> {
    const result = liveTransferReply(name, language);
    if (!result || !call.setMicMuted) return Promise.resolve();
    return new Promise<void>((finish) => {
      this.pending = { call, result, finish, claimed: false, spoke: false };
      this.limit(1200);
      for (const ready of this.waiting) ready();
    });
  }

  async toolResult(evaluation: Promise<unknown>): Promise<string | undefined> {
    if (!this.pending) {
      let ready!: () => void;
      const approved = new Promise<void>((resolve) => {
        ready = resolve;
      });
      this.waiting.add(ready);
      try {
        await Promise.race([evaluation, approved]);
      } finally {
        this.waiting.delete(ready);
      }
    }
    const turn = this.pending;
    if (!turn || turn.claimed) return;
    turn.claimed = true;
    try {
      turn.call.setMicMuted(true);
      turn.call.setVolume({ volume: 1 });
      this.limit(2000);
      return turn.result;
    } catch {
      this.stop();
      return;
    }
  }

  agentMessage(text: string): void {
    // Never let an off-script question turn an approved switch into an offer.
    if (
      this.pending?.claimed &&
      (/[?？؟]/.test(text) ||
        /\b(?:would you like|please confirm|are you ready|still there|please wait)\b/i.test(text))
    )
      this.stop();
  }

  mode(mode: 'speaking' | 'listening'): void {
    const turn = this.pending;
    if (!turn?.claimed) return;
    clearTimeout(this.drain);
    if (mode === 'speaking') {
      if (!turn.spoke) this.limit(4800);
      turn.spoke = true;
    } else if (turn.spoke) {
      // Worklet playback can briefly go quiet between packets.
      this.drain = setTimeout(() => this.stop(), 220);
    }
  }

  private limit(ms: number): void {
    clearTimeout(this.timeout);
    this.timeout = setTimeout(() => this.stop(), ms);
  }

  stop(): void {
    const turn = this.pending;
    if (!turn) return;
    this.pending = undefined;
    clearTimeout(this.timeout);
    clearTimeout(this.drain);
    if (turn.claimed) {
      try {
        turn.call.setVolume({ volume: 0 });
      } catch {
        /* already disconnected */
      }
    }
    turn.finish();
  }
}
