import type {Packet,Session} from './client'
import type {Result} from './sandbox/controller'
export interface Run extends Result {id:string;revision:number;source:string;stdin:string;digest:string}
export interface Card {id:string;turn:string;source:string;stdin:string;revision:number;dirty:boolean;runs:Run[];proposal?:string;pendingRun?:Omit<Run,'status'|'stdout'|'stderr'|'duration_ms'>}
export interface Turn {id:string;question:string;answer:string;explanation:string;error:string;card?:Card;request?:{run_id:string;digest:string};done?:boolean}
export interface Chat {id:string;title:string;session?:Session;seq:number;turns:Turn[];outbox?:Packet;updated?:number}
export interface HistoryItem {role:'learner'|'assistant'|'code'|'run'|'explanation';text:string}
export interface State {current:string;chats:Chat[]}
export const uid=()=>crypto.randomUUID()
// A revision is sealed once it is run or delivered by the assistant. The first edit after that opens
// the next revision; further keystrokes stay in the same open revision.
export function card(source='',turn=''):Card{return {id:uid(),turn,source,stdin:'',revision:1,dirty:source==='',runs:[]}}
export function fresh():Chat{
  const id=uid()
  return {id,title:'New chat',seq:0,updated:Date.now(),turns:[{id:uid(),question:'',answer:'',error:'',explanation:'',card:card()}]}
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
    if(turn.card)turn.card.proposal=p.payload.source
    else turn.card=card(p.payload.source,turn.id)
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
  delete c.proposal
}
export function remember(c:Card,r:Run){if(!c.runs.some(x=>x.id===r.id))c.runs=[...c.runs.slice(-9),r]}
const clip=(text:string,limit=3000)=>text.length>limit?text.slice(0,limit)+' …':text
/** Compact conversation history the model sees with each new turn (newest kept; ≤ 24 items). */
export function compactHistory(chat:Chat,limit=24):HistoryItem[]{
  const items:HistoryItem[]=[]
  for(const t of chat.turns){
    if(!t.question&&!t.card?.runs.length)continue
    if(t.question)items.push({role:'learner',text:clip(t.question)})
    if(t.answer)items.push({role:'assistant',text:clip(t.answer)})
    const run=t.card?.runs.at(-1)
    if(t.card?.source.trim())items.push({role:'code',text:clip(t.card.source)})
    if(run)items.push({role:'run',text:clip(`revision ${run.revision}: ${run.status}
stdin: ${run.stdin}
stdout: ${run.stdout}
stderr: ${run.stderr}`)})
    if(t.explanation)items.push({role:'explanation',text:clip(t.explanation)})
  }
  return items.slice(-limit)
}
export function trim(state:State){
  const size=()=>new TextEncoder().encode(JSON.stringify(state)).length
  while(size()>5*1024*1024){
    const victim=state.chats.flatMap(c=>c.turns).map(t=>t.card).find(c=>c?.runs.length)
    if(!victim)throw Error('Workspace storage is full. End an older conversation to save new edits.')
    victim.runs.shift()
  }
}
// Chats persist across browser restarts (like Gemini and Claude history), in this browser only.
export async function persist(state:State){await chrome.storage.local.set({codepilot:state})}
export async function restore():Promise<State>{
  const saved=((await chrome.storage.local.get('codepilot')).codepilot??(await chrome.storage.session.get('codepilot')).codepilot) as State|undefined
  if(saved?.chats.some(c=>c.id===saved.current)){
    for(const chat of saved.chats)for(const t of chat.turns){
      if(t.card?.pendingRun){
        remember(t.card,{...t.card.pendingRun,status:'cancelled',stdout:'',stderr:'Panel closed before execution finished.',duration_ms:0})
        delete t.card.pendingRun
      }
    }
    await persist(saved)
    return saved
  }
  const chat=fresh();return {current:chat.id,chats:[chat]}
}
