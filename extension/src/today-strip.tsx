/** The panel's link to the planner: the chat's topic (automatic or chosen), streak, today's work. */
import React from 'react'
import {useLiveQuery} from 'dexie-react-hooks'
import {db,getSettings} from './study/db'
import {addDays,dayKey,endOfDay} from './study/dates'
import {streak} from './study/progress'
import type {Topic} from './study/types'

export const openPlanner=(page='today')=>chrome.tabs.create({url:chrome.runtime.getURL('planner.html#/'+page)})

export function TodayStrip({topicId,locked,onTopic}:{topicId?:string;locked?:boolean;onTopic:(id:string)=>void}){
  const data=useLiveQuery(async()=>{
    const today=dayKey()
    const settings=await getSettings()
    const [topics,tasks,due,events]=await Promise.all([
      db.topics.toArray(),
      db.tasks.where('day').equals(today).toArray(),
      db.cards.where('due').belowOrEqual(endOfDay(today)).filter(c=>!c.suspended).count(),
      db.events.where('day').aboveOrEqual(addDays(today,-400)).toArray()])
    const goals=new Map((await db.goals.toArray()).filter(g=>!g.archived).map(g=>[g.id,g]))
    const modules=new Map(topics.filter(t=>!t.parentId).map(m=>[m.id,m]))
    const groups=new Map<string,Topic[]>()
    for(const t of topics.filter(t=>t.parentId&&goals.has(t.goalId)).sort((a,b)=>a.order-b.order)){
      const label=`${goals.get(t.goalId)!.emoji} ${modules.get(t.parentId)?.title??'Topics'}`
      groups.set(label,[...(groups.get(label)??[]),t])
    }
    const open=tasks.filter(t=>!t.done&&(!settings.activeGoal||t.goalId===settings.activeGoal))
    return {groups:[...groups.entries()],left:open.length,due,streak:streak(events,today),hasGoal:goals.size>0}
  },[],null)
  if(!data)return null
  return <div className="today-strip" role="group" aria-label="Study plan">
    <select aria-label="Chat topic" value={topicId??''} title={locked?'You chose this topic':'Picked automatically from the conversation'}
      onChange={e=>onTopic(e.target.value)}>
      <option value="">{topicId?'Auto topic':'Topic: automatic'}</option>
      {data.groups.map(([label,topics])=><optgroup key={label} label={label}>{topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
    </select>
    <span className="today-meta" aria-label="Today" title="Streak · open tasks today · revisions due">
      <b aria-label={'Streak '+data.streak+' days'}>🔥 {data.streak}</b> · {data.left} task{data.left===1?'':'s'} · {data.due} due</span>
    <button onClick={()=>void openPlanner(data.hasGoal?'today':'setup')}>{data.hasGoal?'Planner':'Plan studies'}</button>
  </div>
}
