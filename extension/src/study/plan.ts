/** Goals and roadmaps: create a goal from an AI (or empty) roadmap, reschedule it, archive or delete it. */
import {db,newId,now,setSettings,snapshot} from './db'
import {dayKey} from './dates'
import {record} from './log'
import {makeGoal,makeTopic} from './records'
import {buildSchedule} from './schedule'
import type {Change,Goal,Level,Topic,TopicKind} from './types'

export interface DraftTopic {title:string;minutes:number;why:string;kind:TopicKind}
export interface DraftModule {title:string;topics:DraftTopic[]}
/** The roadmap shape returned by POST /plan (and edited in the wizard before saving). */
export interface Roadmap {title:string;summary:string;tips:string[];modules:DraftModule[]}
export interface GoalForm {title:string;emoji:string;color:string;deadline:string;hoursPerDay:number;studyDays:number[];level:Level}

/** Save a goal, its modules and topics, and fill the calendar. Returns the goal and minutes that overflow the deadline. */
export async function createGoal(form:GoalForm,roadmap:Roadmap){
  const goal=makeGoal({...form,summary:roadmap.summary.slice(0,2000),tips:roadmap.tips.slice(0,5)})
  const changes:Change[]=[{table:'goals',id:goal.id,before:null}]
  const ordered:{id:string;title:string;minutes:number;kind:TopicKind}[]=[]
  const rows:Topic[]=[]
  for(const [m,mod] of roadmap.modules.entries()){
    const module=makeTopic(goal.id,'',mod.title,{order:m,minutes:0})
    rows.push(module)
    for(const [t,topic] of mod.topics.entries()){
      const row=makeTopic(goal.id,module.id,topic.title,{order:t,minutes:Math.max(15,Math.round(topic.minutes)),why:topic.why.slice(0,300),kind:topic.kind})
      rows.push(row);ordered.push(row)
    }
    module.minutes=mod.topics.reduce((s,t)=>s+t.minutes,0)
  }
  const plan=buildSchedule({goalId:goal.id,topics:ordered,start:dayKey(),deadline:goal.deadline,hoursPerDay:goal.hoursPerDay,studyDays:goal.studyDays},newId)
  await db.transaction('rw',[db.goals,db.topics,db.tasks],async()=>{
    await db.goals.add(goal)
    await db.topics.bulkAdd(rows)
    await db.tasks.bulkAdd(plan.tasks)
  })
  for(const r of rows)changes.push({table:'topics',id:r.id,before:null})
  for(const t of plan.tasks)changes.push({table:'tasks',id:t.id,before:null})
  await setSettings({activeGoal:goal.id})
  await record({kind:'plan.created',goalId:goal.id,auto:false,text:`Planned "${goal.title}": ${ordered.length} topics, ${plan.tasks.length} tasks`,
    data:{topics:ordered.length,tasks:plan.tasks.length,overflow:plan.overflowMinutes},changes})
  return {goal,overflowMinutes:plan.overflowMinutes,end:plan.end}
}

/**
 * Rebuild the calendar from today for topics not yet mastered, keeping finished and learner-made
 * tasks. Minutes already studied on a topic are taken off its plan.
 */
export async function rescheduleGoal(goalId:string){
  const goal=await db.goals.get(goalId)
  if(!goal)return null
  const today=dayKey()
  const tasks=await db.tasks.where('goalId').equals(goalId).toArray()
  const topics=(await db.topics.where('goalId').equals(goalId).toArray())
  const modules=new Map(topics.filter(t=>!t.parentId).map(m=>[m.id,m.order]))
  const studied=new Map<string,number>()
  for(const e of await db.events.where('goalId').equals(goalId).toArray())
    if(!e.deleted&&['time','focus','note'].includes(e.kind))studied.set(e.topicId,(studied.get(e.topicId)??0)+e.minutes)
  const remaining=topics.filter(t=>t.parentId&&t.status!=='mastered'&&t.status!=='revising')
    .sort((a,b)=>(modules.get(a.parentId)??0)-(modules.get(b.parentId)??0)||a.order-b.order)
    .map(t=>({id:t.id,title:t.title,kind:t.kind,minutes:Math.max(15,t.minutes-(studied.get(t.id)??0))}))
  // Unfinished planner-made tasks are rebuilt; finished ones and the learner's own tasks stay.
  const replace=tasks.filter(t=>!t.done&&t.origin==='auto')
  const plan=buildSchedule({goalId,topics:remaining,start:today,deadline:goal.deadline,hoursPerDay:goal.hoursPerDay,studyDays:goal.studyDays},newId)
  const changes:Change[]=[]
  for(const t of replace){changes.push(await snapshot('tasks',t.id))}
  await db.transaction('rw',db.tasks,async()=>{
    await db.tasks.bulkDelete(replace.map(t=>t.id))
    await db.tasks.bulkAdd(plan.tasks)
  })
  for(const t of plan.tasks)changes.push({table:'tasks',id:t.id,before:null})
  const entry=await record({kind:'plan.shifted',goalId,auto:false,text:`Re-planned "${goal.title}" from today: ${plan.tasks.length} tasks`,
    data:{tasks:plan.tasks.length,overflow:plan.overflowMinutes},changes})
  return {...plan,eventId:entry.id}
}

export async function updateGoal(goalId:string,patch:Partial<Goal>){
  await db.goals.update(goalId,{...patch,updated:now()})
}
/** Delete a goal and everything planned under it (its log entries stay, without the goal). */
export async function deleteGoal(goalId:string){
  await db.transaction('rw',[db.goals,db.topics,db.tasks,db.cards,db.library,db.sources,db.chunks,db.meta],async()=>{
    const topicIds=(await db.topics.where('goalId').equals(goalId).primaryKeys()) as string[]
    await db.chunks.where('topicId').anyOf(topicIds).delete()
    await db.sources.where('goalId').equals(goalId).delete()
    await db.library.where('goalId').equals(goalId).delete()
    await db.cards.where('goalId').equals(goalId).delete()
    await db.tasks.where('goalId').equals(goalId).delete()
    await db.topics.where('goalId').equals(goalId).delete()
    await db.goals.delete(goalId)
    const settings=await db.meta.get('settings')
    const value=settings?.value as {activeGoal?:string}|undefined
    if(value?.activeGoal===goalId)await db.meta.put({key:'settings',value:{...value,activeGoal:''}})
  })
}
