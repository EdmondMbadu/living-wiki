// Live synthetic provider contract check. No microphone, guest photo or email is used.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const WebSocket = require('ws');
const {
  explicitTransfer,
  cleanHandoff,
  handoffInstruction,
  TRANSFER_VOICE_INSTRUCTION,
} = require('../functions/lib/talking-card-transfer-model');
const { handoffGreeting } = require('../functions/lib/talking-card-continuity');
const chain = process.argv.includes('--chain');
const continuation = chain || process.argv.includes('--continuation');
const arrival = continuation || process.argv.includes('--arrival');
let opening = '';
let identity = arrival ? 'Benjamin Franklin' : 'George Washington';
let context = arrival
  ? `You are Benjamin Franklin, speaking in the first person about your life and experiments. ${TRANSFER_VOICE_INSTRUCTION}\n${handoffInstruction(
      cleanHandoff({
        sourceCardId: 'george',
        targetCardId: 'franklin',
        sourceName: 'George Washington',
        question: 'What did your lightning experiment investigate?',
        turns: [
          { role: 'user', text: 'Tell me about electricity.' },
          { role: 'agent', text: 'Would you like me to transfer you to Benjamin Franklin?' },
          { role: 'user', text: 'Yes, please connect me to Benjamin Franklin.' },
        ],
      }),
      'Benjamin Franklin',
    )}`
  : 'Synthetic integration test on one LivingWiki board. The current guide is George Washington. Another eligible guide is Benjamin Franklin. Use request_board_transfer for a visitor request to switch. The application handles the switch.';
if (continuation) {
  // Use the public roster and prepare checks. No real visitor data or account.
  const boardId = 'aed99255-fdf4-4ccd-a5f5-98dd5847ea01';
  const cardId = '78259cd0-9f08-4e2c-b792-d8135d7adc18';
  const call = async (action, targetCardId, from = cardId) => {
    const res = await fetch('https://us-central1-living-atlas-7622a.cloudfunctions.net/talkingCardTransfer', {
      method:'POST', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(30000),
      body:JSON.stringify({data:{boardId,cardId:from,action,targetCardId}}),
    });
    if (!res.ok) throw Error('Transfer check failed: ' + res.status);
    return (await res.json()).result;
  };
  const {peers} = await call('directory');
  const command = 'Please transfer me to Theodor Rosevelt.';
  const target = explicitTransfer(command, peers, 'Benjamin Franklin');
  if (target?.kind !== 'explicit') throw Error('The misheard name did not resolve');
  const {source, peer} = await call('prepare',target.peers[0].cardId);
  if (peer.name !== 'Theodore Roosevelt' || source.name !== 'Benjamin Franklin') throw Error('Unexpected roster');
  identity = peer.name;
  let transfer = cleanHandoff({sourceCardId:cardId,targetCardId:peer.cardId,sourceName:source.name,question:'',turns:[
    {role:'user',text:'Tell me about starting a neighborhood lending library.'},
    {role:'agent',text:'I suggest leaving twelve donated books at the bakery.'},
    {role:'user',text:command},
    {role:'agent',text:'[softly] Are you still there, Taylor? I am ready to connect you to Theodore Roosevelt whenever you are prepared.'},
    {role:'user',text:"Yes, I'm ready. Go ahead."},
  ]});
  if (chain) {
    const directory = await call('directory', undefined, peer.cardId);
    const request = 'That is not the only option. Anyways, thank you so much. Can I talk to Mark Twane, please?';
    const next = explicitTransfer(request, directory.peers, peer.name);
    if (next?.kind !== 'explicit' || next.peers[0].name !== 'Mark Twain') throw Error('Second request failed');
    const second = await call('prepare', next.peers[0].cardId, peer.cardId);
    if (second.source.cardId !== peer.cardId || second.peer.name !== 'Mark Twain') throw Error('Wrong second destination');
    identity = second.peer.name;
    transfer = cleanHandoff({
      sourceCardId:peer.cardId, targetCardId:second.peer.cardId, sourceName:peer.name, question:'',
      previous:[{cardId, name:source.name, turns:transfer.turns}],
      turns:[
        {role:'user',text:'Tell me about volunteers for the lending library.'},
        {role:'agent',text:'I suggest recruiting five volunteers at the park.'},
        {role:'user',text:request},
      ],
    });
  }
  opening = handoffGreeting(transfer,'en','Taylor');
  if (!opening.includes('lending library') || transfer.turns.length !== 2) throw Error('Incorrect conversation excerpt');
  context = `You are ${identity}. Speak in the first person. ${TRANSFER_VOICE_INSTRUCTION}\n${handoffInstruction(transfer,identity)}`;
}
const env = await readFile('functions/.env.living-atlas-7622a', 'utf8');
const agentId = env.match(/^ELEVENLABS_AGENT_ID=(.+)$/m)?.[1]?.trim();
if (!agentId) throw Error('Missing configured voice agent');
const key = execFileSync(
  'gcloud',
  [
    'secrets',
    'versions',
    'access',
    'latest',
    '--secret=ELEVENLABS_API_KEY',
    '--project=living-atlas-7622a',
  ],
  { encoding: 'utf8' },
).trim();
const r = await fetch(
  `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
  { headers: { 'xi-api-key': key }, signal: AbortSignal.timeout(15000) },
);
if (!r.ok) throw Error(`Voice credential HTTP ${r.status}`);
const { signed_url } = await r.json();
await new Promise((resolve, reject) => {
  const ws = new WebSocket(signed_url);
  let sawTool = false;
  let sent = false;
  let completed = false;
  let heardOpening = false;
  const finish = (error) => {
    if (completed) return;
    completed = true;
    clearTimeout(timer);
    ws.close();
    error ? reject(error) : resolve();
  };
  const timer = setTimeout(
    () =>
      finish(
        Error(
          arrival
            ? 'The receiving character did not answer the substantive question'
            : 'The synthetic voice agent did not invoke the transfer tool',
        ),
      ),
    25000,
  );
  ws.on('open', () =>
    ws.send(
      JSON.stringify({
        type: 'conversation_initiation_client_data',
        user_id: `transfer_smoke_${randomUUID()}`,
        ...(continuation ? {conversation_config_override:{agent:{first_message:opening}}} : {}),
        dynamic_variables: {
          ...(continuation ? {requested_intro_greeting:opening} : {}),
          current_living_wiki: 'LivingWiki board transfer integration test',
          current_city: '',
          current_city_country: '',
          preferred_language: 'English',
          preferred_country: 'United States',
          preferred_accent: 'American',
          board_transfer_available: true,
          current_wiki_subject: identity,
          current_wiki_subject_type: 'person',
          current_wiki_response_perspective: 'first_person',
          atlas_persona_instruction: context,
          atlas_identity_instruction: `Speak as ${identity} in the first person.`,
          wiki_context_instruction: context,
          city_context_instruction: context,
        },
      }),
    ),
  );
  ws.on('error', (error) => finish(error));
  ws.on('message', async (bytes) => {
    const event = JSON.parse(bytes.toString());
    if (event.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', event_id: event.ping_event.event_id }));
      return;
    }
    if (event.type === 'conversation_initiation_metadata' && !sent) {
      sent = true;
      ws.send(
        JSON.stringify({
          type: 'contextual_update',
          text: context,
        }),
      );
      if (continuation) return;
      ws.send(
        JSON.stringify({
          type: 'user_message',
          text: arrival
            ? 'What did your lightning experiment investigate?'
            : 'Please connect me to Benjamin Franklin on this board.',
        }),
      );
    }
    if (event.type === 'client_tool_call') {
      const call = event.client_tool_call;
      if (call.tool_name !== 'request_board_transfer') {
        ws.send(
          JSON.stringify({
            type: 'client_tool_result',
            tool_call_id: call.tool_call_id,
            result: 'Not needed for this synthetic test.',
            is_error: false,
          }),
        );
        return;
      }
      sawTool = true;
      if (arrival) {
        finish(Error('The receiving character incorrectly requested another transfer'));
        return;
      }
      console.log(JSON.stringify({ agentId, tool: call.tool_name, invoked: true }));
      ws.send(
        JSON.stringify({
          type: 'client_tool_result',
          tool_call_id: call.tool_call_id,
          result: JSON.stringify({
            status: 'connecting',
            instruction:
              'The visitor already requested this transfer. The application is connecting them automatically. Do not ask again or request a button click.',
          }),
          is_error: false,
        }),
      );
      finish();
    }
    if (arrival && event.type === 'agent_response' && sent) {
      const answer = event.agent_response_event?.agent_response || '';
      if (
        /(?:transfer|connect).{0,70}(?:Franklin|you)|(?:would you like|shall I).{0,60}(?:transfer|connect)/i.test(
          answer,
        )
      ) {
        finish(Error('The receiving character repeated transfer logistics'));
        return;
      }
      if (continuation) {
        if (!heardOpening) {
          if (!(chain ? /Roosevelt/i : /Franklin/i).test(answer) || !/lending library/i.test(answer)) return finish(Error('Generic welcome'));
          heardOpening = true;
          ws.send(JSON.stringify({type:'user_message',text:chain
            ? 'What exactly did Franklin and Roosevelt each suggest? Include the numbers and places.'
            : 'Yes, and what exactly did Franklin suggest?'}));
        } else if (/bakery/i.test(answer) && /twelve|12/i.test(answer) &&
            (!chain || /park/i.test(answer) && /five|5/i.test(answer))) {
          console.log(JSON.stringify({identity, opening, recalledLocation:true, recalledNumber:true, repeatedTransfer:false}));
          finish();
        } else if (/cannot|no access|do not have|don't have/i.test(answer)) {
          finish(Error('The receiving character denied access to the previous conversation'));
        }
        return;
      }
      if (/lightning|electric|kite/i.test(answer)) {
        console.log(
          JSON.stringify({
            agentId,
            receivingCharacter: identity,
            answered: true,
            repeatedTransfer: false,
            response: answer,
          }),
        );
        finish();
      }
    }
    if (event.type === 'error') finish(Error('Voice provider rejected the test session'));
  });
  ws.on('close', () => {
    if (!completed && !sawTool)
      finish(Error('Voice provider closed before completing the transfer test'));
  });
});
