// Additive migration. Inspect by default; --apply attaches the new capability after the web client is deployed.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
const apply = process.argv.includes('--apply');
const env = await readFile('functions/.env.living-atlas-7622a', 'utf8');
const agentIds = [
  ...env.matchAll(/^ELEVENLABS_(?:AGENT_ID|EVENT_AGENT_ID|RECORDED_EVENT_AGENT_ID)=(.+)$/gm),
].map((m) => m[1].trim());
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
const request = async (path, method = 'GET', body) => {
  const r = await fetch(`https://api.elevenlabs.io/v1/convai/${path}`, {
    method,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) throw Error(`${method} ${path}: HTTP ${r.status} ${(await r.text()).slice(0, 700)}`);
  return r.json();
};
const tools = await request('tools');
let tool = tools.tools.find((t) => t.tool_config?.name === 'request_board_transfer');
const agents = await Promise.all(agentIds.map((id) => request(`agents/${id}`)));
const instruction =
  '\n\n# Same-board guide transfer\nCapability for this client: {{board_transfer_available}}.\nOnly when this value is true, request_board_transfer can connect the visitor to another talking card on the CURRENT board. Call it for a NEW request when the visitor explicitly asks to speak with another guide, asks who knows about a topic, or another guide clearly specializes in the question. The application validates the target and consent. A topic or name mention alone is not permission to transfer. Follow the current character identity and wiki context. A completed incoming transfer is a past event: you are already the receiving character; never offer to connect the visitor to yourself or repeat permission for their arrival. An explicit request already gives permission: do not ask again. For an unsolicited topic proposal ask at most once; a spoken yes, natural approval or the named guide connects automatically without button clicks. Never repeat an offer already spoken. Follow the tool result: connecting means STOP speaking while the app switches automatically and displays progress. Do not say please wait, transferring, let me request a transfer, or ask for another confirmation; proposal means ask once or offer choices; none means continue naturally as your current character. A yes or no refers to the current offer. Do not repeat declined suggestions. Do not end the call yourself to transfer or claim the transfer succeeded; the application reconnects with the correct guide. When the capability is false, do not use or mention this tool; keep all existing behavior.';
if (!apply) {
  console.log(
    JSON.stringify({
      apply: false,
      tool: tool?.id || null,
      agents: agents.map((a) => ({
        id: a.agent_id,
        name: a.name,
        alreadyConfigured: (a.conversation_config.agent.prompt.prompt || '').includes(
          '# Same-board guide transfer',
        ),
      })),
    }),
  );
  process.exit(0);
}
await mkdir('tmp/board-transfer-agent-backups', { recursive: true });
for (const a of agents)
  await writeFile(
    `tmp/board-transfer-agent-backups/${a.agent_id}-${Date.now()}.json`,
    JSON.stringify(a, null, 2),
    { mode: 0o600 },
  );
if (!tool) {
  // Use the current provider schema, matching the existing event client tools.
  tool = await request('tools', 'POST', {
    tool_config: {
      type: 'client',
      name: 'request_board_transfer',
      description:
        'Only when board_transfer_available is true: request a same-board guide transfer or topic-based guide suggestion. The application validates the visitor request and destination. No arguments; the client uses the actual visitor transcript.',
      parameters: { type: 'object', properties: {}, required: [] },
      expects_response: true,
      response_timeout_secs: 25,
      execution_mode: 'immediate',
    },
  });
}
const toolId = tool.id || tool.tool_id;
if (!toolId) throw Error('Provider returned no tool ID');
for (const agent of agents) {
  const config = agent.conversation_config;
  const prompt = config.agent.prompt;
  const ids = [...new Set([...(prompt.tool_ids || []), toolId])];
  const content = prompt.prompt.includes('# Same-board guide transfer')
    ? prompt.prompt.replace(
        /(?:\n\n)?# Same-board guide transfer\n[\s\S]*?(?=\n#{1,6} |$)/,
        instruction,
      )
    : prompt.prompt + instruction;
  const placeholders = {
    ...(config.agent.dynamic_variables?.dynamic_variable_placeholders || {}),
    board_transfer_available: false,
  };
  await request(`agents/${agent.agent_id}`, 'PATCH', {
    conversation_config: {
      agent: {
        prompt: { prompt: content, tool_ids: ids },
        dynamic_variables: { dynamic_variable_placeholders: placeholders },
      },
    },
  });
  const stored = await request(`agents/${agent.agent_id}`);
  if (
    !stored.conversation_config.agent.prompt.tool_ids.includes(toolId) ||
    stored.conversation_config.agent.prompt.prompt !== content
  )
    throw Error('Provider verification failed');
  for (const field of ['tts', 'asr', 'turn', 'conversation', 'language_presets']) {
    if (JSON.stringify(stored.conversation_config[field]) !== JSON.stringify(config[field]))
      throw Error(`Unexpected change to ${field}; inspect the saved backup before proceeding`);
  }
  if (
    JSON.stringify(stored.conversation_config.agent.prompt.built_in_tools) !==
      JSON.stringify(prompt.built_in_tools) ||
    stored.conversation_config.agent.prompt.llm !== prompt.llm ||
    JSON.stringify(stored.platform_settings?.privacy) !==
      JSON.stringify(agent.platform_settings?.privacy)
  )
    throw Error('An existing voice, tool or privacy setting changed unexpectedly');
  const originalTools = prompt.tool_ids || [];
  if (originalTools.some((id) => !stored.conversation_config.agent.prompt.tool_ids.includes(id)))
    throw Error('An existing tool was lost');
  console.log(
    JSON.stringify({
      agent: agent.agent_id,
      tool: toolId,
      verified: true,
      existingToolsPreserved: true,
    }),
  );
}
