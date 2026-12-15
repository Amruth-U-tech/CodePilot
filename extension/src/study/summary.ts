/**
 * The short plan summary every chat message carries (when "Share my plan with the tutor" is on),
 * so any chat knows the goal, today's work, weak topics, due revisions and the topic list.
 */
import {db,getSettings} from './db'
import {dayKey,daysBetween,endOfDay} from './dates'
import {weakTopics} from './progress'
import type {Goal,ReviewCard,StudyEvent,Task,Topic} from './types'

export interface PlanSummary {
  goal:string;deadline:string;days_left:number
  today:string[];current_topic:string;weak:string[];due:string[]
  topics:{id:string;title:string}[]
}
/** Limits shared with contracts/events.v1.json (turn.submit.plan). */
export const LIMITS={text:80,item:120,today:8,weak:5,due:5,topics:60} as const
const clip=(s:string,n:number)=>s.length>n?s.slice(0,n-1)+'…':s

export interface SummaryInput {goal:Goal;topics:Topic[];tasks:Task[];events:StudyEvent[];cards:ReviewCard[];currentTopicId:string;today:string;at:number}
export function summarize({goal,topics,tasks,events,cards,currentTopicId,today,at}:SummaryInput):PlanSummary{
  const byId=new Map(topics.map(t=>[t.id,t]))
  const plan=topics.filter(t=>t.parentId&&t.goalId===goal.id)
  const modules=new Map(topics.filter(t=>!t.parentId).map(m=>[m.id,m.order]))
  const ordered=[...plan].sort((a,b)=>(a.status==='mastered'?1:0)-(b.status==='mastered'?1:0)
    ||(modules.get(a.parentId)??0)-(modules.get(b.parentId)??0)||a.order-b.order)
  const current=byId.get(currentTopicId)
  const list=ordered.slice(0,LIMITS.topics)
  if(current?.parentId&&!list.some(t=>t.id===current.id))list[Math.min(list.length,LIMITS.topics-1)]=current
  const dueCards=cards.filter(c=>!c.suspended&&c.due<=endOfDay(today)).sort((a,b)=>a.due-b.due)
  return {
    goal:clip(goal.title,LIMITS.text),deadline:goal.deadline,days_left:goal.deadline?daysBetween(today,goal.deadline):-1,
    today:tasks.filter(t=>t.day===today&&!t.done&&t.goalId===goal.id).sort((a,b)=>a.order-b.order).slice(0,LIMITS.today)
      .map(t=>clip(`${t.title} (${t.minutes} min)`,LIMITS.item)),
    current_topic:current?clip(current.title,LIMITS.text):'',
    weak:weakTopics(plan,events,cards,at,today,LIMITS.weak).map(w=>clip(w.topic.title,LIMITS.text)),
    due:[...new Set(dueCards.map(c=>clip(c.kind==='flashcard'?c.front:byId.get(c.topicId)?.title??c.front,LIMITS.item)))].slice(0,LIMITS.due),
    topics:list.map(t=>({id:t.id,title:clip(t.title,LIMITS.text)})),
  }
}

/** The summary for the active goal, or null when there is no goal or sharing is off. */
export async function loadSummary(currentTopicId=''):Promise<PlanSummary|null>{
  const settings=await getSettings()
  if(!settings.sharePlan)return null
  const goal=settings.activeGoal?await db.goals.get(settings.activeGoal):undefined
  if(!goal||goal.archived)return null
  const today=dayKey()
  const [topics,tasks,events,cards]=await Promise.all([
    db.topics.toArray(),db.tasks.where('day').equals(today).toArray(),
    db.events.where('goalId').equals(goal.id).toArray(),db.cards.where('goalId').equals(goal.id).toArray()])
  return summarize({goal,topics,tasks,events,cards,currentTopicId,today,at:Date.now()})
}
