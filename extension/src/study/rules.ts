/**
 * Automatic rules ("fully automatic, always editable"). Each rule records what it changed in the
 * log with a snapshot of the rows, so the learner can undo any of them from the Log page.
 */
import {db,getSettings,newId,now,setSettings,snapshot} from './db'
import {addDays,dayKey,endOfDay,startOfDay} from './dates'
import {review} from './fsrs'
import type {Grade} from './fsrs'
import {record,remove} from './log'
import {CARD_MINUTES,TIMED,autoStatus} from './progress'
import {STATUS_LABEL,makeCard,makeGoal,makeTopic} from './records'
import {shiftUnfinished} from './schedule'
import type {Change,Goal,LibraryItem,ReviewCard,Status,Task,Topic} from './types'
import type {Case} from '../store'

export const norm=(text:string)=>text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
const RANK:Record<Status,number>={todo:0,learning:1,revising:2,mastered:3}
const tomorrow=()=>startOfDay(addDays(dayKey(),1))

/** The goal new topics belong to: the active goal, else the latest one, else "Everyday learning". */
export async function homeGoal():Promise<Goal>{
  const settings=await getSettings()
  const active=settings.activeGoal?await db.goals.get(settings.activeGoal):undefined
  if(active&&!active.archived)return active
  const latest=(await db.goals.toArray()).filter(g=>!g.archived).sort((a,b)=>b.updated-a.updated)[0]
  if(latest){await setSettings({activeGoal:latest.id});return latest}
  const goal=makeGoal({title:'Everyday learning',emoji:'📚',studyDays:[0,1,2,3,4,5,6],
    summary:'Topics from your chats collect here. Plan a goal to get a full roadmap.'})
  await db.goals.add(goal)
  await setSettings({activeGoal:goal.id})
  await record({kind:'plan.created',goalId:goal.id,text:'Created "Everyday learning" for topics from your chats',
    changes:[{table:'goals',id:goal.id,before:null}]})
  return goal
}

export interface TopicSignal {id?:string;name?:string;subject?:string}
/** The topic a chat is about: the plan's topic the AI named, a topic with the same name, or a new one. */
export async function resolveTopic(signal:TopicSignal):Promise<Topic|null>{
  const id=(signal.id??'').trim()
  if(id){const known=await db.topics.get(id);if(known?.parentId)return known}
  const name=(signal.name??'').trim().slice(0,80)
  if(!name)return null
  const key=norm(name)
  const goal=await homeGoal()
  const topics=(await db.topics.toArray()).filter(t=>t.parentId)
  const same=topics.find(t=>t.goalId===goal.id&&norm(t.title)===key)??topics.find(t=>norm(t.title)===key)
  if(same)return same
  const changes:Change[]=[]
  let inbox=(await db.topics.where('goalId').equals(goal.id).toArray()).find(t=>t.inbox)
  if(!inbox){
    inbox=makeTopic(goal.id,'','From your chats',{inbox:true,order:9999,why:'Topics your chats covered that are not in the plan yet.'})
    await db.topics.add(inbox);changes.push({table:'topics',id:inbox.id,before:null})
  }
  const order=await db.topics.where('parentId').equals(inbox.id).count()
  const subject=(signal.subject??'').trim().slice(0,60)
  const topic=makeTopic(goal.id,inbox.id,name,{order,why:subject?`From a ${subject} chat`:'From a chat'})
  await db.topics.add(topic);changes.push({table:'topics',id:topic.id,before:null})
  await record({kind:'topic.created',topicId:topic.id,goalId:goal.id,text:`New topic from a chat: ${topic.title}`,changes})
  return topic
}

/** Activity on a topic: give it a revision card (first one due tomorrow) and update its status. */
export async function onActivity(topicId:string){
  if(!topicId)return
  await ensureTopicCard(topicId)
  await refreshStatus(topicId)
}
export async function ensureTopicCard(topicId:string){
  const topic=await db.topics.get(topicId)
  if(!topic?.parentId)return
  if(await db.cards.where('topicId').equals(topicId).filter(c=>c.kind==='topic').count())return
  const card=makeCard(topic,'topic',topic.title,topic.why,tomorrow())
  await db.cards.add(card)
  await record({kind:'cards.added',topicId,goalId:topic.goalId,text:`Revision of ${topic.title} scheduled for tomorrow`,
    data:{count:1},changes:[{table:'cards',id:card.id,before:null}]})
}

/** Move the topic forward (never back) to the status its evidence supports, unless the learner chose one. */
export async function refreshStatus(topicId:string){
  const topic=await db.topics.get(topicId)
  if(!topic?.parentId||topic.statusLocked)return
  const [events,cards]=await Promise.all([db.events.where('topicId').equals(topicId).toArray(),db.cards.where('topicId').equals(topicId).toArray()])
  const next=autoStatus(topic,events,cards,now())
  if(RANK[next]<=RANK[topic.status])return
  const change=await snapshot('topics',topicId)
  await db.topics.update(topicId,{status:next,updated:now()})
  await record({kind:'topic.status',topicId,goalId:topic.goalId,text:`${topic.title}: ${STATUS_LABEL[topic.status]} → ${STATUS_LABEL[next]}`,
    data:{from:topic.status,to:next},changes:[change]})
}
/** The learner's choice of status sticks: automatic rules stop changing that topic. */
export async function setStatus(topicId:string,status:Status){
  const topic=await db.topics.get(topicId)
  if(!topic||(topic.status===status&&topic.statusLocked))return
  const change=await snapshot('topics',topicId)
  await db.topics.update(topicId,{status,statusLocked:true,updated:now()})
  return record({kind:'topic.status',topicId,goalId:topic.goalId,auto:false,text:`${topic.title}: set to ${STATUS_LABEL[status]}`,
    data:{from:topic.status,to:status},changes:[change]})
}

export async function finishTask(task:Task,auto:boolean){
  const change=await snapshot('tasks',task.id)
  await db.tasks.update(task.id,{done:true,doneAt:now(),updated:now()})
  await record({kind:'task.done',topicId:task.topicId,goalId:task.goalId,auto,text:`Done: ${task.title}`,data:{taskId:task.id},changes:[change]})
}
/** Tick or untick a task; unticking undoes the matching "done" entry so streaks stay honest. */
export async function toggleTask(task:Task){
  if(!task.done)return finishTask(task,false)
  const entry=(await db.events.where('kind').equals('task.done').toArray())
    .filter(e=>!e.deleted&&e.data.taskId===task.id).sort((a,b)=>b.ts-a.ts)[0]
  if(entry)await remove(entry.id)
  else await db.tasks.update(task.id,{done:false,updated:now()})
}

/** Tick today's tasks the activity has covered: learn = 80% of the minutes, practice = all cases passed. */
export async function completeTasks(topicId:string){
  if(!topicId)return
  const today=dayKey()
  const open=(await db.tasks.where('day').equals(today).toArray()).filter(t=>t.topicId===topicId&&!t.done)
  if(!open.length)return
  const events=(await db.events.where('day').equals(today).toArray()).filter(e=>!e.deleted&&e.topicId===topicId)
  const minutes=events.filter(e=>TIMED.has(e.kind)).reduce((s,e)=>s+e.minutes,0)
  const passed=events.some(e=>e.kind==='cases.run'&&Number(e.data.judged)>0&&e.data.passed===e.data.judged)
  for(const t of open){
    const covered=t.kind==='practice'||t.kind==='project'?passed:t.kind==='learn'?minutes>=0.8*t.minutes:false
    if(covered)await finishTask(t,true)
  }
}
/** Today's revision blocks are done once nothing is due today. */
export async function completeRevisionTasks(){
  const today=dayKey()
  const due=await db.cards.where('due').belowOrEqual(endOfDay(today)).filter(c=>!c.suspended).count()
  if(due)return
  for(const t of (await db.tasks.where('day').equals(today).toArray()).filter(t=>t.kind==='revise'&&!t.done))await finishTask(t,true)
}

export interface SandboxRun {title:string;source:string;stdin:string;tests:Case[];chatId?:string;passed:number;total:number}
/** A fully passing Run all cases is kept in the Library (best 3 per topic) with a revision card in 2 days. */
export async function keepSandbox(topicId:string,run:SandboxRun):Promise<LibraryItem|null>{
  const topic=await db.topics.get(topicId)
  if(!topic?.parentId||!run.source.trim())return null
  const kept=(await db.library.where('topicId').equals(topicId).toArray()).sort((a,b)=>a.updated-b.updated)
  const same=kept.find(item=>item.source.trim()===run.source.trim())
  if(same){await db.library.update(same.id,{passed:run.passed,total:run.total,updated:now()});return same}
  const changes:Change[]=[]
  if(kept.length>=3){
    const oldest=kept[0]
    changes.push(await snapshot('library',oldest.id))
    await db.library.delete(oldest.id)
    for(const c of await db.cards.where('libraryId').equals(oldest.id).toArray()){changes.push(await snapshot('cards',c.id));await db.cards.delete(c.id)}
  }
  const stamp=now()
  const item:LibraryItem={id:newId(),topicId,goalId:topic.goalId,...(run.chatId?{chatId:run.chatId}:{}),title:(run.title||topic.title).slice(0,80),
    source:run.source,stdin:run.stdin,tests:run.tests.slice(0,8),passed:run.passed,total:run.total,created:stamp,updated:stamp}
  await db.library.add(item);changes.push({table:'library',id:item.id,before:null})
  const card=makeCard(topic,'sandbox',item.title,'Redo this program and pass its test cases.',startOfDay(addDays(dayKey(),2)),item.id)
  await db.cards.add(card);changes.push({table:'cards',id:card.id,before:null})
  await record({kind:'library.saved',topicId,goalId:topic.goalId,chatId:run.chatId,text:`Saved to Library: ${item.title} (${run.passed}/${run.total} cases)`,changes})
  return item
}

/** Flashcards from an answer, skipping fronts the topic already has; first review tomorrow. */
export async function addFlashcards(topicId:string,cards:{front:string;back:string}[]){
  const topic=await db.topics.get(topicId)
  if(!topic?.parentId||!cards.length)return 0
  const known=new Set((await db.cards.where('topicId').equals(topicId).toArray()).map(c=>norm(c.front)))
  const changes:Change[]=[]
  for(const fc of cards.slice(0,3)){
    const front=fc.front.trim(),back=fc.back.trim()
    if(!front||!back||known.has(norm(front)))continue
    known.add(norm(front))
    const card=makeCard(topic,'flashcard',front,back,tomorrow())
    await db.cards.add(card);changes.push({table:'cards',id:card.id,before:null})
  }
  if(changes.length)await record({kind:'cards.added',topicId,goalId:topic.goalId,text:`${changes.length} flashcard${changes.length>1?'s':''} for ${topic.title}`,
    data:{count:changes.length},changes})
  return changes.length
}

/** Rate a revision item, reschedule it, and let progress and revision tasks follow. */
export async function reviewCard(card:ReviewCard,grade:Grade,extra:{score?:number;auto?:boolean}={}){
  const change=await snapshot('cards',card.id)
  const next=review(card,grade)
  await db.cards.update(card.id,{...next,updated:now()})
  const event=await record({kind:'review',topicId:card.topicId,goalId:card.goalId,auto:extra.auto??false,minutes:CARD_MINUTES[card.kind],
    text:`Revised ${card.kind==='flashcard'?'flashcard':card.kind}: ${card.front}`.slice(0,200),
    data:{grade,cardId:card.id,kind:card.kind,next:next.due,...(extra.score!==undefined?{score:extra.score}:{})},changes:[change]})
  await refreshStatus(card.topicId)
  await completeRevisionTasks()
  return event
}

/** Each new day, move unfinished tasks forward (once a day; switch off in Settings). */
export async function replanIfNeeded(force=false){
  const settings=await getSettings()
  const today=dayKey()
  if(!force&&(!settings.autoReplan||settings.lastReplan===today))return 0
  await setSettings({lastReplan:today})
  let moved=0
  for(const goal of (await db.goals.toArray()).filter(g=>!g.archived)){
    const tasks=await db.tasks.where('goalId').equals(goal.id).toArray()
    const {moves,drop}=shiftUnfinished(tasks,today,goal.hoursPerDay,goal.studyDays)
    if(!moves.length&&!drop.length)continue
    const changes:Change[]=[]
    for(const m of moves){changes.push(await snapshot('tasks',m.id));await db.tasks.update(m.id,{day:m.to,updated:now()})}
    for(const id of drop){changes.push(await snapshot('tasks',id));await db.tasks.delete(id)}
    await record({kind:'plan.shifted',goalId:goal.id,text:moves.length?`Moved ${moves.length} unfinished task${moves.length>1?'s':''} forward`:'Cleared past revision blocks',
      data:{moved:moves.length,dropped:drop.length},changes})
    moved+=moves.length
  }
  return moved
}
