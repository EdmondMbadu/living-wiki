const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const { buildVoiceConversationSummaryEmail } = require('../lib/voice-conversation-summary-email');
const { recapEmailTranscript, parseRecapTranscript } = require('../lib/recap-email-transcript');
const { recapTranscriptAttachments } = require('../lib/email-config');
const base = { recipientEmail:'edmond@example.test',recipientName:'Edmond',atlasName:'George Washington',cityName:null,source:'talking_card',
 summary:{title:'Character, duty, and leadership',summary:'We explored Washington’s early life.',keyQuestions:['What shaped his character?'],takeaways:['He described leadership as service.'],contextualAnswer:'A repeated summary should not fill another box.',transcriptText:''},
 answerCardUrl:'https://example.test/recap',continueChatUrl:'https://example.test/board',placeLinks:[] };
const sponsor={name:'William Penn Foundation',message:'Approved sponsor acknowledgement.',banner:{imageUrl:'https://example.test/sponsor.png',storagePath:`sponsor-banners/board/${'a'.repeat(64)}.png`,url:'https://sponsor.example',width:1000,height:1000}};

test('visual recap keeps the full transcript attached and one bounded sponsor footer',()=>{
 const turns=Array.from({length:24},(_,index)=>({role:index%2?'assistant':'user',text:`Message ${index+1}: <literal> & exact wording.`}));
 const tracking=`https://www.livingwiki.com/sponsor-click/${'b'.repeat(64)}`;
 const email=buildVoiceConversationSummaryEmail({...base,transcriptTurns:turns,sponsorship:sponsor,sponsorTrackingUrl:tracking});
 const doc=new JSDOM(email.html).window.document;
 assert.equal(doc.querySelectorAll('img[alt="LivingWiki"]').length,1);
 assert.match(doc.querySelector('img[alt="LivingWiki"]').src,/livingwiki-email-logo.png$/);
 assert.doesNotMatch(doc.body.textContent,/Message 24/);
 assert.ok(email.transcript.includes('Message 24: <literal> & exact wording.'));
 assert.match(doc.querySelector('img[alt=""]').src,/assets\/recaps\/v1\/history-02\.jpg$/);
 assert.ok(!doc.body.textContent.includes(base.summary.contextualAnswer));
 assert.equal(doc.body.textContent.split(sponsor.message).length-1,1);
 const logo=doc.querySelector('img[alt="William Penn Foundation"]');
 assert.equal(logo.width,72); assert.equal(logo.height,72);
 assert.equal(logo.closest('a').href,tracking);
 assert.equal([...doc.querySelectorAll('a')].filter(a=>a.href===tracking).length,2);
 const body=doc.body.textContent;
 assert.ok(body.includes('A question to carry with you'));
 assert.ok(body.indexOf('Open full recap')<body.indexOf('Conversation transcript attached'));
 assert.ok(body.indexOf('Conversation transcript attached')<body.indexOf(sponsor.message));
 const attachment=recapTranscriptAttachments(email.transcript)[0];
 assert.equal(attachment.filename,'conversation-transcript.txt');
 assert.equal(Buffer.from(attachment.content,'base64').toString('utf8'),email.transcript);
 assert.doesNotMatch(email.text,/Message 24/);
 assert.match(email.text,/Conversation transcript attached/);
});

test('long Unicode transcripts keep email HTML bounded and include all words in text and attachment',()=>{
 const turns=Array.from({length:120},(_,i)=>({role:i%2?'assistant':'user',text:`Turn ${i} — `+'你好，مرحبا،hello. '.repeat(80)}));
 const section=recapEmailTranscript(turns,text=>text);
 assert.equal(section.complete,false);
 assert.ok(Buffer.byteLength(section.html,'utf8')<34_000);
 assert.match(section.html,/Showing the beginning/);
 assert.ok(section.transcript.includes(turns[119].text));
 assert.ok(section.text.includes(turns[119].text));
 assert.ok(!section.html.includes('Turn 119'));
 assert.equal(Buffer.from(recapTranscriptAttachments(section.transcript)[0].content,'base64').toString('utf8'),section.transcript);
});

test('only transcript interface labels are translated; utterances remain verbatim and escaped',()=>{
 const source=[];
 const copy=text=>{source.push(text);return `FR ${text}`;};
 const text='Hello <script>alert(1)</script> & "you".\nYou: a quoted line, not another turn.';
 const section=recapEmailTranscript([{role:'user',text}],copy);
 assert.ok(section.transcript.includes(text)); assert.ok(!source.includes(text));
 assert.ok(section.html.includes('&lt;script&gt;')); assert.ok(!section.html.includes('<script>'));
 assert.equal(section.html.split('a quoted line').length-1,1);
 assert.deepEqual(parseRecapTranscript('You: Question\ncontinued\nLiving Wiki: Answer'),[{role:'user',text:'Question\ncontinued'},{role:'assistant',text:'Answer'}]);
 assert.deepEqual(recapTranscriptAttachments(''),[]);
});

test('source excerpts and actually mentioned links are readable, escaped and separated from searches',()=>{
 const turns=[{role:'user',text:'Read Gitanjali. Visit https://poetryfoundation.org/poems?utm_source=demo or example dot org.'},
   {role:'assistant',text:'See [poetry](https://poetryfoundation.org/poems). No links for name@hidden.org or https://secret.net/?token=abc or http://127.0.0.1 or https://www.livingwiki.com/mastermind-review/a#k=private.'}];
 const email=buildVoiceConversationSummaryEmail({...base,transcriptTurns:turns,resources:['Gitanjali','Never mentioned'],excerpts:[{location:'Test.pdf · Page 3', text:'A <b>literal</b> quote & one detail.'}]});
 const doc=new JSDOM(email.html).window.document;
 const hrefs=Array.from(doc.querySelectorAll('a'),a=>a.href);
 assert.ok(hrefs.includes('https://poetryfoundation.org/poems'));
 assert.ok(hrefs.includes('https://example.org/'));
 assert.ok(hrefs.includes('https://www.google.com/search?q=Gitanjali'));
 assert.doesNotMatch(hrefs.join(' '),/utm_source|127\.0\.0\.1|hidden|secret|private|Never/);
 assert.match(doc.body.textContent,/A <b>literal<\/b> quote/);
 assert.ok(email.text.includes('Test.pdf · Page 3'));
 assert.ok(!email.transcript.includes('Test.pdf'));
 assert.ok(email.transcript.includes(turns[0].text));
});
