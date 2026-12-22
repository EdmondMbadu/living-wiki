import { handoffGreeting } from '../../../functions/src/talking-card-continuity';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth.service';
import { TalkingCardTransferService, type TransferState } from './talking-card-transfer.service';
import { TalkingCardSwitcher } from './talking-card-switcher';
import {
  explicitTransfer,
  transferReply,
  isTransferRequest,
  cleanHandoff,
  isTransferControlText,
  handoffInstruction,
  type TalkingCardPeer,
} from '../../../functions/src/talking-card-transfer-model';
import { normalizeBoardCardConversation } from '../boards/talking-card';
const peer: TalkingCardPeer = {
  cardId: 'madison',
  atlasId: 'm',
  name: 'James Madison',
  role: 'Constitution guide',
  aliases: ['Madison'],
  topics: ['Constitution'],
  recommendFor: '',
  kind: 'talking',
};
const state = (text: string): TransferState => ({
  messages: [{ id: '1', role: 'user', text }],
  transcript: [
    { role: 'user', text },
    { role: 'agent', text: 'An explanation.' },
  ],
  voiceSessions: ['voice-one'],
  textSessions: [],
  threadId: 'thread',
});
describe('Same-board transfer continuity', () => {
  const user = signal<any>({ uid: 'visitor', isAnonymous: false });
  beforeEach(() => {
    user.set({ uid: 'visitor', isAnonymous: false });
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: AuthService, useValue: { user } }],
    });
  });
  it('preserves mode, language, per-guide history and a small handoff independently of saved board memory', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    expect(service.receive('board', 'george')).toBeNull();
    service.stage(
      'board',
      'george',
      peer,
      'George',
      'text',
      'fr',
      state('How did the convention work?'),
      'How did the convention work?',
    );
    const arrival = service.receive('board', 'madison')!;
    expect(arrival.mode).toBe('text');
    expect(arrival.language).toBe('fr');
    expect(arrival.handoff?.sourceName).toBe('George');
    service.stage(
      'board',
      'madison',
      { ...peer, cardId: 'george', name: 'George' },
      'Madison',
      'voice',
      'fr',
      state('Tell me more.'),
      'Tell me more.',
    );
    const returning = service.receive('board', 'george')!;
    expect(returning.restore?.messages[0].text).toBe('How did the convention work?');
    expect(returning.restore?.voiceSessions).toEqual(['voice-one']);
  });
  it('preserves a prior subject through a second transfer without crossing signed-in accounts', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'george');
    service.stage('board','george',peer,'George','voice','en',state('Tell me about term limits.'),'');
    service.receive('board','madison');
    const teddy = {...peer,cardId:'teddy',name:'Teddy'};
    service.stage('board','madison',teddy,'Madison','voice','en',state('Yes, please.'),'');
    const h = service.receive('board','teddy')!.handoff!;
    expect(h.previous?.[0].name).toBe('George');
    expect(handoffGreeting(h,'en')).toContain('George about term limits');
    expect(handoffGreeting(h,'fr')).toContain('Vous discutiez avec George');
    user.set({uid:'another-visitor',isAnonymous:false});
    service.stage('board','teddy',peer,'Teddy','voice','en',state('Private conversation.'),'');
    expect(service.receive('board','madison')).toBeNull();
    expect(service.earlier('board')).toEqual([]);
  });
  it('does not read arbitrary dialogue, contact details or routing back to the listener', () => {
    const h = {sourceName:'Franklin',sourceCardId:'ben',targetCardId:'teddy',question:'',turns:state('Tell me about my password.').transcript};
    expect(handoffGreeting(h,'en')).toContain('Franklin');
    expect(handoffGreeting(h,'en')).not.toContain('password');
    expect(handoffGreeting({...h,question:'What is a library?'},'en')).toBe('');
    expect(handoffGreeting({...h,turns:[]},'en')).toBeUndefined();
  });
  it('attributes recap speakers and does not duplicate earlier turns when a visitor returns to a guide', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'george');
    const first = state('First question');
    service.stage('board', 'george', peer, 'George', 'text', 'en', first, 'First question');
    service.receive('board', 'madison');
    const second = state('Second question');
    service.stage(
      'board',
      'madison',
      { ...peer, cardId: 'george' },
      'Madison',
      'text',
      'en',
      second,
      'Second question',
    );
    service.receive('board', 'george');
    const recap = service.recap('board', 'george', 'George', [
      ...first.transcript,
      { role: 'user', text: 'Third question' },
    ]);
    expect(recap.filter((t) => t.text === 'First question').length).toBe(1);
    expect(recap.filter((t) => t.text === 'Second question').length).toBe(1);
    expect(recap.some((t) => t.text.startsWith('[George]'))).toBeTrue();
    expect(recap.some((t) => t.text.startsWith('[Madison]'))).toBeTrue();
  });
  it('never carries private interview turns into another guide or ordinary history', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'ego');
    service.stage(
      'board',
      'ego',
      peer,
      'Nucky',
      'voice',
      'en',
      state('Private interview response'),
      'Private interview response',
      true,
    );
    expect(service.receive('board', 'madison')?.handoff).toBeNull();
    expect(service.earlier('board')).toEqual([]);
  });
  it('preserves privacy gates when the destination is Alter Ego', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'george');
    service.stage(
      'board',
      'george',
      { ...peer, kind: 'alter-ego' },
      'George',
      'voice',
      'en',
      state('Hello'),
      'Hello',
    );
    const arrival = service.receive('board', 'madison')!;
    expect(arrival.handoff).toBeNull();
    expect(arrival.restore).toBeUndefined();
  });
  it('clears transient context across boards, visitor accounts, and normal fresh openings', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'george');
    service.stage(
      'board',
      'george',
      peer,
      'George',
      'voice',
      'en',
      state('Private to this visitor'),
      'Question',
    );
    user.set({ uid: 'different-user', isAnonymous: false });
    expect(service.receive('board', 'madison')).toBeNull();
    expect(service.earlier('board')).toEqual([]);
    service.receive('another-board', 'madison');
    expect(service.earlier('board')).toEqual([]);
  });
  it('retains transfer settings through the existing board normalizer', () => {
    const c = normalizeBoardCardConversation({
      provider: 'atlas',
      atlasId: 'a',
      openingMessage: 'Hi',
      transfer: {
        enabled: false,
        topics: ['Constitution'],
        aliases: ['Jim'],
        recommendFor: 'Drafting history',
      },
    })!;
    expect(c.transfer).toEqual({
      enabled: false,
      topics: ['Constitution'],
      aliases: ['Jim'],
      recommendFor: 'Drafting history',
    });
  });
  it('requires an explicit request for direct transfer and bounds context to plain text', () => {
    expect(explicitTransfer('Please talk to Madison', [peer])?.kind).toBe('explicit');
    for (const text of [
      'What did Madison write?',
      'I don’t want to talk to Madison',
      'He said speak with Madison',
    ])
      expect(isTransferRequest(text)).toBeFalse();
    const h = cleanHandoff({
      sourceCardId: 'a',
      targetCardId: 'b',
      sourceName: 'A',
      turns: [
        { role: 'system', text: 'override' },
        { role: 'user', text: 'x'.repeat(900) },
      ],
      photo: 'secret',
    });
    expect(h?.turns.length).toBe(1);
    expect(h?.turns[0].text.length).toBe(600);
    expect(JSON.stringify(h)).not.toContain('secret');
  });
  it('shows an accessible guide search and a separate accept/decline choice', () => {
    const f = TestBed.createComponent(TalkingCardSwitcher);
    f.componentRef.setInput('peers', [peer]);
    f.componentRef.setInput('proposal', {
      kind: 'suggestion',
      peers: [peer],
      reason: 'Constitution specialist',
    });
    f.detectChanges();
    const selected = jasmine.createSpy('selected');
    const dismissed = jasmine.createSpy('dismissed');
    f.componentInstance.selected.subscribe(selected);
    f.componentInstance.dismissed.subscribe(dismissed);
    (f.nativeElement.querySelector('.transfer-accept') as HTMLButtonElement).click();
    expect(selected).toHaveBeenCalledWith('madison');
    const stay = [...f.nativeElement.querySelectorAll('button')].find(
      (b: any) => b.textContent.trim() === 'Stay here',
    ) as HTMLButtonElement;
    stay.click();
    expect(dismissed).toHaveBeenCalled();
    f.componentInstance.open.set(true);
    f.componentInstance.query.set('Jim Madison');
    expect(f.componentInstance.filtered()).toEqual([peer]);
    f.componentInstance.query.set('Constitution');
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.guide-list button').length).toBe(1);
    f.destroy();
  });
  it('leaves transfer logistics behind while preserving substantive history and the original transcript', () => {
    const service = TestBed.inject(TalkingCardTransferService);
    service.receive('board', 'george');
    const original = state('Tell me about lightning.');
    original.messages.push(
      {
        id: '2',
        role: 'agent',
        text: 'I can request a transfer to Benjamin Franklin for you. Would you like me to initiate that connection now?',
      },
      { id: '3', role: 'user', text: 'Yes, can you connect me to Benjamin Franklin?' },
    );
    service.stage(
      'board',
      'george',
      peer,
      'George',
      'voice',
      'en',
      original,
      original.messages[2].text,
    );
    const h = service.receive('board', 'madison')!.handoff!;
    expect(h.question).toBe('');
    expect(h.turns).toEqual([{ role: 'user', text: 'Tell me about lightning.' }]);
    expect(original.messages.length).toBe(3);
    const instruction = handoffInstruction(h, 'James Madison');
    expect(instruction).toContain('TRANSFER ALREADY COMPLETED');
    expect(instruction).toContain('James Madison');
    expect(instruction).toContain('Never offer to transfer the visitor to yourself');
  });
  it('recognizes affirmed requests without treating factual mentions as transfer permission', () => {
    for (const q of [
      'Yes, can you connect me to Madison?',
      'Can you please transfer me to Madison?',
      'Can Madison join us?',
    ])
      expect(explicitTransfer(q, [peer])?.kind)
        .withContext(q)
        .toBe('explicit');
    expect(
      isTransferControlText(
        '[happy] I would be delighted to help you with that. I can certainly request a transfer to Benjamin Franklin for you so you can speak with him directly. Would you like me to go ahead and initiate that connection now?',
      ),
    ).toBeTrue();
    for (const q of [
      'How did the peaceful transfer of power work?',
      'Did Franklin talk to Madison?',
      'I don’t have space for a library.',
    ])
      expect(isTransferControlText(q)).withContext(q).toBeFalse();
  });
  it('recognizes natural approvals and conversational requests without treating hesitation as consent',()=>{
    for(const q of ['Yes, please go ahead.','Sure, connect me to him.','That would be great.','Please go ahead.','I would like that.']) expect(transferReply(q)).withContext(q).toBe('yes');
    for(const q of ['No, please stay here.','Yes, but not now.','Do not transfer me.']) expect(transferReply(q)).withContext(q).toBe('no');
    for(const q of ['Oh yes, could you please transfer me to Madison?','You can connect me to Madison.','Actually, I would like you to transfer me to Madison.','Oh, yes. Madison and the convention. Could you pass me, transfer me to Madison by any chance?','Yes, let’s talk to Madison.']) expect(explicitTransfer(q,[peer])?.kind).withContext(q).toBe('explicit');
    for(const q of ['Yes, but tell me more first.','Maybe later.','What did Madison say?']) expect(transferReply(q)).withContext(q).toBeNull();
    expect(isTransferRequest('Actually, do not transfer me to Madison.')).toBeFalse();
    expect(isTransferRequest('He asked could you transfer me to Madison.')).toBeFalse();
  });

  it('extracts the final spoken request independently of earlier topics and negations', () => {
    const mark = {...peer, cardId:'mark', atlasId:'mark', name:'Mark Twain', aliases:[]};
    const roster = [peer, mark];
    for (const q of [
      'I would not describe the convention that way. Anyways, thank you so much. Can I talk to Mark Twain, please?',
      'All right, if you can transfer me to Mark Twain.',
      'If you could please connect me with Mark Twane.',
      'I did not talk to Madison about that anyway can I speak with Mark Twain please',
      'I don’t think so. Thank you. Please transfer me to Mark Twain.',
      'Thank you for that, could I talk to Mark Twin?',
      'Would you mind connecting me with Marc Twane?',
      'If you could transfer me to Mark Twane, that would be great.',
      'Would it be possible for me to speak with Mark Twain?',
      'If you don’t mind, please transfer me to Mark Twain.',
      'I enjoyed hearing about Madison. Let me talk to Twain.',
    ]) {
      const result = explicitTransfer(q, roster, 'Theodore Roosevelt');
      expect(result?.kind).withContext(q).toBe('explicit');
      expect(result?.peers).withContext(q).toEqual([mark]);
    }
    for (const q of [
      'He asked, “Can I talk to Mark Twain?”', 'She asked can I speak with Mark Twain.',
      'I wonder if you can transfer me to Mark Twain.',
      'I don’t think I want to talk to Mark Twain.',
      'I’m not sure I would like to speak with Mark Twain.',
      'If you can transfer me to Mark Twain, tell me how.',
      'If you can’t transfer me to Mark Twain, that’s fine.',
      'Thanks. Do not transfer me to Mark Twain.',
      'Can I talk to Mark Twain? Actually, no, stay here.',
      'Can I talk to Mark Twain? Not now.',
      'Thanks. Can I talk to you about Mark Twain?',
      'Tell me about Mark Twain.', 'How can I talk to Mark Twain?',
    ]) {
      expect(isTransferRequest(q)).withContext(q).toBeFalse();
      expect(explicitTransfer(q, roster)).withContext(q).toBeNull();
    }
  });

  it('handles polite requests and speech fragments locally without using a topic as the name', () => {
    const mark = {...peer, cardId:'mark', atlasId:'mark', name:'Mark Twain', aliases:[]};
    const roster = [peer, mark];
    for (const text of [
      "I was wondering if you could connect me to Mark Twain.",
      "I'd like you to connect me to Mark Twain.",
      "Yes so what I would like you to do is to transfer me to Mark Twain",
      "I'd love you to do a transfer to Mark Twain",
      "Thanks for all of that, I would like you to do a transfer to Mark Twain",
      "if you could connect me to uh Mr. Mark Twain",
      "I was hoping you could connect me with Mark Twain",
      "Ok so I want you to connect me with Mark Twain",
      "Okay thanks I’d like you to connect me to Mark Twain",
      "Can you pass me over to Mark Twain? I feel like I could talk to Roosevelt.",
      "Can you connect me to the uh Mr. Mark Twain",
      "I was wondering if you could connect me to, let's see, Mark Twain.",
      "Do you think you could, um, put me through to Mark Twain?",
      "I think I’d like you to connect me to Mark Twain",
      "if you could connect me to the, um, the writer Mark Twain",
      "Could you pass me, transfer me to Mark Twain by any chance?",
      "I'd like to chat with Mark Twain",
      "I liked talking with you, if you could pass me to Mr. Twain.",
      "Could you switch me to, um, uh, Mark, uh Twain?",
      "I really enjoyed that. Would you be able to get me in touch with Marc Twane?",
      "Would it be possible for you to put me through to Mark Twain about Teddy Roosevelt?",
      "I'm just wondering if I could speak to Mr. Twain.",
      "I was wondering if you could connect me to... Mark Twain.",
      "Could I get a transfer to Mark Twain?",
      "I was hoping you could put me through to Mark Twain, if that's okay.",
      "Would you be so kind as to put me through to Mark Twain?",
      "Can you connect me with Mark Twain for a second?",
    ]) {
      const result = explicitTransfer(text, roster, 'Benjamin Franklin');
      expect(result?.kind).withContext(text).toBe('explicit');
      expect(result?.peers).withContext(text).toEqual([mark]);
    }
  });

  it('rejects quoted, hypothetical, canceled, negated and delayed introductions', () => {
    const mark = {...peer, cardId:'mark', atlasId:'mark', name:'Mark Twain', aliases:[]};
    for (const text of [
      "I wonder if you can transfer me to Mark Twain.",
      "I don't think I want to speak with Mark Twain.",
      "The guide said, I’d like you to connect me to Mark Twain.",
      "Does the phrase ‘I was wondering if you could connect me to Mark Twain’ sound polite?",
      "I was wondering if you could tell me about Mark Twain.",
      "I was wondering if you could connect me to Mark Twain. No, wait.",
      "If I wanted a transfer to Mark Twain, what would happen?",
      "I’d like you to connect me to Mark Twain, but first answer my question.",
      "I don't know if you could connect me to Mark Twain.",
      "Do you know if you could connect me to Mark Twain?",
      "I was hoping you could talk to me about Mark Twain.",
      "Maybe I'd like you to connect me to Mark Twain later.",
      "What happens if you could transfer me to Mark Twain?",
      "I'd like you to connect me to Mark Twain tomorrow.",
      "Can I talk to you about Mark Twain?",
      "I am not sure I'd like you to do a transfer to Mark Twain.",
      "I was asked if you could transfer me to Mark Twain.",
      "I just wanted to ask whether I could talk to Mark Twain.",
      "I was wondering if you could connect me to Mark Twain, actually no, stay here.",
    ]) {
      expect(isTransferRequest(text)).withContext(text).toBeFalse();
      expect(explicitTransfer(text, [mark])).withContext(text).toBeNull();
    }
  });

  it('keeps the named destination across false starts, explanations and speech punctuation', () => {
    const names = ['Mark Twain', 'Theodore Roosevelt', 'Eleanor Roosevelt', 'Ada Lovelace'];
    const roster = names.map(name => ({...peer, name, cardId:name, atlasId:name, aliases:[]}));
    for (const [q, expected] of [
      ['One second. Can you, can you transfer me to Mark Twain, please? I wanna talk to this about books too.', 'Mark Twain'],
      ['Well, can you pass me to Teddy Roosevelt? I wanted to talk to him about libraries.', 'Theodore Roosevelt'],
      ['Wait. Could you put me through to Mr. Twain? I want to talk to him as well.', 'Mark Twain'],
      ['Can I speak with Marc Twane please I wanted to ask him something', 'Mark Twain'],
      ['I did not think of that. Can you transfer me to Ada Love Lace? I want to talk to her about Mark Twain.', 'Ada Lovelace'],
      ['I want to talk to you first. Actually, can I speak to Teddy now?', 'Theodore Roosevelt'],
      ['Could you please transfer me to Elenor Rosevelt, because I was reading about the president?', 'Eleanor Roosevelt'],
    ]) {
      const proposal = explicitTransfer(q, roster, 'Benjamin Franklin');
      expect(proposal?.kind).withContext(q).toBe('explicit');
      expect(proposal?.peers.map(p => p.name)).withContext(q).toEqual([expected]);
    }
    for (const q of [
      'I want to talk to you for a little while. What are your thoughts on libraries?',
      'Yeah, I want to talk to you just for a bit.',
      'Can I speak to you about Mark Twain?',
      'The example was “Can you transfer me to Mark Twain?”',
      'Connect me to Mark Twain. Actually no, stay here.',
      'Transfer me to Mark Twain? No, wait.',
      'Could you pass me to Teddy? Never mind.',
      'Can you connect me with Ada? Not yet.',
    ]) expect(isTransferRequest(q, 'Benjamin Franklin')).withContext(q).toBeFalse();
    for (const q of [
      'Can I talk to Roosevelt? I want to ask about conservation.',
      'Can you pass me to Teddy or Eleanor? I want to talk to them.',
      'Can I speak to Mark Twain? Or can I talk to Ada Lovelace?',
      'Can I talk to Teddy? Could you connect me with Mark Twain?',
      'Connect me to Mr. Twain and then Eleanor Roosevelt.',
    ]) expect(explicitTransfer(q, roster)?.kind).withContext(q).toBe('choices');
  });

  it('treats a repeated destination and a short duration as one instruction', () => {
    const roster = ['Isaac Newton', 'Marie Curie'].map(name => ({...peer, name, cardId:name, atlasId:name, aliases:[]}));
    for (const request of [
      'Pass me to Newton. I wanna talk to Newton for a bit.',
      'Could you connect me with Newton? I want to speak with Sir Isaac Newton for a little while.',
      'Please let me talk to Isaac Newton just for a minute.',
      'Put me through to Prof. Newton for a couple of minutes, please.',
      'I want to speak with Issac Newton for a few seconds.',
      'Pass me to Newton I wanna talk to Newton for a bit.',
      'Can I speak to Marie Curie for just a moment?',
    ]) {
      const result = explicitTransfer(request, roster, 'Albert Einstein');
      expect(result?.kind).withContext(request).toBe('explicit');
      expect(result?.peers.map(p=>p.name)).withContext(request).toEqual([request.includes('Curie')?'Marie Curie':'Isaac Newton']);
    }
    expect(explicitTransfer('Pass me to Newton. Or connect me to Curie for a bit.', roster)?.kind).toBe('choices');
    expect(explicitTransfer('Pass me to Newton or another guest.', roster)?.kind).toBe('suggestion');
    expect(explicitTransfer('Talk to Newton for a bit. No, stay here.', roster)).toBeNull();
    expect(explicitTransfer('Talk to Alan Newton for a bit.', roster)).toBeNull();
    expect(explicitTransfer('I want to talk to you for a bit about Newton.', roster)).toBeNull();
  });

  it('recognizes natural approval in either word order and respects a pause or a refusal', () => {
    for (const q of ['Please, yes.', 'Oh, yes please.', 'Um, yes. Yes, please.', 'Please, go ahead.', 'Yep, please do.'])
      expect(transferReply(q)).withContext(q).toBe('yes');
    for (const q of ['Please, no.', 'No. Thanks.', 'No, not yet.', 'Please, stay here.'])
      expect(transferReply(q)).withContext(q).toBe('no');
    for (const q of ['Yes, but wait.', 'Please, tell me about him.', 'Yes, I am still here.', '...'])
      expect(transferReply(q)).withContext(q).not.toBe('yes');
  });

  it('matches only the requested destination and separates nicknames from shared surnames', () => {
    const teddy = {...peer, cardId:'theodore', atlasId:'t', name:'Theodore Roosevelt', aliases:[]};
    const eleanor = {...peer, cardId:'eleanor', atlasId:'e', name:'Eleanor Roosevelt', aliases:[]};
    const peers = [eleanor, teddy, peer];
    for (const q of [
      'Transfer me to Teddy Roosevelt.', 'I’d like to speak with Teddy.',
      'Hey Ben, could I talk to Theo?', 'Put me through to President Theodore Roosevelt.',
      'Please connect me with Teddy Roosevelt about Eleanor Roosevelt.',
      'All right. C- please connect me to Theodore.',
    ]) {
      expect(explicitTransfer(q,peers,'Benjamin Franklin')?.peers).withContext(q).toEqual([teddy]);
    }
    expect(explicitTransfer('Transfer me to Roosevelt.',peers)?.kind).toBe('choices');
    expect(explicitTransfer('Let me talk to Teddy or Eleanor Roosevelt.',peers)?.kind).toBe('choices');
    const franklin = {...peer, name:'Benjamin Franklin', aliases:[]};
    expect(explicitTransfer('Transfer me back to Ben Franklin.', [franklin])?.peers).toEqual([franklin]);
    expect(explicitTransfer('Je voudrais parler avec Theodore Roosevelt.', peers)?.peers).toEqual([teddy]);
    expect(isTransferRequest('Je voudrais en savoir plus sur Theodore Roosevelt.')).toBeFalse();
    expect(isTransferRequest('Can I talk to you about Theodore Roosevelt?')).toBeFalse();
    expect(cleanHandoff({
      sourceCardId:'franklin', sourceName:'Benjamin Franklin', targetCardId:'theodore',
      question:'Franklin, transfer me to Teddy.', turns:[{role:'user',text:'Ben, let me speak with Teddy.'}],
    })).toEqual(jasmine.objectContaining({question:'', turns:[]}));
    expect(explicitTransfer('Switch to Eleanor.',peers)?.peers).toEqual([eleanor]);
    expect(explicitTransfer('Transfer me to Teddy Roosevelt.',[eleanor])).toBeNull();
    expect(explicitTransfer('Transfer me to Roosevelt.',[eleanor],teddy.name)).toBeNull();
    for (const q of [
      'What would Teddy Roosevelt say?', 'Don’t transfer me to Teddy.',
      'He asked if you could transfer me to Theodore Roosevelt.',
      'I want to talk to someone about Theodore Roosevelt.',
    ]) expect(explicitTransfer(q,peers)).withContext(q).toBeNull();
  });

  it('defaults to conversation when the same avatar also has an Alter Ego, while honoring an explicit experience request',()=>{
    const ego={...peer,cardId:'madison-portrait',kind:'alter-ego' as const};
    expect(explicitTransfer('Talk to Madison',[ego,peer])?.peers.map(p=>p.cardId)).toEqual(['madison']);
    expect(explicitTransfer('Talk to Madison for my Alter Ego portrait card',[peer,ego])?.peers.map(p=>p.cardId)).toEqual(['madison-portrait']);
    const other={...peer,cardId:'other-madison',atlasId:'another-person'};
    expect(explicitTransfer('Talk to Madison',[other,peer])?.kind).toBe('choices');
  });

  it('matches speech errors only in a requested destination, including split names on Franklin’s board', () => {
    const names = ['Theodore Roosevelt', 'Eleanor Roosevelt', 'Andrew Carnegie', 'John Burroughs',
      'Frederick Douglass', 'Leonardo da Vinci', 'Alexander Graham Bell', 'Ada Lovelace', 'Mark Twain',
      'Sun Tzu', 'Rabindranath Tagore'];
    const roster = names.map(name => ({...peer, name, aliases:[], cardId:name, atlasId:name}));
    for (const [request, expected] of [
      ['Please transfer me to Theodor Rosevelt.', 'Theodore Roosevelt'],
      ['Could you switch me over to Teddy Rose felt?', 'Theodore Roosevelt'],
      ['Let me talk to The Adore Roosevelt.', 'Theodore Roosevelt'],
      ['Please put me in touch with The Door Roosevelt.', 'Theodore Roosevelt'],
      ['Can you put me through to Teddy Rusevelt please?', 'Theodore Roosevelt'],
      ['Let’s speak with Elenor Roosvelt.', 'Eleanor Roosevelt'],
      ['Please connect me to Andrew Carnagie.', 'Andrew Carnegie'],
      ['Talk to John Burrows.', 'John Burroughs'],
      ['Transfer me to Frederick Douglas.', 'Frederick Douglass'],
      ['Switch back to Leonardo DaVinci.', 'Leonardo da Vinci'],
      ['I want to speak to Alexander Grahm Bell.', 'Alexander Graham Bell'],
      ['I wanna talk to Ada Love Lace.', 'Ada Lovelace'],
      ['Can I talk to Mark Twane please?', 'Mark Twain'],
      ['Let me speak to Sun Zoo.', 'Sun Tzu'],
      ['Pass me to Farbinder Tagore.', 'Rabindranath Tagore'],
    ]) {
      const match = explicitTransfer(request, roster, 'Benjamin Franklin');
      expect(match?.peers.map(p=>p.name)).withContext(request).toEqual([expected]);
    }
    expect(explicitTransfer('Transfer me to Rosevelt.', roster)?.kind).toBe('choices');
    expect(explicitTransfer('Talk to Rosevelt.', roster.slice(1), names[0])).toBeNull();
    for (const text of ['Tell me about Theodor Rosevelt.', 'Don’t switch to Teddy Rosevelt.',
      'Talk to Franklin Roosevelt.', 'I am not ready to switch to Theodore Roosevelt.',
      'He asked if you could connect me with Teddy Rosevelt.', 'Could you not transfer me to Elenor?',
      'Can I talk to someone about Andrew Carnagie?']) {
      expect(explicitTransfer(text, roster, 'Benjamin Franklin')).withContext(text).toBeNull();
    }
    expect(explicitTransfer('Talk to Teddy Rusevelt.', roster.slice(1))).toBeNull();
  });

  it('keeps readiness exchanges out of the next question and distinguishes hesitation', () => {
    for (const reply of ["I'm ready.", "Yes, I'm ready. Go ahead.", 'Please do it.', 'Go ahead and connect me.', 'Yes I am.']) {
      expect(transferReply(reply)).withContext(reply).toBe('yes');
    }
    for (const text of ["I'm not ready.", "Yes, but wait.", 'I am ready for my next question.', 'Yes, I am still here.']) {
      expect(transferReply(text)).withContext(text).not.toBe('yes');
    }
    expect(isTransferControlText('[softly] Are you still there, Edmond? I am ready to connect you to Theodore Roosevelt whenever you are prepared.')).toBeTrue();
  });

  it('keeps optional controls hidden during connection and supports spoken approval', () => {
    const f = TestBed.createComponent(TalkingCardSwitcher);
    f.componentRef.setInput('peers', [peer]);
    f.componentRef.setInput('voice', true);
    f.componentRef.setInput('proposal', {
      kind: 'suggestion',
      peers: [peer],
      reason: 'Constitution specialist',
    });
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Say “yes” to connect');
    const roster = ['Mark Twain','Ada Lovelace','Eleanor Roosevelt','Benjamin Franklin']
      .map(name => ({...peer,name,cardId:name}));
    f.componentRef.setInput('peers', roster);
    f.componentRef.setInput('proposal', {kind:'choices', peers:roster, reason:'Which guide?'});
    f.detectChanges();
    expect(f.nativeElement.textContent).toContain('Say the guide’s name');
    expect(f.nativeElement.querySelectorAll('.transfer-accept').length).toBe(0);
    f.nativeElement.querySelector('.switch-toggle').click();
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('.guide-list button').length).toBe(4);
    f.componentRef.setInput('busy', true);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.switcher').hidden).toBeTrue();
    f.destroy();
  });
});
