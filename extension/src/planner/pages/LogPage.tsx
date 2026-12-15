/**
 * Log: everything recorded, newest first. Activity entries can be re-tagged, re-timed or deleted
 * (with undo); automatic actions can be undone, which restores what they changed.
 */
import React,{useState} from 'react'
import {label} from '../../study/dates'
import {edit,isActivity,record,remove,restore} from '../../study/log'
import {completeTasks,onActivity} from '../../study/rules'
import type {EventKind,StudyEvent} from '../../study/types'
import type {Study} from '../data'
import {Icon,minutesText,useToast} from '../ui'

const MARK:Record<EventKind,string>={'chat.asked':'💬','chat.answered':'🤖','run':'▶️','cases.run':'🧪','time':'⏱️','focus':'🎯','quiz':'❓','review':'🔁',
  'note':'✏️','task.done':'✅','topic.status':'📈','topic.created':'✨','library.saved':'📌','cards.added':'🃏','plan.created':'🗺️','plan.shifted':'↪️','source.added':'📄'}
const TIMED=new Set<EventKind>(['time','focus','note'])
/** One line for an entry, for the log and topic activity. */
export function describe(e:StudyEvent){
  const minutes=TIMED.has(e.kind)&&e.minutes?` (${minutesText(e.minutes)})`:''
  const text=e.kind==='chat.asked'?`Asked: ${e.text}`:e.kind==='chat.answered'?`Answered: ${e.text}`:e.text
  return `${MARK[e.kind]??'•'} ${text||e.kind}${minutes}`
}

export function LogPage({study}:{study:Study}){
  const toast=useToast()
  const [topic,setTopic]=useState('all')
  const [type,setType]=useState<'all'|'activity'|'auto'>('all')
  const [limit,setLimit]=useState(150)
  const allTopics=study.topics.filter(t=>t.parentId)
  const shown=study.events.filter(e=>!e.deleted&&(topic==='all'||e.topicId===topic)
    &&(type==='all'||(type==='activity'?isActivity(e):!isActivity(e)))).sort((a,b)=>b.ts-a.ts)
  const days=[...new Set(shown.slice(0,limit).map(e=>e.day))]
  async function undo(e:StudyEvent){
    await remove(e.id)
    toast(isActivity(e)?'Entry deleted':'Undone: '+e.text,isActivity(e)?()=>restore(e.id):undefined)
  }
  return <div className="log-page">
    <div className="page-head"><h2>Log</h2><p className="muted">Recorded automatically from your chats, runs, revisions and timer. Fix anything here.</p></div>
    <AddEntry study={study}/>
    <div className="filters">
      <select aria-label="Filter by topic" value={topic} onChange={e=>setTopic(e.target.value)}><option value="all">All topics</option>
        {allTopics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
      <select aria-label="Filter by type" value={type} onChange={e=>setType(e.target.value as typeof type)}>
        <option value="all">Everything</option><option value="activity">Activity</option><option value="auto">Automatic actions</option></select>
      <span className="muted">{shown.length} entries</span>
    </div>
    {days.map(day=><section key={day} className="log-day"><h3>{label(day,{weekday:'long',month:'long',day:'numeric'})}</h3>
      <ul className="log-list">{shown.slice(0,limit).filter(e=>e.day===day).map(e=><li key={e.id} className={isActivity(e)?'':'action'}>
        <span className="time muted small">{new Date(e.ts).toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}</span>
        <span className="what">{describe(e)}{e.auto&&<span className="tag auto">auto</span>}{e.edited&&<span className="tag">edited</span>}</span>
        {isActivity(e)?<>
          <select aria-label={'Topic of entry: '+e.text} value={e.topicId} onChange={ev=>{const t=allTopics.find(x=>x.id===ev.target.value);void edit(e.id,{topicId:ev.target.value});if(t)void onActivity(t.id)}}>
            <option value="">No topic</option>{allTopics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
          {TIMED.has(e.kind)&&<input type="number" min={0} max={1440} aria-label={'Minutes of entry: '+e.text} value={Math.round(e.minutes)}
            onChange={ev=>void edit(e.id,{minutes:Number(ev.target.value)||0})}/>}
          <button className="ghost icon-only" aria-label={'Delete entry: '+e.text} onClick={()=>void undo(e)}><Icon name="trash" size={15}/></button></>
          :<button className="ghost" onClick={()=>void undo(e)}><Icon name="undo" size={14}/> Undo</button>}
      </li>)}</ul></section>)}
    {shown.length>limit&&<button className="ghost" onClick={()=>setLimit(l=>l+150)}>Show older entries</button>}
    {!shown.length&&<p className="muted">Nothing logged yet. Ask a question in the side panel, run code, or use the focus timer.</p>}
  </div>
}

function AddEntry({study}:{study:Study}){
  const toast=useToast()
  const [text,setText]=useState('')
  const [minutes,setMinutes]=useState(30)
  const [topicId,setTopicId]=useState('')
  const topics=study.topics.filter(t=>t.parentId)
  return <form className="add-entry card" onSubmit={async e=>{
    e.preventDefault()
    if(!text.trim())return
    const topic=topics.find(t=>t.id===topicId)
    const entry=await record({kind:'note',topicId,goalId:topic?.goalId??study.goal?.id??'',minutes,auto:false,text:text.trim()})
    await onActivity(topicId);await completeTasks(topicId)
    setText('')
    toast('Entry added',()=>remove(entry.id))
  }}>
    <input aria-label="What did you study?" placeholder="Add an entry: what did you study (book, video, class)?" value={text} onChange={e=>setText(e.target.value)} maxLength={300}/>
    <input aria-label="Entry minutes" type="number" min={0} max={1440} step={5} value={minutes} onChange={e=>setMinutes(Number(e.target.value)||0)}/>
    <select aria-label="Entry topic" value={topicId} onChange={e=>setTopicId(e.target.value)}><option value="">No topic</option>
      {topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
    <button className="primary" disabled={!text.trim()}><Icon name="plus" size={16}/> Log</button>
  </form>
}
