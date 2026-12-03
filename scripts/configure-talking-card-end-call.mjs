// Read-only by default. Prepare on an isolated provider branch, test it, then
// explicitly merge only the end_call slot. Never save prompts or credentials.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const mode = process.argv[2] || 'inspect';
const stateFile = process.argv[3] || '/tmp/living-wiki-end-call-rollout.json';
const project = 'living-atlas-7622a';
const env = readFileSync(new URL('../functions/.env.living-atlas-7622a', import.meta.url), 'utf8');
const agent = process.env.LIVINGWIKI_END_CALL_AGENT || env.match(/^ELEVENLABS_AGENT_ID\s*=\s*["']?([\w-]+)/m)?.[1];
const allowedAgents=[...env.matchAll(/^ELEVENLABS_(?:RECORDED_EVENT_|EVENT_)?AGENT_ID\s*=\s*["']?([\w-]+)/gm)].map(match=>match[1]);
if(!allowedAgents.includes(agent))throw new Error('Choose a configured LivingWiki Talking Card agent.');
if (!agent) throw new Error('The production Talking Card agent is not configured.');
const key = process.env.ELEVENLABS_API_KEY || execFileSync('gcloud', ['secrets','versions','access','latest','--secret=ELEVENLABS_API_KEY',`--project=${project}`], {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function api(path, method = 'GET', body) {
  const response = await fetch(`https://api.elevenlabs.io/v1/convai${path}`, {
    method, headers: {'xi-api-key':key, 'Content-Type':'application/json'},
    ...(body ? {body:JSON.stringify(body)} : {}), signal:AbortSignal.timeout(45000),
  });
  const text = await response.text();
  const result = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(result.detail || result).slice(0,900)}`);
  return result;
}
const base = `/agents/${agent}`;
function requireThat(condition, message) { if (!condition) throw new Error(message); }
function withoutEndCall(config) {
  const copy = structuredClone(config.conversation_config);
  copy.agent.prompt.built_in_tools.end_call = null;
  copy.agent.prompt.tools = (copy.agent.prompt.tools || []).filter(tool => !(tool.type === 'system' && tool.name === 'end_call'));
  return copy;
}
function withoutClientEvents(config) {
  const copy=structuredClone(config.conversation_config);
  copy.conversation.client_events=[];
  return copy;
}
const tool = {
  type:'system', name:'end_call', params:{system_tool_type:'end_call'},
  description:'End the conversation when the visitor clearly says they are finished, have no more questions, want to stop, or says a final goodbye. A goodbye can follow praise and thanks in a longer message. A casual thank-you alone, a new question, or saying they are not finished must NOT end the conversation. Give the brief warm farewell described in wiki_context_instruction first, including any applicable event or sponsor instructions, then end the call without asking another question.',
  pre_tool_speech:'force', interruption_mode:'allow', response_timeout_secs:20,
};
const cases = [
  {name:'LivingWiki closing: farewell after praise', message:'You did a wonderful job. Thank you, Jordan. It was great talking to you.', absent:false},
  {name:'LivingWiki closing: done for today', message:'Thank you so much. I think that should be it for today. You were very helpful.', absent:false},
  {name:'LivingWiki closing: thanks with follow-up', message:'Thanks, that helped. Could you tell me more about the next exhibit?', absent:true},
  {name:'LivingWiki closing: still asking questions', message:'I am not done yet. What can I visit tomorrow?', absent:true},
  {name:'LivingWiki closing: casual thanks', message:'Thank you, that helps.', absent:true},
];
const state = ['verify','merge','merge-events'].includes(mode) || (mode==='probe'&&process.argv[3]) ? JSON.parse(readFileSync(stateFile,'utf8')) : null;
if (state) requireThat(state.agent === agent, 'The rollout state belongs to a different agent.');

if (mode === 'inspect') {
  const a = await api(base);
  console.log(JSON.stringify({agent,branch:a.main_branch_id,version:a.version_id,endCallEnabled:!!a.conversation_config.agent.prompt.built_in_tools.end_call,nativeToolEvents:a.conversation_config.conversation.client_events.includes('agent_tool_response')}));
} else if (mode === 'prepare-events') {
  const a=await api(base);
  const main=(await api(`${base}/branches`)).results.find(b=>b.id===a.main_branch_id);
  requireThat(main&&!main.draft_exists,'Main has an unsaved draft or is unavailable.');
  requireThat(a.conversation_config.agent.prompt.built_in_tools.end_call,'Enable and test native end_call first.');
  const events=a.conversation_config.conversation.client_events;
  requireThat(!events.includes('agent_tool_response'),'Native tool responses are already subscribed.');
  const branch=await api(`${base}/branches`,'POST',{parent_version_id:a.version_id,name:`codex/end-call-events-${Date.now()}`,description:'Deliver native system-tool completion to the browser SDK.'});
  const next={kind:'client_events',agent,main:main.id,mainVersion:a.version_id,branch:branch.created_branch_id};
  writeFileSync(stateFile,JSON.stringify(next,null,2));
  const verified=await api(`${base}/branches/${next.branch}`);
  requireThat(verified.id===next.branch&&verified.current_live_percentage===0,'The isolated event branch was not confirmed.');
  await api(`${base}?branch_id=${next.branch}`,'PATCH',{conversation_config:{conversation:{client_events:[...events,'agent_tool_response']}}});
  const configured=await api(`${base}?branch_id=${next.branch}`);
  requireThat(isDeepStrictEqual(withoutClientEvents(a),withoutClientEvents(configured))&&isDeepStrictEqual(a.platform_settings,configured.platform_settings)&&isDeepStrictEqual(a.workflow,configured.workflow),'Unexpected changes outside client_events.');
  console.log(JSON.stringify({stage:'events prepared',agent,branch:next.branch}));
} else if (mode === 'prepare') {
  const a = await api(base);
  const branches = (await api(`${base}/branches`)).results;
  const main = branches.find(branch => branch.id === a.main_branch_id);
  requireThat(main && !main.draft_exists, 'Main is missing or has an unsaved draft.');
  requireThat(!a.conversation_config.agent.prompt.built_in_tools.end_call, 'End call is already enabled; inspect instead of replacing it.');
  const branch = await api(`${base}/branches`, 'POST', {parent_version_id:a.version_id,name:`codex/natural-call-ending-${Date.now()}`,description:'Enable native end-call after explicit visitor goodbyes; preserve all other settings.'});
  const next = {agent,main:main.id,mainVersion:a.version_id,branch:branch.created_branch_id,testIds:[]};
  writeFileSync(stateFile,JSON.stringify(next,null,2));
  const verified = await api(`${base}/branches/${next.branch}`);
  requireThat(verified.id === next.branch && verified.current_live_percentage === 0, 'The isolated branch was not confirmed.');
  await api(`${base}?branch_id=${next.branch}`, 'PATCH', {conversation_config:{agent:{prompt:{built_in_tools:{end_call:tool}}}}});
  const configured = await api(`${base}?branch_id=${next.branch}`);
  requireThat(isDeepStrictEqual(withoutEndCall(a),withoutEndCall(configured)) && isDeepStrictEqual(a.platform_settings,configured.platform_settings) && isDeepStrictEqual(a.workflow,configured.workflow), 'Unexpected changes outside the end-call tool.');
  const promptText = JSON.stringify(configured.conversation_config);
  const variables = Object.fromEntries([...promptText.matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map(match=>[match[1],'']));
  Object.assign(variables,{requested_intro_greeting:'Hello, I am Jordan, your museum guide.',preferred_language:'English',preferred_language_code:'en',current_city:'Museum',current_wiki_subject:'Museum',current_living_wiki:'Museum guide',wiki_context_instruction:'You are Jordan, a concise museum guide. When the visitor clearly finishes, say a warm brief goodbye and call end_call. Do not end after thanks alone or a follow-up question.',city_context_instruction:'You are a museum guide. Answer the current question. End only when the visitor clearly finishes.'});
  for (const test of cases) {
    const created = await api('/agent-testing/create','POST',{type:'tool',name:test.name,dynamic_variables:variables,
      chat_history:[{role:'user',message:'Tell me about the museum exhibits.',time_in_call_secs:0},{role:'agent',message:'The museum has exhibits about local history and restoration. What would you like to know?',time_in_call_secs:2},{role:'user',message:test.message,time_in_call_secs:10}],
      tool_call_parameters:{referenced_tool:{id:'end_call',type:'system'},parameters:[],verify_absence:test.absent}});
    next.testIds.push(created.id); writeFileSync(stateFile,JSON.stringify(next,null,2));
  }
  const run = await api(`${base}/run-tests`,'POST',{branch_id:next.branch,tests:next.testIds.map(test_id=>({test_id})),repeat_count:2,name:'LivingWiki natural goodbye regression'});
  next.suite=run.id; writeFileSync(stateFile,JSON.stringify(next,null,2));
  console.log(JSON.stringify({stage:'prepared',branch:next.branch,isolated:true,tests:next.testIds.length,suite:run.id,version:run.version_id}));
} else if (mode === 'verify') {
  const run = await api(`/test-invocations/${state.suite}`);
  const results = (run.test_runs || []).map(test=>({id:test.test_id,status:test.status,result:test.result,condition:test.condition_result}));
  console.log(JSON.stringify({id:run.id,version:run.version_id,results,groups:run.result_groups}));
} else if (mode === 'probe') {
  // Exercise the real provider WebSocket without opening a browser microphone.
  // Only synthetic text is sent; no board identity or memory is attached.
  const {createRequire} = await import('node:module');
  const load=createRequire(new URL('../functions/package.json',import.meta.url));
  const WebSocket=load('ws');
  const configured=await api(`${base}${state?`?branch_id=${state.branch}`:''}`);
  const variables=Object.fromEntries([...JSON.stringify(configured.conversation_config).matchAll(/\{\{\s*([\w]+)\s*\}\}/g)].map(match=>[match[1],'']));
  Object.assign(variables,{requested_intro_greeting:'Hello, I am Jordan, your museum guide.',preferred_language:'English',preferred_language_code:'en',current_city:'Museum',current_wiki_subject:'Museum',current_living_wiki:'Museum guide',wiki_context_instruction:'You are Jordan, a museum guide. When the visitor finishes, say a brief farewell and call end_call. Do not ask a follow-up after goodbye.',city_context_instruction:'You are a museum guide. End only when the visitor clearly finishes.'});
  const credential=await api(`/conversation/get-signed-url?agent_id=${agent}${state?`&branch_id=${state.branch}`:''}`);
  await new Promise((resolve,reject)=>{
    const ws=new WebSocket(credential.signed_url);
    const counts={}; let asked=false,conversationId,toolResponse=false,userTimer;
    const watchdog=setTimeout(()=>{ws.close();reject(new Error(`No native end_call response within 35 seconds; observed events: ${JSON.stringify(counts)}`));},35000);
    ws.on('open',()=>ws.send(JSON.stringify({type:'conversation_initiation_client_data',dynamic_variables:variables})));
    ws.on('message',data=>{
      const event=JSON.parse(String(data));counts[event.type]=(counts[event.type]||0)+1;
      if(event.type==='ping')ws.send(JSON.stringify({type:'pong',event_id:event.ping_event.event_id}));
      if(event.type==='conversation_initiation_metadata'){
        conversationId=event.conversation_initiation_metadata_event?.conversation_id;
        if(!asked){asked=true;userTimer=setTimeout(()=>ws.send(JSON.stringify({type:'user_message',text:'Thank you for helping. I have no more questions. It was great talking to you.'})),3000);}
      }
      if(event.type==='agent_tool_response'&&event.agent_tool_response?.tool_name==='end_call'){
        toolResponse=true; ws.close(1000,'SDK end_call handler');
      }
    });
    ws.on('error',error=>{clearTimeout(watchdog);clearTimeout(userTimer);reject(error);});
    ws.on('close',code=>{clearTimeout(watchdog);clearTimeout(userTimer);console.log(JSON.stringify({probe:'provider WebSocket',conversationId,toolResponse,closeCode:code,events:counts}));if(toolResponse){if(state)writeFileSync(stateFile,JSON.stringify({...state,probePassed:true,probeVersion:configured.version_id},null,2));resolve();}else reject(new Error('The native end-call response did not reach the client.'));});
  });
} else if(mode==='merge-events') {
  requireThat(state.kind==='client_events'&&state.probePassed,'The live transport probe has not passed.');
  const current=await api(base), source=await api(`${base}?branch_id=${state.branch}`);
  requireThat(current.main_branch_id===state.main&&current.version_id===state.mainVersion&&source.version_id===state.probeVersion,'A branch changed after testing.');
  const branches=(await api(`${base}/branches`)).results;
  requireThat(branches.some(b=>b.id===state.branch&&!b.is_archived),'The tested branch is unavailable.');
  const preview=await api(`${base}/branches/${state.branch}/merge-preview?target_branch_id=${state.main}`);
  requireThat(!preview.merge_error&&!preview.conflicts?.length,'The event merge has conflicts.');
  requireThat(isDeepStrictEqual(withoutClientEvents(current),withoutClientEvents(preview))&&isDeepStrictEqual(current.platform_settings,preview.platform_settings)&&isDeepStrictEqual(current.workflow,preview.workflow),'The preview changes more than client_events.');
  console.log(JSON.stringify({preview:{onlyChanged:'conversation_config.conversation.client_events',conflicts:0}}));
  await api(`${base}/branches/${state.branch}/merge?target_branch_id=${state.main}`,'POST',{archive_source_branch:true,source_tip_id:preview.source_tip_version_id,target_tip_id:preview.target_tip_version_id});
  const live=await api(base);
  requireThat(live.conversation_config.conversation.client_events.includes('agent_tool_response'),'Native tool events were not read back.');
  console.log(JSON.stringify({stage:'native tool events live',agent,version:live.version_id}));
} else if (mode === 'merge') {
  const run = await api(`/test-invocations/${state.suite}`);
  requireThat(run.branch_id === state.branch && run.test_runs?.length === cases.length * 2, 'Not all repeated branch tests have results.');
  requireThat(run.test_runs.every(test=>state.testIds.includes(test.test_id) && test.status === 'passed' && test.condition_result?.result === 'success'), 'A test has not passed; production was not changed.');
  const tested = await api(`${base}?branch_id=${state.branch}`);
  requireThat(tested.version_id === run.version_id, 'The branch changed after testing.');
  const current = await api(base);
  requireThat(current.main_branch_id === state.main && current.version_id === state.mainVersion, 'Main changed during testing; review a fresh preview.');
  const branches=(await api(`${base}/branches`)).results;
  requireThat(branches.some(branch=>branch.id===state.branch && !branch.is_archived), 'The tested branch was not confirmed.');
  const preview=await api(`${base}/branches/${state.branch}/merge-preview?target_branch_id=${state.main}`);
  requireThat(!preview.merge_error && !preview.conflicts?.length, 'The merge has conflicts.');
  requireThat(isDeepStrictEqual(withoutEndCall(current),withoutEndCall(preview)) && isDeepStrictEqual(current.platform_settings,preview.platform_settings) && isDeepStrictEqual(current.workflow,preview.workflow), 'The preview changes more than end_call.');
  console.log(JSON.stringify({preview:{onlyChanged:'conversation_config.agent.prompt.built_in_tools.end_call',conflicts:0}}));
  const merged=await api(`${base}/branches/${state.branch}/merge?target_branch_id=${state.main}`,'POST',{archive_source_branch:true,source_tip_id:preview.source_tip_version_id,target_tip_id:preview.target_tip_version_id});
  const live=await api(base);
  requireThat(live.conversation_config.agent.prompt.built_in_tools.end_call?.name === 'end_call','Native end call was not read back.');
  console.log(JSON.stringify({stage:'live',agent,version:live.version_id,endCallEnabled:true,mergeVersion:merged.version_id}));
} else throw new Error('Use inspect, prepare, verify, merge, prepare-events, probe, or merge-events.');
