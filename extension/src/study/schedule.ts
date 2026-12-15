/**
 * Turns a roadmap into dated tasks, and moves unfinished tasks forward. Pure functions: the
 * planner saves the result. Each study day holds hoursPerDay; a share of it is kept for revision,
 * and the last study days before a deadline are kept for mock tests and review.
 */
import {addDays,weekday} from './dates'
import type {Task,TaskKind,Topic} from './types'

export interface ScheduleInput {
  goalId:string
  /** Topics (not modules) in study order. */
  topics:Pick<Topic,'id'|'title'|'minutes'|'kind'>[]
  start:string;deadline:string
  hoursPerDay:number;studyDays:number[]
  revisionShare?:number
}
export interface ScheduleResult {tasks:Task[];overflowMinutes:number;end:string}

const MIN_BLOCK=15
const capacityOf=(hoursPerDay:number)=>Math.max(15,Math.round(hoursPerDay*60))
function studyDaysFrom(start:string,days:number[],limit:number){
  const open=days.length?days:[0,1,2,3,4,5,6]
  const out:string[]=[]
  for(let d=start;out.length<limit&&out.length<5000;d=addDays(d,1))if(open.includes(weekday(d)))out.push(d)
  return out
}
function task(goalId:string,topicId:string,day:string,title:string,kind:TaskKind,minutes:number,order:number,stamp:number):Task{
  return {id:'',goalId,topicId,day,title,kind,minutes:Math.round(minutes),done:false,origin:'auto',order,created:stamp,updated:stamp}
}

export function buildSchedule(input:ScheduleInput,makeId:()=>string,stamp=Date.now()):ScheduleResult{
  const capacity=capacityOf(input.hoursPerDay)
  const share=input.revisionShare??0.2
  // Revision never squeezes out a study block on short days.
  const revision=Math.max(0,Math.min(Math.max(10,Math.round(capacity*share)),capacity-MIN_BLOCK))
  const need=input.topics.reduce((s,t)=>s+Math.max(MIN_BLOCK,t.minutes),0)
  const open=input.studyDays.length?input.studyDays:[0,1,2,3,4,5,6]
  // Study days available before the deadline (or enough for the whole plan when open-ended).
  const before=input.deadline&&input.deadline>=input.start
    ?studyDaysFrom(input.start,open,5000).filter(d=>d<=input.deadline):[]
  const buffer=before.length>=10?2:before.length>=5?1:0
  const learning=input.deadline?before.slice(0,before.length-buffer):[]
  const estimate=Math.ceil(need/Math.max(MIN_BLOCK,capacity-revision))+2
  const days=[...learning]
  // Past the deadline (or open-ended): keep placing so nothing is lost; overflow is reported.
  for(const d of studyDaysFrom(days.length?addDays(days.at(-1)!,1):input.start,open,estimate+5)){
    if(input.deadline&&d<=input.deadline&&!learning.includes(d))continue
    days.push(d)
  }
  const tasks:Task[]=[]
  const used=new Map<string,number>()
  let index=0,overflow=0
  // Minutes placed after the last learning day do not fit before the deadline.
  const lastLearningDay=learning.at(-1)??''
  const late=(day:string)=>!!input.deadline&&(!lastLearningDay||day>lastLearningDay)
  for(const topic of input.topics){
    let remaining=Math.max(MIN_BLOCK,Math.round(topic.minutes))
    const parts:Task[]=[]
    while(remaining>0&&index<days.length){
      const day=days[index]
      const room=capacity-revision-(used.get(day)??0)
      if(room<MIN_BLOCK){index++;continue}
      const take=Math.min(room,remaining)
      const kind:TaskKind=topic.kind==='practice'?'practice':topic.kind==='project'?'project':'learn'
      parts.push(task(input.goalId,topic.id,day,topic.title,kind,take,parts.length,stamp))
      used.set(day,(used.get(day)??0)+take)
      if(late(day))overflow+=take
      remaining-=take
    }
    if(parts.length>1)parts.forEach((p,i)=>{p.title=`${topic.title} (part ${i+1} of ${parts.length})`})
    tasks.push(...parts)
  }
  const studied=[...new Set(tasks.map(t=>t.day))].sort()
  // A daily revision block from the second study day on, and mock tests in the buffer days.
  if(revision)for(const day of studied.slice(1))tasks.push(task(input.goalId,'',day,'Revision: due cards',
    'revise',revision,99,stamp))
  for(const day of before.slice(before.length-buffer))tasks.push(task(input.goalId,'',day,'Mock test and review weak topics',
    'quiz',capacity,0,stamp))
  for(const t of tasks)t.id=makeId()
  const end=tasks.map(t=>t.day).sort().at(-1)??input.start
  return {tasks,overflowMinutes:overflow,end}
}

export interface Move {id:string;from:string;to:string}
/**
 * Move unfinished tasks from past days to the next study days with room, keeping their order.
 * Past revision blocks are dropped (today's queue already holds what is due).
 */
export function shiftUnfinished(tasks:Task[],today:string,hoursPerDay:number,studyDays:number[]){
  const capacity=capacityOf(hoursPerDay)
  const open=studyDays.length?studyDays:[0,1,2,3,4,5,6]
  const late=tasks.filter(t=>!t.done&&t.day<today).sort((a,b)=>a.day.localeCompare(b.day)||a.order-b.order)
  const drop=late.filter(t=>t.kind==='revise').map(t=>t.id)
  const load=new Map<string,number>()
  for(const t of tasks)if(!t.done&&t.day>=today)load.set(t.day,(load.get(t.day)??0)+t.minutes)
  const moves:Move[]=[]
  let day=today
  for(const t of late.filter(t=>t.kind!=='revise')){
    for(let guard=0;guard<400;guard++){
      const used=load.get(day)??0
      if(open.includes(weekday(day))&&(used===0||used+t.minutes<=capacity))break
      day=addDays(day,1)
    }
    moves.push({id:t.id,from:t.day,to:day})
    load.set(day,(load.get(day)??0)+t.minutes)
  }
  return {moves,drop}
}
