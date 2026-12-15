/**
 * The study log. Activity (questions, runs, minutes, quizzes) is recorded as events; automatic
 * actions are events that carry the rows they changed, so any of them can be undone.
 */
import {db,newId,now,revert} from './db'
import {dayKey} from './dates'
import type {Change,EventKind,StudyEvent} from './types'

export interface NewEvent {
  kind:EventKind;topicId?:string;goalId?:string;chatId?:string
  minutes?:number;text?:string;data?:Record<string,unknown>
  auto?:boolean;changes?:Change[];ts?:number
}
export async function record(e:NewEvent):Promise<StudyEvent>{
  const ts=e.ts??now()
  const event:StudyEvent={id:newId(),ts,day:dayKey(ts),kind:e.kind,topicId:e.topicId??'',goalId:e.goalId??'',
    ...(e.chatId?{chatId:e.chatId}:{}),minutes:Math.max(0,e.minutes??0),text:(e.text??'').slice(0,500),data:e.data??{},
    auto:e.auto??true,...(e.changes?.length?{changes:e.changes}:{})}
  await db.events.add(event)
  return event
}

/** Undo an automatic action (restore the rows it changed) or hide an activity entry. */
export async function remove(id:string){
  const event=await db.events.get(id)
  if(!event||event.deleted)return
  if(event.changes?.length)await revert(event.changes)
  await db.events.update(id,{deleted:true})
}
/** Bring back a hidden activity entry (undo of remove for entries without changes). */
export async function restore(id:string){
  const event=await db.events.get(id)
  if(event&&!event.changes?.length)await db.events.update(id,{deleted:false})
}
/** Activity entries can be edited and restored; automatic actions can only be undone. */
export const isActivity=(e:StudyEvent)=>!e.changes?.length
export async function edit(id:string,patch:{topicId?:string;minutes?:number;text?:string}){
  const clean:Partial<StudyEvent>={edited:true}
  if(patch.topicId!==undefined)clean.topicId=patch.topicId
  if(patch.minutes!==undefined)clean.minutes=Math.max(0,Math.min(24*60,Math.round(patch.minutes)))
  if(patch.text!==undefined)clean.text=patch.text.slice(0,500)
  await db.events.update(id,clean)
}

/**
 * Add study time for a topic today. Time from the panel accumulates in one automatic entry per
 * topic and day; once the learner edits that entry, new time starts a fresh entry.
 */
export async function addTime(topicId:string,goalId:string,minutes:number,chatId?:string){
  const today=dayKey()
  return db.transaction('rw',db.events,async()=>{
    const open=(await db.events.where('day').equals(today).toArray())
      .find(e=>e.kind==='time'&&e.topicId===topicId&&e.auto&&!e.edited&&!e.deleted)
    if(open){
      const next=Math.round((open.minutes+minutes)*100)/100
      await db.events.update(open.id,{minutes:next,ts:now()})
      return {...open,minutes:next}
    }
    return record({kind:'time',topicId,goalId,chatId,minutes,text:'Study time in the panel'})
  })
}

/** Move a chat's entries to another topic (the learner changed the chat's topic). */
export async function retagChat(chatId:string,topicId:string,goalId:string){
  await db.events.where('chatId').equals(chatId).modify(e=>{if(!e.changes?.length){e.topicId=topicId;e.goalId=goalId}})
}
