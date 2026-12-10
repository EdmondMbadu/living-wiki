// Live synthetic provider contract check. No microphone, guest photo or email is used.
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const WebSocket = require('ws');
const {
  cleanHandoff,
  handoffInstruction,
  TRANSFER_VOICE_INSTRUCTION,
} = require('../functions/lib/talking-card-transfer-model');
const arrival = process.argv.includes('--arrival');
const identity = arrival ? 'Benjamin Franklin' : 'George Washington';
const context = arrival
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
        dynamic_variables: {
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
