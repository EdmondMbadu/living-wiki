import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { assertFails, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
const require = createRequire(new URL('../../functions/package.json', import.meta.url));
process.env.GCLOUD_PROJECT = 'demo-living-wiki';
const { db } = require('./lib/firebase');
const { prepareBoardMemory, recordMemoryExchange, finishMemorySession, summarizeMemorySession,
  manageBoardConversationMemory, recordVerifiedMemoryConversation, finishStaleBoardMemorySessions } = require('./lib/board-memory');
const { Timestamp } = require('firebase-admin/firestore');
const hash = s => createHash('sha256').update(s).digest('hex');
const boardId = 'memory-board-test';
const cards = [{id:'teddy',title:'Talk to Teddy',conversation:{provider:'atlas',atlasId:'memory-teddy'}},
  {id:'clara',title:'Talk to Clara',conversation:{provider:'atlas',atlasId:'memory-clara'}}];
const request = (cardId='teddy',uid='memory-visitor',extra={}) => ({auth:uid?{uid,token:{name:'Edmond',firebase:{sign_in_provider:'password'}}}:undefined,data:{boardId,cardId,...extra}});
before(async()=>{
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST,'Use the emulator, never production');
  for(const [id,name] of [['memory-teddy','Teddy'],['memory-clara','Clara']]) await db.doc(`atlases/${id}`).set({user_id:'memory-owner',name,is_public:false,chat_guide:{name,label:'Museum guide'}});
  for(const id of [boardId,'memory-other-board']) await db.doc(`boards/${id}`).set({owner_user_id:'memory-owner',visibility:'public',cards});
});
after(async()=>{
  const all=await db.collection('board_visitor_memories').get();
  for(const d of all.docs) if([boardId,'memory-other-board'].includes(d.data().board_id)) await db.recursiveDelete(d.ref);
  for(const id of [boardId,'memory-other-board']) await db.doc(`boards/${id}`).delete();
  for(const id of ['memory-teddy','memory-clara']) await db.doc(`atlases/${id}`).delete();
});
test('one board/visitor memory follows different avatars, but never another board or visitor',async()=>{
  const teddy=await prepareBoardMemory(request());
  await recordMemoryExchange(teddy.binding,'text:teddy:session-1',[{role:'user',text:'Call me Ed.'},{role:'assistant',text:'Hello Ed.'}],false,'turn-1');
  await recordMemoryExchange(teddy.binding,'text:teddy:session-1',[{role:'user',text:'I prefer short stories.'},{role:'assistant',text:'Let’s talk about my ear.'}],false,'turn-2');
  await finishMemorySession(teddy.binding,'text:teddy:session-1');
  await summarizeMemorySession(teddy.binding.memoryId,hash('text:teddy:session-1'),async()=>({summary:'Discussed Teddy’s ear and short stories.',topic:'Teddy’s ear and short stories',facts:[{text:'Prefers short stories.',evidence:'I prefer short stories.'},{text:'Invented preference',evidence:'NEVER SAID'}]}));
  const clara=await prepareBoardMemory(request('clara'));
  assert.equal(clara.binding.memoryId,teddy.binding.memoryId);
  assert.equal(clara.view.preferredName,'Ed');
  assert.equal(clara.view.facts.length,1);
  assert.equal(clara.view.facts[0].avatarName,'Teddy');
  assert.equal(clara.view.encounters[0].avatarName,'Teddy');
  assert.equal(clara.view.encounters[0].topic,'Teddy’s ear and short stories');
  assert.match(clara.view.instruction,/Teddy/);
  const other=await prepareBoardMemory({...request('clara'),data:{...request('clara').data,boardId:'memory-other-board'}});
  assert.notEqual(other.binding.memoryId,teddy.binding.memoryId);assert.equal(other.view.facts.length,0);
  const stranger=await prepareBoardMemory(request('clara','another-visitor'));
  assert.notEqual(stranger.binding.memoryId,teddy.binding.memoryId);assert.equal(stranger.view.preferredName,'Edmond');
});
test('the server-issued guest credential is required; an analytics visitor id cannot retrieve memory',async()=>{
  const guest=await prepareBoardMemory(request('teddy',null));
  assert.match(guest.view.guestToken,/^[a-f0-9]{64}$/);
  await recordMemoryExchange(guest.binding,'guest-session',[{role:'user',text:'My name is Alice.'}],true);
  const returning=await prepareBoardMemory(request('clara',null,{memoryGuestToken:guest.view.guestToken}));
  assert.equal(returning.view.preferredName,'Alice');
  const forged=await prepareBoardMemory(request('clara',null,{anonymousVisitorId:guest.view.guestToken,analyticsVisitorId:guest.view.guestToken}));
  assert.notEqual(forged.binding.memoryId,guest.binding.memoryId);assert.equal(forged.view.preferredName,'');
});
test('forgetting revokes in-flight voice/session bindings and summaries without resurrection',async()=>{
  const req=request('teddy','forget-visitor'); const old=await prepareBoardMemory(req);
  await recordMemoryExchange(old.binding,'old-session',[{role:'user',text:'I prefer long stories.'}],true);
  let release; const paused=new Promise(resolve=>release=resolve);
  const running=summarizeMemorySession(old.binding.memoryId,hash('old-session'),async()=>{await paused;return {summary:'Long stories.',facts:[{text:'Prefers long stories.',evidence:'I prefer long stories.'}]};});
  // Wait for the extractor to acquire its lease, without relying on wall-clock sleeps.
  for(let n=0;n<100;n++){const row=(await db.doc(`board_visitor_memories/${old.binding.memoryId}/board_memory_sessions/${hash('old-session')}`).get()).data();if(row?.lease)break;}
  await manageBoardConversationMemory.run({...req,data:{...req.data,action:'forget'}});
  release();await running;
  await recordMemoryExchange(old.binding,'late-voice',[{role:'user',text:'Call me OldName.'}],true);
  const current=await prepareBoardMemory(req);
  assert.notEqual(current.binding.generation,old.binding.generation);
  assert.equal(current.view.facts.length,0);assert.equal(current.view.encounters.length,0);assert.equal(current.view.preferredName,'Edmond');
  assert.equal((await db.collection(`board_visitor_memories/${old.binding.memoryId}/board_memory_sessions`).get()).size,0);
});
test('hidden ancestors, removed sources and mismatched avatar placements cannot leak memory',async()=>{
  await assert.rejects(prepareBoardMemory(request('teddy'), 'memory-clara'),{code:'permission-denied'});
  await db.doc(`boards/${boardId}`).update({cards:[{authorOnly:true,relatedCards:[cards[0]]},cards[1]]});
  try{
    await assert.rejects(prepareBoardMemory(request('teddy')),{code:'not-found'});
    const clara=await prepareBoardMemory(request('clara'));
    assert.equal(clara.view.facts.length,0);assert.equal(clara.view.encounters.length,0);
    assert.ok(!clara.view.peers.some(p=>p.cardId==='teddy'));
  }finally{await db.doc(`boards/${boardId}`).update({cards});}
});
test('repeated turns, early closure and concurrent sessions are handled without lost updates',async()=>{
  const a=await prepareBoardMemory(request('teddy','concurrent-visitor'));const b=await prepareBoardMemory(request('clara','concurrent-visitor'));
  await finishMemorySession(a.binding,'early-close');
  const turns=[{role:'user',text:'I prefer short stories.'}];
  await recordMemoryExchange(a.binding,'early-close',turns,false,'same-turn');
  await recordMemoryExchange(a.binding,'early-close',turns,false,'same-turn');
  const row=(await db.doc(`board_visitor_memories/${a.binding.memoryId}/board_memory_sessions/${hash('early-close')}`).get()).data();
  assert.equal(row.turns.length,1);assert.equal(row.complete,true);
  await recordMemoryExchange(b.binding,'another-session',[{role:'user',text:'I am interested in restoration.'}],true);
  await Promise.all([
    summarizeMemorySession(a.binding.memoryId,hash('early-close'),async()=>({summary:'Short stories.',facts:[{text:'Likes short stories.',evidence:'I prefer short stories.'}]})),
    summarizeMemorySession(b.binding.memoryId,hash('another-session'),async()=>({summary:'Restoration.',facts:[{text:'Interested in restoration.',evidence:'I am interested in restoration.'}]})),
  ]);
  const view=(await prepareBoardMemory(request('clara','concurrent-visitor'))).view;
  assert.equal(view.facts.length,2);assert.equal(view.encounters.length,2);
});
test('disabling memory persists and prevents further capture',async()=>{
  const req=request('teddy','optout-visitor');await prepareBoardMemory(req);
  const disabled=await manageBoardConversationMemory.run({...req,data:{...req.data,action:'enabled',enabled:false}});
  assert.equal(disabled.enabled,false);
  assert.equal((await prepareBoardMemory(req)).binding,null);
});

test('long verified calls retain early introductions and are chunked without duplicate captures',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','long-call-visitor'));
  const turns=Array.from({length:110},(_,i)=>({role:i%2?'assistant':'user',text:i===0?'My name is Sam.':`Turn ${i}`,at:prepared.binding.startedAt+i*1000}));
  await recordVerifiedMemoryConversation(prepared.binding,'long-voice',turns);
  await recordVerifiedMemoryConversation(prepared.binding,'long-voice',turns);
  const view=(await prepareBoardMemory(request('clara','long-call-visitor'))).view;
  assert.equal(view.preferredName,'Sam');
  const rows=await db.collection(`board_visitor_memories/${prepared.binding.memoryId}/board_memory_sessions`).get();
  assert.equal(rows.size,3);assert.equal(rows.docs.reduce((n,row)=>n+row.data().turns.length,0),110);
});

test('an older call finishing late cannot overwrite a newer preferred name',async()=>{
  const req=request('teddy','name-order-visitor');const first=await prepareBoardMemory(req);
  await recordMemoryExchange(first.binding,'new-name',[{role:'user',text:'Call me Ed.',at:first.binding.startedAt+10000}],true);
  await recordMemoryExchange(first.binding,'old-name',[{role:'user',text:'My name is Edmond.',at:first.binding.startedAt}],true);
  assert.equal((await prepareBoardMemory(req)).view.preferredName,'Ed');
});

test('account and legacy full names become first names, while chosen names remain explicit',async()=>{
  const base=request('teddy','first-name-visitor');
  const req={...base,auth:{...base.auth,token:{...base.auth.token,name:'Edmond Mbadu'}}};
  const prepared=await prepareBoardMemory(req);
  assert.equal(prepared.view.preferredName,'Edmond');
  assert.ok(!prepared.view.instruction.includes('Mbadu'));
  const root=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
  await root.update({preferred_name:'Edmond Mbadu'});
  assert.equal((await prepareBoardMemory(req)).view.preferredName,'Edmond');
  await recordMemoryExchange(prepared.binding,'full-introduction',[{role:'user',text:'My name is Edmond Mbadu.'}],true);
  assert.equal((await prepareBoardMemory(req)).view.preferredName,'Edmond');
  await recordMemoryExchange({...prepared.binding,startedAt:prepared.binding.startedAt+1000},'chosen-name',[{role:'user',text:'Please call me Mary Jane.'}],true);
  assert.equal((await prepareBoardMemory(req)).view.preferredName,'Mary Jane');
  const saved=await manageBoardConversationMemory.run({...req,data:{...req.data,action:'name',name:'Mary Jane Watson'}});
  assert.equal(saved.preferredName,'Mary Jane Watson');
});

test('private-board owners can retain memory without making their guides public',async()=>{
  await db.doc(`boards/${boardId}`).update({visibility:'private'});
  try{
    const req=request('teddy','memory-owner');const prepared=await prepareBoardMemory(req);
    await recordMemoryExchange(prepared.binding,'private-session',[{role:'user',text:'I like local history.'}],true);
    await summarizeMemorySession(prepared.binding.memoryId,hash('private-session'),async()=>({summary:'Local history.',facts:[{text:'Likes local history.',evidence:'I like local history.'}]}));
    assert.equal((await prepareBoardMemory(req)).view.facts.length,1);
    await assert.rejects(prepareBoardMemory(request('clara','memory-visitor')),{code:'permission-denied'});
  }finally{await db.doc(`boards/${boardId}`).update({visibility:'public'});}
});

test('clients, including board owners, cannot directly read or forge memory documents',async()=>{
  const environment=await initializeTestEnvironment({projectId:'demo-living-wiki',firestore:{rules:await readFile(new URL('../../firestore.rules',import.meta.url),'utf8')}});
  try{
    for(const context of [environment.unauthenticatedContext(),environment.authenticatedContext('memory-visitor'),environment.authenticatedContext('memory-owner')]){
      for(const path of ['board_visitor_memories/forged','board_visitor_memories/forged/board_memory_sessions/fake','board_memory_guests/forged']){
        const ref=doc(context.firestore(),path);
        await assertFails(getDoc(ref));await assertFails(setDoc(ref,{preferred_name:'Forged'}));
      }
    }
  }finally{await environment.cleanup();}
});

test('older per-guide summaries can be recalled after leaving the compact working memory',async()=>{
  const req=request('teddy','archive-visitor');const prepared=await prepareBoardMemory(req);
  await recordMemoryExchange(prepared.binding,'archived-session',[{role:'user',text:'I enjoy restoration stories.'}],true);
  await summarizeMemorySession(prepared.binding.memoryId,hash('archived-session'),async()=>({summary:'Discussed restoration stories.',facts:[{text:'Enjoys restoration stories.',evidence:'I enjoy restoration stories.'}]}));
  await db.doc(`board_visitor_memories/${prepared.binding.memoryId}`).update({facts:[],encounters:[]});
  const recalled=await prepareBoardMemory(request('clara','archive-visitor',{question:'What did I talk about with Teddy?'}));
  assert.match(recalled.view.instruction,/restoration stories/);
  assert.equal(recalled.view.encounters.at(-1).avatarName,'Teddy');
});

test('a guide after the roster limit still receives its own board memory context',async()=>{
  const crowded=Array.from({length:30},(_,i)=>({id:`missing-${i}`,title:`Guide ${i}`,conversation:{provider:'atlas',atlasId:`missing-avatar-${i}`}}));
  await db.doc(`boards/${boardId}`).update({cards:[...crowded,cards[1]]});
  try{assert.ok((await prepareBoardMemory(request('clara','large-board-visitor'))).view.peers.some(p=>p.cardId==='clara'));}
  finally{await db.doc(`boards/${boardId}`).update({cards});}
});

test('ownership changes clear the previous board context and rotate its generation',async()=>{
  const req=request('teddy','ownership-visitor');const old=await prepareBoardMemory(req);
  await recordMemoryExchange(old.binding,'old-owner',[{role:'user',text:'Call me Ed.'}],true);
  await db.doc(`boards/${boardId}`).update({owner_user_id:'new-memory-owner'});
  await db.doc('atlases/memory-teddy').update({is_public:true});
  try{
    const current=await prepareBoardMemory(req);
    assert.notEqual(current.binding.generation,old.binding.generation);assert.equal(current.view.preferredName,'Edmond');
    assert.equal(current.view.facts.length,0);assert.equal(current.view.encounters.length,0);
  }finally{await db.doc(`boards/${boardId}`).update({owner_user_id:'memory-owner'});await db.doc('atlases/memory-teddy').update({is_public:false});}
});

test('abandoned short conversations are finalized and an active conversation can resume',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','stale-session-visitor'));
  await recordMemoryExchange(prepared.binding,'stale-session',[{role:'user',text:'I like architecture.'}],false,'first');
  const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}/board_memory_sessions/${hash('stale-session')}`);
  await ref.update({updated_at:Timestamp.fromMillis(Date.now()-180000)});
  await finishStaleBoardMemorySessions();
  assert.equal((await ref.get()).data().complete,true);
  await recordMemoryExchange(prepared.binding,'stale-session',[{role:'user',text:'Tell me more.'}],false,'second');
  assert.equal((await ref.get()).data().complete,false);
  await finishMemorySession(prepared.binding,'stale-session');
  await recordMemoryExchange(prepared.binding,'stale-session',[{role:'user',text:'One last thing.'}],false,'third');
  const closed=(await ref.get()).data();assert.equal(closed.complete,true);assert.equal(closed.turns.length,3);
});

test('replacing an avatar cannot attribute an old conversation to its replacement',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','replacement-summary-visitor'));
  await recordMemoryExchange(prepared.binding,'replaced-avatar',[{role:'user',text:'I like architecture.'}],true);
  await db.doc(`boards/${boardId}`).update({cards:[{...cards[0],conversation:{provider:'atlas',atlasId:'memory-clara'}},cards[1]]});
  let extracted=false;
  try{
    await assert.rejects(summarizeMemorySession(prepared.binding.memoryId,hash('replaced-avatar'),async()=>{extracted=true;return {summary:'Old guide.',facts:[]};}),/avatar has changed/);
    assert.equal(extracted,false);
    assert.equal((await db.doc(`board_visitor_memories/${prepared.binding.memoryId}`).get()).data().encounters.length,0);
  }finally{await db.doc(`boards/${boardId}`).update({cards});}
});

test('seconds-long social and recall sessions do not erase a useful topic or lose an introduction',async()=>{
  const req=request('teddy','brief-social-visitor'), prepared=await prepareBoardMemory(req);
  const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
  const encounter={cardId:'teddy',atlasId:'memory-teddy',avatarName:'Teddy',at:1,summary:'Discussed presidential terms.'};
  await ref.update({encounters:[encounter]});
  for(const [id,text] of [['social','Hello! My name is Alice. Thank you! Goodbye.'],['recall','What did we discuss last time?']]) {
    await recordMemoryExchange(prepared.binding,id,[{role:'user',text}],true);
    await summarizeMemorySession(prepared.binding.memoryId,hash(id),async()=>{throw new Error('Trivial conversation should not invoke a model');});
    const row=(await ref.collection('board_memory_sessions').doc(hash(id)).get()).data();
    assert.equal(row.processed_revision,row.revision);
    assert.deepEqual((await ref.get()).data().encounters,[encounter]);
  }
  assert.equal((await prepareBoardMemory(req)).view.preferredName,'Alice');
  assert.equal((await ref.collection('board_memory_episodes').get()).size,0);
});
test('semantic social classification preserves the old topic; a brief real question stores natural copy',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','brief-real-visitor'));
  const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
  const previous={cardId:'teddy',atlasId:'memory-teddy',avatarName:'Teddy',at:1,summary:'Discussed museum restoration.'};
  await ref.update({encounters:[previous]});
  await recordMemoryExchange(prepared.binding,'polite',[{role:'user',text:'You have been very helpful today.'}],true);
  await summarizeMemorySession(prepared.binding.memoryId,hash('polite'),async()=>({summary:'Pleasant goodbye.',substantive:false,facts:[]}));
  assert.deepEqual((await ref.get()).data().encounters,[previous]);
  await recordMemoryExchange(prepared.binding,'question',[{role:'user',text:'Term limits?'}],true);
  const opening={language:'en',self:'We were talking about presidential terms.',peer:'You were talking with Teddy about presidential terms.'};
  await summarizeMemorySession(prepared.binding.memoryId,hash('question'),async(_turns,_summary,guideName)=>{
    assert.equal(guideName,'Teddy'); return {summary:'Discussed presidential terms.',substantive:true,opening,facts:[]};
  });
  const view=(await prepareBoardMemory(request('clara','brief-real-visitor'))).view;
  assert.equal(view.encounters.length,1);
  assert.deepEqual(view.encounters[0].opening,{version:1,...opening});
});

const { refreshMemoryOpenings } = require('./lib/board-memory-openings');
test('legacy mechanical notes are repaired from compact episodes in the background, once',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','legacy-openings-visitor'));
  const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
  await ref.update({encounters:[{cardId:'teddy',atlasId:'memory-teddy',avatarName:'Teddy',at:2,summary:'The visitor asked what they discussed previously.'}]});
  await ref.collection('board_memory_episodes').doc('earlier').set({generation:prepared.binding.generation,cardId:'teddy',atlasId:'memory-teddy',at:1,summary:'Discussed presidential terms.'});
  let calls=0;
  await refreshMemoryOpenings(prepared.binding.memoryId,async rows=>{
    calls++; assert.equal(rows[0].sources[1].summary,'Discussed presidential terms.');
    return [{index:0,sourceIndex:1,substantive:true,language:'en',self:'We were talking about presidential terms.',peer:'You were talking with Teddy about presidential terms.'}];
  });
  const row=(await ref.get()).data();
  assert.equal(row.encounters[0].opening.self,'We were talking about presidential terms.');
  assert.equal(row.encounters[0].opening.sourceAt,1);
  assert.equal(row.opening_refresh,undefined);
  await refreshMemoryOpenings(prepared.binding.memoryId,async()=>{calls++;return [];});
  assert.equal(calls,1);
});
test('in-flight opening repair cannot resurrect forgotten memories or overwrite a newer discussion',async()=>{
  for(const forget of [true,false]) {
    const req=request('teddy',`repair-race-${forget}`),prepared=await prepareBoardMemory(req);
    const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
    const old={cardId:'teddy',atlasId:'memory-teddy',avatarName:'Teddy',at:1,summary:'Old subject.'};
    await ref.update({encounters:[old]});
    let entered,release;const ready=new Promise(r=>entered=r),paused=new Promise(r=>release=r);
    const running=refreshMemoryOpenings(prepared.binding.memoryId,async()=>{entered();await paused;return [{index:0,substantive:true,language:'en',self:'We were talking about old toys.',peer:'You spoke with Teddy about old toys.'}];});
    await ready;
    if(forget) await manageBoardConversationMemory.run({...req,data:{...req.data,action:'forget'}});
    else await ref.update({encounters:[{...old,at:2,summary:'A newer subject.'}]});
    release();await running;
    const row=(await ref.get()).data();
    if(forget) assert.equal(row.encounters.length,0);
    else {assert.equal(row.encounters[0].at,2);assert.equal(row.encounters[0].opening,undefined);}
  }
});
test('legacy social-only memories receive a skip marker; rejected spoken copy is never cached',async()=>{
  const prepared=await prepareBoardMemory(request('teddy','legacy-social'));
  const ref=db.doc(`board_visitor_memories/${prepared.binding.memoryId}`);
  await ref.update({encounters:[{cardId:'teddy',atlasId:'memory-teddy',avatarName:'Teddy',at:1,summary:'Exchanged greetings.'}]});
  await assert.rejects(refreshMemoryOpenings(prepared.binding.memoryId,async()=>[{index:0,substantive:true,language:'en',self:'The visitor asked what they discussed.',peer:'You spoke with Teddy.'}]),/unsuitable/);
  assert.equal((await ref.get()).data().encounters[0].opening,undefined);
  await refreshMemoryOpenings(prepared.binding.memoryId,async()=>[{index:0,substantive:false}]);
  assert.equal((await ref.get()).data().encounters[0].opening.skipped,true);
  await refreshMemoryOpenings(prepared.binding.memoryId,async()=>{throw new Error('Should not regenerate skipped entries');});
});

test('a signed-in non-owner can recover their own unfinished summary without leaking across identities, cards or boards', async () => {
  const uid = 'continuity-visitor';
  const current = request('teddy', uid);
  const next = request('clara', uid);
  const { binding } = await prepareBoardMemory(current);
  const session = 'continuity-voice';
  await recordVerifiedMemoryConversation(binding, session, [
    {role:'user', text:'Tell me about the neighborhood library.'},
    {role:'assistant', text:'We could put twelve books in a bakery.'},
    {role:'user', text:'Please transfer me to Clara.'},
    {role:'assistant', text:'Would you like me to connect you to Clara?'},
    {role:'user', text:'Yes.'},
  ]);
  const sessionId = hash(session + ':0');
  await assert.rejects(summarizeMemorySession(binding.memoryId, sessionId, async () => { throw Error('402'); }), /402/);
  const {view} = await prepareBoardMemory(next);
  assert.match(view.instruction, /twelve books in a bakery/);
  assert.doesNotMatch(view.instruction, /transfer me|connect you|Yes\./);
  assert.equal(view.recentDialogue[0].name, 'Teddy');
  assert.deepEqual(view.encounters, []);
  assert.deepEqual(view.facts, []);
  for (const req of [request('clara','memory-owner'), request('clara','different-visitor'),
      request('clara',null), request('clara',uid,{boardId:'memory-other-board'}),
      request('clara',uid,{transferContext:{sourceCardId:'teddy'}})]) {
    assert.doesNotMatch((await prepareBoardMemory(req)).view.instruction, /twelve books in a bakery/);
  }
  const board = db.doc('boards/' + boardId);
  try {
    for (const changed of [
      [{...cards[0], visibility:'author-only'}, cards[1]],
      [{...cards[0], conversation:cards[1].conversation}, cards[1]],
      [{...cards[0], conversation:{...cards[0].conversation, interview:{}}}, cards[1]],
      [cards[0], {...cards[1], conversation:{...cards[1].conversation, alterEgo:{}}}],
    ]) {
      await board.update({cards:changed});
      assert.equal((await prepareBoardMemory(next)).view.recentDialogue, undefined);
    }
  } finally { await board.update({cards}); }
  await summarizeMemorySession(binding.memoryId, sessionId, async () => ({summary:'Library plan.', facts:[]}));
  const summarized = (await prepareBoardMemory(next)).view;
  assert.match(summarized.instruction, /Library plan/);
  assert.doesNotMatch(summarized.instruction, /twelve books in a bakery/);
});

test('forgetting, disabling and expiration revoke the transcript fallback', async () => {
  for (const action of ['forget','enabled','expiry']) {
    const req = request('teddy', 'revoke-' + action);
    const {binding} = await prepareBoardMemory(req);
    await recordMemoryExchange(binding, 'dialogue', [{role:'user',text:'I collect vintage postcards.'}], true);
    assert.match((await prepareBoardMemory(req)).view.instruction,/vintage postcards/);
    if (action === 'expiry') {
      await db.doc(`board_visitor_memories/${binding.memoryId}/board_memory_sessions/${hash('dialogue')}`).update({expires_at: Timestamp.fromMillis(1)});
    } else {
      await manageBoardConversationMemory.run({...req, data:{...req.data, action, enabled:false}});
    }
    assert.doesNotMatch((await prepareBoardMemory(req)).view.instruction,/vintage postcards/);
  }
});
