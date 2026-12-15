import type {Packet,Session} from './client'
import type {Result} from './sandbox/controller'
export type CaseKind='sample'|'normal'|'edge'|'stress'
/** A test case written by the AI: its input runs as stdin; expected may be empty when unsure. */
export interface Case {name:string;kind:CaseKind;input:string;expected:string;why:string}
export interface CaseResult {name:string;kind:CaseKind;input:string;expected:string;status:string;stdout:string;stderr:string;passed:boolean|null}
export interface Run extends Result {id:string;revision:number;source:string;stdin:string;digest:string;cases?:CaseResult[]}
export interface Card {id:string;turn:string;source:string;stdin:string;revision:number;dirty:boolean;runs:Run[];proposal?:string;pendingRun?:Omit<Run,'status'|'stdout'|'stderr'|'duration_ms'>
  title?:string;tests?:Case[];proposalTests?:Case[];expired?:boolean}
export interface Turn {id:string;question:string;answer:string;explanation:string;error:string;card?:Card;request?:{run_id:string;digest:string};done?:boolean
  context?:string;image?:string}
/** live: ids of the sandboxes kept in this chat's index (oldest first); active: the one the learner is using. */
export interface Chat {id:string;title:string;session?:Session;seq:number;turns:Turn[];outbox?:Packet;updated?:number;live?:string[];active?:string
  /** The study topic this chat is about (set by the AI's topic signal, or by the learner, which locks it). */
  topicId?:string;topicLocked?:boolean}
export interface HistoryItem {role:'learner'|'assistant'|'code'|'run'|'explanation';text:string}
export interface State {current:string;chats:Chat[]}
export const uid=()=>crypto.randomUUID()
export const LIVE_SANDBOXES=3
// A revision is sealed once it is run or delivered by the assistant. The first edit after that opens
// the next revision; further keystrokes stay in the same open revision.
export function card(source='',turn=''):Card{return {id:uid(),turn,source,stdin:'',revision:1,dirty:source==='',runs:[]}}
export function fresh():Chat{
  const id=uid()
  return {id,title:'New chat',seq:0,updated:Date.now(),live:[],turns:[{id:uid(),question:'',answer:'',error:'',explanation:'',card:card()}]}
}
export const cards=(chat:Chat)=>chat.turns.flatMap(t=>t.card?[t.card]:[])
/** The chat's sandbox index; older chats get one built from their newest cards with code. */
export function liveIds(chat:Chat):string[]{
  if(!chat.live){
    const withCode=cards(chat).filter(c=>c.source.trim())
    chat.live=withCode.slice(-LIVE_SANDBOXES).map(c=>c.id)
    for(const c of withCode.slice(0,-LIVE_SANDBOXES))c.expired=true
  }
  return chat.live
}
/** Add a sandbox to the index (newest last). The oldest one beyond three expires: its code stays readable. */
export function index(chat:Chat,c:Card){
  const live=liveIds(chat).filter(id=>id!==c.id)
  live.push(c.id);delete c.expired
  const all=cards(chat)
  while(live.length>LIVE_SANDBOXES){
    const oldest=live.shift()
    const old=all.find(x=>x.id===oldest)
    if(old){old.expired=true;delete old.proposal;delete old.proposalTests}
  }
  chat.live=live;chat.active=c.id
}
/** Note the sandbox the learner is working in; a scratch editor joins the index once it holds code. */
export function touch(chat:Chat,c:Card){
  if(c.expired)return
  if(c.source.trim()&&!liveIds(chat).includes(c.id))index(chat,c)
  else chat.active=c.id
}
export function activeCard(chat:Chat){
  const all=cards(chat).filter(c=>!c.expired)
  return all.find(c=>c.id===chat.active)??all.filter(c=>c.source.trim()).at(-1)??all.at(-1)
}
export function event(chat:Chat,p:Packet){
  if(!p.seq||p.seq<=chat.seq)return
  chat.seq=p.seq
  chat.updated=Date.now()
  const turn=chat.turns.find(t=>t.id===p.turn_id)
  if(!turn)return
  if(chat.outbox?.turn_id===turn.id)delete chat.outbox
  if(p.type==='assistant.delta')turn.answer+=p.payload.text
  if(p.type==='explanation.delta')turn.explanation+=p.payload.text
  if(p.type==='artifact.ready'){
    const tests:Case[]=Array.isArray(p.payload.tests)?p.payload.tests:[]
    if(turn.card&&!turn.card.expired){turn.card.proposal=p.payload.source;turn.card.proposalTests=tests}
    else{
      const c=card(p.payload.source,turn.id)
      c.title=p.payload.title||undefined;c.tests=tests;c.stdin=tests[0]?.input??''
      turn.card=c;index(chat,c)
    }
  }
  if(p.type==='run.requested')turn.request={run_id:p.payload.run_id,digest:p.payload.digest}
  if(p.type==='error')turn.error=p.payload.text
  if(p.type==='turn.done')turn.done=true
}
export function changeSource(c:Card,value:string){
  if(c.source===value)return
  if(!c.dirty){c.revision++;c.dirty=true}
  c.source=value
}
export function seal(c:Card){c.dirty=false}
export function applyProposal(c:Card){
  if(c.proposal===undefined)return
  c.source=c.proposal;c.revision++;c.dirty=false
  if(c.proposalTests?.length)c.tests=c.proposalTests
  delete c.proposal;delete c.proposalTests
}
export function remember(c:Card,r:Run){if(!c.runs.some(x=>x.id===r.id))c.runs=[...c.runs.slice(-9),r]}

const enc=new TextEncoder()
function clipBytes(text:string,limit:number){
  const bytes=enc.encode(text)
  return bytes.length<=limit?text:new TextDecoder().decode(bytes.subarray(0,limit)).replace(/�$/,'')+' …'
}
const normal=(text:string)=>text.replace(/\r/g,'').split('\n').map(line=>line.trimEnd()).join('\n').trim()
/** A case passes when it completes and its output matches the expected text (trailing spaces ignored). */
export function verdict(status:string,stdout:string,expected:string):boolean|null{
  if(!expected.trim())return null
  return status==='completed'&&normal(stdout)===normal(expected)
}
/** One report for Run all cases; fits the 64 KiB run.result limit (stdout ≤ 52 KB, stderr ≤ 8 KB). */
export function suiteReport(results:CaseResult[]):Pick<Result,'status'|'stdout'|'stderr'>{
  const field=Math.max(200,Math.floor(50000/Math.max(1,results.length)/3)-60)
  const mark=(r:CaseResult)=>r.passed===null?'no expected output':r.passed?'PASS':'FAIL'
  const stdout=results.map((r,i)=>[`Case ${i+1} · ${r.name} (${r.kind}) · ${r.status} · ${mark(r)}`,
    'input:',clipBytes(r.input,field),'expected:',r.expected.trim()?clipBytes(r.expected,field):'(not given)',
    'output:',clipBytes(r.stdout,field)].join('\n')).join('\n\n')
  const failed=results.filter(r=>r.stderr.trim())
  const each=Math.floor(8000/Math.max(1,failed.length))-40
  const stderr=failed.map(r=>`Case ${results.indexOf(r)+1} · ${r.name}:\n${clipBytes(r.stderr.slice(-4000),each)}`).join('\n\n')
  const status=results.find(r=>r.status!=='completed')?.status??'completed'
  return {status,stdout:clipBytes(stdout,52000),stderr:clipBytes(stderr,8000)}
}
export function summary(cases:CaseResult[]){
  const judged=cases.filter(c=>c.passed!==null)
  const passed=judged.filter(c=>c.passed).length
  return judged.length?`${passed} of ${judged.length} cases passed`+(judged.length<cases.length?` · ${cases.length-judged.length} without expected output`:'')
    :`${cases.length} cases ran`
}

const clip=(text:string,limit=3000)=>text.length>limit?text.slice(0,limit)+' …':text
/** Compact conversation history the model sees with each new turn (newest kept; ≤ 24 items). */
export function compactHistory(chat:Chat,limit=24):HistoryItem[]{
  const items:HistoryItem[]=[]
  for(const t of chat.turns){
    if(!t.question&&!t.card?.runs.length)continue
    if(t.question){
      const parts=[t.question]
      if(t.context?.trim())parts.push('[Page excerpt]\n'+clip(t.context,1500))
      if(t.image)parts.push('[Screenshot attached; the answer restates it]')
      items.push({role:'learner',text:clip(parts.join('\n\n'))})
    }
    if(t.answer)items.push({role:'assistant',text:clip(t.answer)})
    const run=t.card?.runs.at(-1)
    if(t.card?.source.trim())items.push({role:'code',text:clip((t.card.title?`# ${t.card.title}\n`:'')+t.card.source)})
    if(run)items.push({role:'run',text:clip(run.cases?`revision ${run.revision}: ${run.status}; ${summary(run.cases)}
${run.cases.map(c=>`${c.name} (${c.kind}): ${c.status}${c.passed===null?'':c.passed?' pass':' FAIL'}`).join('\n')}`
      :`revision ${run.revision}: ${run.status}
stdin: ${run.stdin}
stdout: ${run.stdout}
stderr: ${run.stderr}`)})
    if(t.explanation)items.push({role:'explanation',text:clip(t.explanation)})
  }
  return items.slice(-limit)
}
export function trim(state:State){
  const size=()=>enc.encode(JSON.stringify(state)).length
  const turns=()=>state.chats.flatMap(c=>c.turns)
  while(size()>5*1024*1024){
    // Free space in this order: runs of expired sandboxes, screenshot previews, then the oldest runs.
    const expired=turns().map(t=>t.card).find(c=>c?.expired&&c.runs.length)
    if(expired){expired.runs.shift();continue}
    const pictured=turns().find(t=>t.image)
    if(pictured){delete pictured.image;continue}
    const victim=turns().map(t=>t.card).find(c=>c?.runs.length)
    if(!victim)throw Error('Workspace storage is full. End an older conversation to save new edits.')
    victim.runs.shift()
  }
}
// Chats persist across browser restarts (like Gemini and Claude history), in this browser only.
export async function persist(state:State){await chrome.storage.local.set({codepilot:state})}
export async function restore():Promise<State>{
  const saved=((await chrome.storage.local.get('codepilot')).codepilot??(await chrome.storage.session.get('codepilot')).codepilot) as State|undefined
  if(saved?.chats.some(c=>c.id===saved.current)){
    for(const chat of saved.chats){
      liveIds(chat)
      for(const t of chat.turns){
        if(t.card?.pendingRun){
          remember(t.card,{...t.card.pendingRun,status:'cancelled',stdout:'',stderr:'Panel closed before execution finished.',duration_ms:0})
          delete t.card.pendingRun
        }
      }
    }
    await persist(saved)
    return saved
  }
  const chat=fresh();return {current:chat.id,chats:[chat]}
}
