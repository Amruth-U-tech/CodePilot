/**
 * Progress maths: pure functions over the log, tasks and cards (no database access), so every
 * number on the dashboard can be unit-tested and explained.
 */
import {addDays,daysBetween,endOfDay} from './dates'
import {recall} from './fsrs'
import type {ReviewCard,Status,StudyEvent,Task,Topic} from './types'

const live=(events:StudyEvent[])=>events.filter(e=>!e.deleted)
/** Kinds whose minutes count as study time. */
export const TIMED=new Set(['time','focus','note','review','quiz'])

/** Share of test cases passed over the topic's last 5 judged Run all cases (null: none yet). */
export function practice(topicId:string,events:StudyEvent[]):number|null{
  const runs=live(events).filter(e=>e.kind==='cases.run'&&e.topicId===topicId&&Number(e.data.judged)>0)
    .sort((a,b)=>a.ts-b.ts).slice(-5)
  if(!runs.length)return null
  return runs.reduce((sum,e)=>sum+Number(e.data.passed)/Number(e.data.judged),0)/runs.length
}
/** Average chance of recall today over the topic's reviewed cards (null: never reviewed). */
export function memory(topicId:string,cards:ReviewCard[],at:number):number|null{
  const seen=cards.filter(c=>c.topicId===topicId&&c.reps>0&&!c.suspended)
  if(!seen.length)return null
  return seen.reduce((sum,c)=>sum+recall(c,at),0)/seen.length
}
export function quizScore(topicId:string,events:StudyEvent[]):number|null{
  const last=live(events).filter(e=>e.kind==='quiz'&&e.topicId===topicId).sort((a,b)=>a.ts-b.ts).at(-1)
  return last?Number(last.data.score):null
}
/** mastery = 0.4 practice + 0.4 memory + 0.2 quiz; missing parts are left out and the rest rescaled. */
export function mastery(topicId:string,events:StudyEvent[],cards:ReviewCard[],at:number){
  const parts:[number|null,number][]=[[practice(topicId,events),0.4],[memory(topicId,cards,at),0.4],[quizScore(topicId,events),0.2]]
  const known=parts.filter((p):p is [number,number]=>p[0]!==null)
  const weight=known.reduce((s,[,w])=>s+w,0)
  return weight?Math.max(0,Math.min(1,known.reduce((s,[v,w])=>s+v*w,0)/weight)):0
}
/** Successful reviews (Good or Easy) of the topic's cards. */
export const goodReviews=(topicId:string,events:StudyEvent[])=>
  live(events).filter(e=>e.kind==='review'&&e.topicId===topicId&&Number(e.data.grade)>=3).length
/** The status the automatic rules would give a topic. */
export function autoStatus(topic:Topic,events:StudyEvent[],cards:ReviewCard[],at:number):Status{
  const mine=live(events).filter(e=>e.topicId===topic.id)
  if(!mine.length)return topic.status
  const m=mastery(topic.id,events,cards,at)
  if(m>=0.85&&goodReviews(topic.id,events)>=2)return 'mastered'
  const p=practice(topic.id,events)
  if((p!==null&&p>=0.6)||goodReviews(topic.id,events)>=1)return 'revising'
  return 'learning'
}
const WEIGHT:Record<Status,number>={todo:0,learning:0.35,revising:0.7,mastered:1}
/** Goal completion: topic minutes weighted by status (or mastery, whichever is higher). */
export function goalProgress(topics:Topic[],events:StudyEvent[],cards:ReviewCard[],at:number){
  const plan=topics.filter(t=>t.parentId)
  const total=plan.reduce((s,t)=>s+Math.max(1,t.minutes),0)
  if(!total)return 0
  return plan.reduce((s,t)=>s+Math.max(1,t.minutes)*Math.max(WEIGHT[t.status],mastery(t.id,events,cards,at)),0)/total
}

export function minutesByDay(events:StudyEvent[]){
  const days=new Map<string,number>()
  for(const e of live(events))if(TIMED.has(e.kind)&&e.minutes>0)days.set(e.day,(days.get(e.day)??0)+e.minutes)
  return days
}
export function minutesByTopic(events:StudyEvent[]){
  const topics=new Map<string,number>()
  for(const e of live(events))if(TIMED.has(e.kind)&&e.minutes>0)topics.set(e.topicId,(topics.get(e.topicId)??0)+e.minutes)
  return topics
}
const ACTIVE=new Set(['task.done','review','quiz','cases.run'])
/** Days that count for the streak: 10+ minutes of study, or a finished task, review, quiz or test run. */
export function activeDays(events:StudyEvent[]){
  const days=new Set<string>()
  for(const [day,minutes] of minutesByDay(events))if(minutes>=10)days.add(day)
  for(const e of live(events))if(ACTIVE.has(e.kind))days.add(e.day)
  return days
}
/** Consecutive active days ending today (or yesterday, while today is still open). */
export function streak(events:StudyEvent[],today:string){
  const days=activeDays(events)
  let day=days.has(today)?today:addDays(today,-1)
  let count=0
  while(days.has(day)){count++;day=addDays(day,-1)}
  return count
}

export interface Track {planned:number;done:number;behindDays:number;state:'none'|'on-track'|'behind'|'ahead'}
/** Compare tasks planned up to today with tasks done; behind = past days that still have open tasks. */
export function onTrack(tasks:Task[],today:string):Track{
  const due=tasks.filter(t=>t.day<=today&&t.kind!=='revise')
  const done=due.filter(t=>t.done).length
  const behindDays=new Set(due.filter(t=>!t.done&&t.day<today).map(t=>t.day)).size
  const early=tasks.some(t=>t.day>today&&t.done&&t.kind!=='revise')
  const state=!tasks.length?'none':behindDays?'behind':early?'ahead':'on-track'
  return {planned:due.length,done,behindDays,state}
}
export function daysLeft(deadline:string,today:string){return deadline?daysBetween(today,deadline):null}

export interface Weak {topic:Topic;mastery:number;overdue:number}
/** Studied topics that need attention: low mastery or overdue revisions, weakest first. */
export function weakTopics(topics:Topic[],events:StudyEvent[],cards:ReviewCard[],at:number,today:string,limit=5):Weak[]{
  const studied=new Set(live(events).map(e=>e.topicId))
  return topics.filter(t=>t.parentId&&studied.has(t.id)&&t.status!=='mastered').map(topic=>({topic,
    mastery:mastery(topic.id,events,cards,at),
    overdue:cards.filter(c=>c.topicId===topic.id&&!c.suspended&&c.due<=endOfDay(addDays(today,-1))).length}))
    .filter(w=>w.mastery<0.5||w.overdue>0).sort((a,b)=>b.overdue-a.overdue||a.mastery-b.mastery).slice(0,limit)
}

/** Minutes a revision item usually takes. */
export const CARD_MINUTES={topic:4,flashcard:1,sandbox:8} as const
/** Today's revision queue: due cards, most overdue first, within the daily minutes (at least one card). */
export function dueQueue(cards:ReviewCard[],today:string,limitMinutes:number){
  const due=cards.filter(c=>!c.suspended&&c.due<=endOfDay(today)).sort((a,b)=>a.due-b.due)
  const queue:ReviewCard[]=[]
  let used=0
  for(const c of due){
    if(queue.length&&used+CARD_MINUTES[c.kind]>limitMinutes)break
    queue.push(c);used+=CARD_MINUTES[c.kind]
  }
  return {queue,due:due.length,minutes:used}
}
