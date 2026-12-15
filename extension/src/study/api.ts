/**
 * AI calls for the planner (roadmap, quiz, topic guide) over REST, with a session the planner
 * opens itself. Public servers need no pairing code; private ones ask for it once. The session
 * (never the pairing code) is kept in Chrome's in-memory session storage, so reloading the
 * planner reuses it; it is dropped when the server or the learner's own key changes.
 */
import {health,openSession} from '../client'
import type {Session} from '../client'
import {digest} from '../sandbox/controller'
import {loadSettings} from '../settings'
import type {Roadmap} from './plan'
import type {Level,TopicKind} from './types'

export class PairingNeeded extends Error{constructor(){super('Enter the backend pairing code to use AI in the planner.')}}
const KEY='codepilot.plannerSession'
let current:Session|null=null
let pairing=''
export function rememberPairing(code:string){pairing=code.trim();current=null}

async function forget(){current=null;await chrome.storage.session.remove(KEY).catch(()=>undefined)}
async function session():Promise<Session>{
  if(current)return current
  const settings=await loadSettings()
  const fingerprint=await digest(JSON.stringify([settings.server,settings.ownKey??null]))
  const saved=(await chrome.storage.session.get(KEY).catch(()=>({})) as Record<string,{session:Session;fingerprint:string}|undefined>)[KEY]
  if(saved?.fingerprint===fingerprint){current=saved.session;return current}
  // Ask a private server for its pairing code before trying (no failed request in the console).
  if(!pairing&&(await health(settings.server).catch(()=>null))?.pairing_required)throw new PairingNeeded()
  try{current=await openSession(settings.server,{pairing:pairing||undefined,ownKey:settings.ownKey})}
  catch(error){
    if(/pairing code|extension ID/i.test(String(error)))throw new PairingNeeded()
    throw error
  }
  await chrome.storage.session.set({[KEY]:{session:current,fingerprint}}).catch(()=>undefined)
  return current
}

async function post<T>(path:string,body:unknown,retry=true):Promise<T>{
  const s=await session()
  let res:Response
  try{
    res=await fetch(`${s.server!.replace(/\/$/,'')}/v1/sessions/${s.session_id}/${path}`,{method:'POST',
      headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(170000)})
  }catch{throw Error('Cannot reach the CodePilot server. Check it is running (Settings → server).')}
  if(res.status===403&&retry){await forget();return post<T>(path,body,false)}
  const data=await res.json().catch(()=>null)
  if(!res.ok)throw Error(typeof data?.detail==='string'?data.detail:'The CodePilot server returned '+res.status+'.')
  return data as T
}

export interface PlanRequest {goal:string;deadline:string;hours_per_day:number;study_days:number[];level:Level;syllabus:string;image?:string}
export interface QuizQuestion {topic:string;question:string;choices:string[];answer:number;explain:string}
export interface Quiz {questions:QuizQuestion[]}
export interface Guide {summary:string;questions:string[]}

const text=(v:unknown,n:number)=>typeof v==='string'?v.slice(0,n):''
/** Defensive copy of a roadmap: only the fields and sizes the planner uses. */
export function cleanRoadmap(raw:unknown):Roadmap{
  const r=(raw??{}) as Record<string,unknown>
  const modules=(Array.isArray(r.modules)?r.modules:[]).slice(0,12).map(m=>{
    const mod=(m??{}) as Record<string,unknown>
    return {title:text(mod.title,80)||'Module',topics:(Array.isArray(mod.topics)?mod.topics:[]).slice(0,15).map(t=>{
      const topic=(t??{}) as Record<string,unknown>
      const kind:TopicKind=topic.kind==='practice'||topic.kind==='project'?topic.kind:'learn'
      return {title:text(topic.title,80)||'Topic',minutes:Math.max(15,Math.min(600,Math.round(Number(topic.minutes)||60))),why:text(topic.why,300),kind}
    }).filter(t=>t.title)}
  }).filter(m=>m.topics.length)
  if(!modules.length)throw Error('The AI returned an empty roadmap. Try again or add more detail.')
  return {title:text(r.title,80),summary:text(r.summary,2000),tips:(Array.isArray(r.tips)?r.tips:[]).slice(0,5).map(t=>text(t,200)).filter(Boolean),modules}
}

export const makeRoadmap=async(req:PlanRequest)=>cleanRoadmap(await post<unknown>('plan',req))
export const makeQuiz=(topics:{title:string;notes:string}[],count=3)=>post<Quiz>('quiz',{topics,count})
export const makeGuide=(topic:string,sources:string)=>post<Guide>('guide',{topic,sources})
