/**
 * The side panel's link to the study store: chat activity becomes log entries and automatic
 * rules run. Failures are logged to the console and never interrupt the chat.
 */
import {db} from './db'
import {addTime,record,retagChat} from './log'
import {addFlashcards,completeTasks,keepSandbox,onActivity,resolveTopic} from './rules'
import type {TopicSignal} from './rules'
import type {Card,Chat,Run,Turn} from '../store'

// Log writes run one after another, in the order the chat produced them (a topic signal must
// find the question it belongs to).
let tail:Promise<unknown>=Promise.resolve()
function safely<T>(label:string,work:()=>Promise<T>):Promise<T|undefined>{
  const run=tail.then(work).catch(error=>{console.error('CodePilot study log ('+label+'):',error);return undefined})
  tail=run
  return run
}
async function where(chat:Chat){
  const topic=chat.topicId?await db.topics.get(chat.topicId):undefined
  return {topicId:topic?.id??'',goalId:topic?.goalId??''}
}

export const asked=(chat:Chat,turn:Turn)=>safely('asked',async()=>{
  const {topicId,goalId}=await where(chat)
  await record({kind:'chat.asked',topicId,goalId,chatId:chat.id,text:turn.question.slice(0,200),
    data:{turnId:turn.id,image:!!turn.image,excerpt:!!turn.context}})
  await onActivity(topicId)
})

export interface StudySignal {topic?:TopicSignal;flashcards?:{front:string;back:string}[]}
/**
 * The AI named the topic of a turn (and maybe flashcards). Returns the chat's topic afterwards:
 * the named topic, unless the learner fixed the chat's topic themselves.
 */
export const signal=(chat:Chat,turnId:string,payload:StudySignal)=>safely('signal',async()=>{
  const named=payload.topic?await resolveTopic(payload.topic):null
  const topicId=chat.topicLocked&&chat.topicId?chat.topicId:named?.id??chat.topicId??''
  if(!topicId)return chat.topicId
  const topic=await db.topics.get(topicId)
  if(!topic)return chat.topicId
  await db.events.where('chatId').equals(chat.id)
    .filter(e=>e.data.turnId===turnId&&!e.changes?.length).modify({topicId,goalId:topic.goalId})
  if(payload.flashcards?.length)await addFlashcards(topicId,payload.flashcards)
  await onActivity(topicId)
  return topicId
})

export const answered=(chat:Chat,turn:Turn)=>safely('answered',async()=>{
  const {topicId,goalId}=await where(chat)
  // A plain-text preview: Markdown marks, maths delimiters and diagram code are dropped.
  const preview=(turn.answer||turn.explanation).replace(/```[\s\S]*?```/g,' ').replace(/[#*`>_$|]+/g,' ').replace(/\s+/g,' ').trim()
  await record({kind:'chat.answered',topicId,goalId,chatId:chat.id,text:preview.slice(0,160),
    data:{turnId:turn.id,error:!!turn.error}})
})

export const ran=(chat:Chat,card:Card,run:Run)=>safely('run',async()=>{
  const {topicId,goalId}=await where(chat)
  await record({kind:'run',topicId,goalId,chatId:chat.id,text:`Ran ${card.title||'solution.py'} (revision ${run.revision}): ${run.status}`,
    data:{status:run.status,revision:run.revision,cardId:card.id}})
  await onActivity(topicId)
})

/** Run all cases: logged with its score; a full pass keeps the sandbox and can tick practice tasks. */
export const casesRan=(chat:Chat,card:Card,run:Run)=>safely('cases',async()=>{
  const cases=run.cases??[]
  const judged=cases.filter(c=>c.passed!==null).length
  const passed=cases.filter(c=>c.passed).length
  const {topicId,goalId}=await where(chat)
  await record({kind:'cases.run',topicId,goalId,chatId:chat.id,
    text:`${card.title||'solution.py'}: ${judged?`${passed} of ${judged} cases passed`:`${cases.length} cases ran`}`,
    data:{passed,judged,total:cases.length,status:run.status,cardId:card.id}})
  if(topicId&&judged&&passed===judged&&run.status==='completed')
    await keepSandbox(topicId,{title:card.title??'',source:run.source,stdin:card.stdin,tests:card.tests??[],chatId:chat.id,passed,total:cases.length})
  await onActivity(topicId)
  await completeTasks(topicId)
})

/** Active minutes in the panel count toward the chat's topic. */
export const studied=(chat:Chat,minutes:number)=>safely('time',async()=>{
  const {topicId,goalId}=await where(chat)
  await addTime(topicId,goalId,minutes,chat.id)
  await completeTasks(topicId)
})

/** The learner picked the chat's topic: it sticks, and the chat's entries move to it. */
export const retag=(chat:Chat,topicId:string)=>safely('retag',async()=>{
  const topic=topicId?await db.topics.get(topicId):undefined
  await retagChat(chat.id,topic?.id??'',topic?.goalId??'')
  if(topic)await onActivity(topic.id)
})
