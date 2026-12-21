const assert = require('node:assert/strict');
const {test} = require('node:test');
const {translationBatches, translateInBatches} = require('../lib/translation-batches');
const {translateWithCloud, withTranslationBackup} = require('../lib/cloud-translation');

test('uses the backup for depleted credits, skips repeat failures and recovers automatically', async () => {
  let now = 1, attempts = 0, backups = 0;
  const group = [{key:'board.title',text:'Hello'}];
  const translate = withTranslationBackup(async fields => {
    if (++attempts === 1) throw Object.assign(new Error(), {status:402});
    return fields;
  }, async (fields,language) => {
    backups++;
    assert.equal(language,'fr');
    return fields.map(field=>({...field,text:'Bonjour'}));
  }, () => now);
  assert.equal((await translate(group,'fr'))[0].text,'Bonjour');
  assert.equal((await translate(group,'fr'))[0].text,'Bonjour');
  assert.equal(attempts,1);
  now += 300_001;
  assert.deepEqual(await translate(group,'fr'),group);
  assert.equal(backups,2);
  assert.equal(attempts,2);
});

test('limits failover to provider availability errors and propagates a failed backup', async () => {
  let backups = 0;
  for (const status of [400, 403, 429, 503]) {
    const translate = withTranslationBackup(async () => {throw Object.assign(new Error('primary'), {status});},
      async () => { backups++; throw new Error('backup'); });
    await assert.rejects(translate([{key:'board.title',text:'Hello'}],'es'),status < 429 ? /primary/ : /backup/);
  }
  assert.equal(backups,2);
});

test('sends only text, preserves exact links and formatting, and maps translations back in order', async () => {
  const source = [
    {key:'board.title',text:'My trip'},
    {key:'board.description',text:'Hello {name}!\r\n\nVisit https://example.com/a?q=1&lang=en or user@example.com\n@friend #trip ///city.sun.light'},
    {key:'cardsById.one.title',text:'$12.50'},
  ];
  const result = await translateWithCloud(source,'fr',async (contents,language) => {
    assert.deepEqual(contents,['My trip','Hello','Visit','or']);
    assert.equal(language,'fr');
    return ['Mon voyage','Bonjour','Visitez','ou'];
  });
  assert.equal(result[1].text,'Bonjour {name}!\r\n\nVisitez https://example.com/a?q=1&lang=en ou user@example.com\n@friend #trip ///city.sun.light');
  assert.equal(result[0].text,'Mon voyage');
  assert.deepEqual(result[2],source[2]);
  assert.deepEqual(result.map(s=>s.key),source.map(s=>s.key));
  for (const incomplete of [[], ['Mon voyage','Bonjour','Visitez','']]) {
    await assert.rejects(translateWithCloud(source,'fr',async () => incomplete),/incomplete/);
  }
});

test('isolates the heading, deduplicates repeated narration and bounds request sizes', () => {
  const source = [{key:'board.title',text:'Museum'}, ...Array.from({length:30},(_,i)=>({key:`cardsById.c${i}.notes`,text:`${i}: ${'text '.repeat(200)}`})),
    {key:'cardsById.c0.stackNarration',text:`0: ${'text '.repeat(200)}`}];
  const plan = translationBatches(source);
  assert.deepEqual(plan.batches[0],[source[0]]);
  assert.equal(plan.batches.flat().length,source.length-1);
  for(const batch of plan.batches) assert.ok(batch.length<=12 && batch.reduce((n,s)=>n+s.text.length,0)<=2000);
});

test('delivers validated heading text before slow card work and preserves original ordering', async () => {
  const source = [{key:'board.title',text:'Museum'}, {key:'cardsById.one.notes',text:'Story'}, {key:'cardsById.one.stackNarration',text:'Story'}];
  let finish; const delivered=[];
  const pending = translateInBatches(source, group => group[0].key==='board.title'
    ? Promise.resolve(group.map(s=>({...s,text:`fr: ${s.text}`})))
    : new Promise(resolve=>{finish=()=>resolve(group.map(s=>({...s,text:`fr: ${s.text}`})));}), batch=>{delivered.push(...batch);});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(delivered.map(s=>s.key),['board.title']);
  finish(); const result=await pending;
  assert.deepEqual(result.map(s=>s.key),source.map(s=>s.key));
  assert.equal(result[1].text,result[2].text);
});

test('never streams a batch that omitted an expected field', async () => {
  const streamed=[];
  await assert.rejects(translateInBatches([{key:'board.description',text:'Story'}],async()=>[],batch=>{streamed.push(batch);}),/omitted/);
  assert.equal(streamed.length,0);
});

test('does not launch unbounded provider requests on a large board', async () => {
  const source=Array.from({length:20},(_,i)=>({key:`cardsById.c${i}.notes`,text:`${i}${'x'.repeat(1800)}`}));
  let active=0; let maximum=0;
  await translateInBatches(source,async group=>{maximum=Math.max(maximum,++active);await new Promise(resolve=>setImmediate(resolve));active--;return group;});
  assert.equal(maximum,3);
});
