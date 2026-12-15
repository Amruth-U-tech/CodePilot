/** Roadmap: modules in order with their topics; rename, re-time, reorder, add and delete in place. */
import React,{useEffect,useState} from 'react'
import {db,now,revert,snapshot} from '../../study/db'
import {dayKey,label} from '../../study/dates'
import {mastery} from '../../study/progress'
import {makeTopic} from '../../study/records'
import {rescheduleGoal} from '../../study/plan'
import {remove} from '../../study/log'
import {setStatus} from '../../study/rules'
import type {Status,Topic} from '../../study/types'
import {outline} from '../data'
import type {Study} from '../data'
import {Icon,Ring,StatusPill,go,minutesText,pct,useToast} from '../ui'
import {JourneyMap} from '../Journey'

/** Text that turns into an input on click; Enter or leaving the field saves. */
export function InlineText({value,onSave,label:aria,className}:{value:string;onSave:(v:string)=>void;label:string;className?:string}){
  const [editing,setEditing]=useState(false)
  const [draft,setDraft]=useState(value)
  if(!editing)return <button className={'inline-text '+(className??'')} aria-label={'Rename '+aria} title="Click to rename" onClick={()=>{setDraft(value);setEditing(true)}}>{value}</button>
  const commit=()=>{setEditing(false);if(draft.trim()&&draft.trim()!==value)onSave(draft.trim().slice(0,80))}
  return <input className={'inline-input '+(className??'')} aria-label={'New name for '+aria} autoFocus value={draft} onChange={e=>setDraft(e.target.value)}
    onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')commit();if(e.key==='Escape')setEditing(false)}}/>
}
const STATUSES:Status[]=['todo','learning','revising','mastered']

type View='journey'|'list'
function useView():[View,(v:View)=>void]{
  const [view,setView]=useState<View>(()=>{try{return localStorage.getItem('codepilot.roadmapView')==='list'?'list':'journey'}catch{return 'journey'}})
  useEffect(()=>{try{localStorage.setItem('codepilot.roadmapView',view)}catch{/* private window */}},[view])
  return [view,setView]
}

export function Roadmap({study}:{study:Study}){
  const toast=useToast()
  const [view,setView]=useView()
  const goal=study.goal!
  const modules=outline(study)
  const tasksByTopic=new Map<string,string[]>()
  for(const t of study.tasks)if(t.goalId===goal.id&&t.topicId)tasksByTopic.set(t.topicId,[...(tasksByTopic.get(t.topicId)??[]),t.day])
  const nextReview=(topicId:string)=>study.cards.filter(c=>c.topicId===topicId&&!c.suspended).map(c=>c.due).sort((a,b)=>a-b)[0]
  const rename=(t:Topic,title:string)=>db.topics.update(t.id,{title,updated:now()})
  async function move(list:Topic[],index:number,step:number){
    const other=list[index+step]
    if(!other)return
    await db.transaction('rw',db.topics,async()=>{
      await db.topics.update(list[index].id,{order:other.order,updated:now()})
      await db.topics.update(other.id,{order:list[index].order,updated:now()})
    })
  }
  async function addTopic(module:Topic,count:number){
    const topic=makeTopic(goal.id,module.id,'New topic',{order:count})
    await db.topics.add(topic)
    toast('Topic added (click its name to rename)',()=>db.topics.delete(topic.id))
  }
  async function addModule(){
    const module=makeTopic(goal.id,'','New module',{order:modules.length})
    await db.topics.add(module)
    toast('Module added',()=>db.topics.delete(module.id))
  }
  async function deleteTopic(t:Topic){
    const changes=[await snapshot('topics',t.id),...await Promise.all(study.topics.filter(x=>x.parentId===t.id).map(x=>snapshot('topics',x.id)))]
    await db.topics.bulkDelete(changes.map(c=>c.id))
    toast(`Deleted ${t.title}`,()=>revert(changes))
  }
  async function replan(){
    const plan=await rescheduleGoal(goal.id)
    if(plan)toast(`Calendar rebuilt: ${plan.tasks.length} tasks${plan.overflowMinutes?` (${minutesText(plan.overflowMinutes)} past the deadline)`:''}`,()=>remove(plan.eventId))
  }
  return <div className="roadmap">
    <div className="page-head"><h2>Roadmap</h2><div className="actions">
      <div className="segmented" role="group" aria-label="Roadmap view">
        <button aria-pressed={view==='journey'} onClick={()=>setView('journey')}><Icon name="roadmap" size={16}/> Journey</button>
        <button aria-pressed={view==='list'} onClick={()=>setView('list')}><Icon name="log" size={16}/> List</button></div>
      <button onClick={()=>void replan()} title="Rebuild the calendar from today for topics not yet revising or mastered"><Icon name="calendar" size={16}/> Re-plan calendar</button>
      {view==='list'&&<button onClick={()=>void addModule()}><Icon name="plus" size={16}/> Module</button>}</div></div>
    {goal.summary&&<p className="summary">{goal.summary}</p>}
    {goal.tips.length>0&&<ul className="tips">{goal.tips.map(t=><li key={t}><Icon name="sparkles" size={14}/> {t}</li>)}</ul>}
    {view==='journey'&&<JourneyMap study={study}/>}
    {view==='list'&&<ol className="modules">{modules.map(({module,topics},m)=>{
      const finished=topics.filter(t=>t.status==='revising'||t.status==='mastered').length
      const days=topics.flatMap(t=>tasksByTopic.get(t.id)??[]).sort()
      return <li key={module.id} className={'module'+(module.inbox?' inbox':'')}>
        <header>
          <span className="module-index">{module.inbox?'✦':m+1}</span>
          <InlineText value={module.title} label={module.title} className="module-title" onSave={v=>void rename(module,v)}/>
          <span className="muted">{minutesText(topics.reduce((s,t)=>s+t.minutes,0))}{days.length?` · ${label(days[0],{month:'short',day:'numeric'})} – ${label(days.at(-1)!,{month:'short',day:'numeric'})}`:''}</span>
          <div className="module-progress" aria-label={`${finished} of ${topics.length} topics revising or mastered`}><i style={{width:topics.length?`${finished/topics.length*100}%`:'0'}}/></div>
          <button className="ghost icon-only" aria-label={'Add topic to '+module.title} onClick={()=>void addTopic(module,topics.length)}><Icon name="plus" size={16}/></button>
          {!topics.length&&<button className="ghost icon-only" aria-label={'Delete module '+module.title} onClick={()=>void deleteTopic(module)}><Icon name="trash" size={15}/></button>}
        </header>
        <ul className="topics">{topics.map((t,i)=>{
          const due=nextReview(t.id)
          const m2=mastery(t.id,study.events,study.cards,study.at)
          return <li key={t.id} className="topic-row">
            <Ring value={m2} size={30} stroke={4} title={`Mastery ${pct(m2)}`}/>
            <div className="topic-main">
              <a className="topic-link" href={'#/topic/'+t.id} onClick={e=>{e.preventDefault();go('topic',t.id)}}>{t.title}</a>
              {t.why&&<span className="muted small">{t.why}</span>}
            </div>
            <label className="minutes"><span className="sr">Minutes for {t.title}</span>
              <input type="number" min={15} max={600} step={5} value={t.minutes} aria-label={'Minutes for '+t.title}
                onChange={e=>void db.topics.update(t.id,{minutes:Math.max(15,Math.min(600,Number(e.target.value)||15)),updated:now()})}/>min</label>
            <span className="review muted small" title="Next revision">{due?label(dayKey(due),{month:'short',day:'numeric'}):'—'}</span>
            <select aria-label={'Status of '+t.title} value={t.status} onChange={e=>void setStatus(t.id,e.target.value as Status)}>
              {STATUSES.map(s=><option key={s} value={s}>{s==='todo'?'To learn':s[0].toUpperCase()+s.slice(1)}</option>)}</select>
            <StatusPill status={t.status}/>
            <span className="row-actions">
              <button className="ghost icon-only" aria-label={'Move up '+t.title} disabled={!i} onClick={()=>void move(topics,i,-1)}><Icon name="up" size={15}/></button>
              <button className="ghost icon-only" aria-label={'Move down '+t.title} disabled={i===topics.length-1} onClick={()=>void move(topics,i,1)}><Icon name="down" size={15}/></button>
              <button className="ghost icon-only" aria-label={'Delete topic '+t.title} onClick={()=>void deleteTopic(t)}><Icon name="trash" size={15}/></button>
            </span>
          </li>})}</ul>
      </li>})}</ol>}
  </div>
}
