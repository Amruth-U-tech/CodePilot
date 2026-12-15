/** Today: the day's plan, revision due, focus timer, streak, weak topics and the on-track meter. */
import React,{useEffect,useRef,useState} from 'react'
import {motion} from 'motion/react'
import {addDays,label} from '../../study/dates'
import {record,remove} from '../../study/log'
import {dueQueue,minutesByDay,onTrack,streak,weakTopics} from '../../study/progress'
import {rescheduleGoal} from '../../study/plan'
import {completeTasks,onActivity} from '../../study/rules'
import {topicsOf} from '../data'
import type {Study} from '../data'
import {Icon,Ring,go,minutesText,pct,useToast} from '../ui'
import {AddTask,TaskRow,autoDone} from './tasks'

function greeting(){const h=new Date().getHours();return h<5?'Studying late':h<12?'Good morning':h<17?'Good afternoon':'Good evening'}

/** Focus timer: 25 or 50 minute sessions logged to a topic (pausing and stopping keep the minutes). */
function FocusTimer({study}:{study:Study}){
  const toast=useToast()
  const topics=topicsOf(study)
  const [topicId,setTopicId]=useState('')
  const [length,setLength]=useState(25)
  const [running,setRunning]=useState(false)
  const [elapsed,setElapsed]=useState(0)
  const started=useRef(0),before=useRef(0)
  useEffect(()=>{
    if(!running)return
    const tick=setInterval(()=>{
      const total=before.current+(Date.now()-started.current)/1000
      setElapsed(total)
      if(total>=length*60){setRunning(false);void finish(length*60)}
    },500)
    return ()=>clearInterval(tick)
  },[running,length])
  async function finish(seconds:number){
    const minutes=Math.round(seconds/60)
    before.current=0;setElapsed(0);setRunning(false)
    if(minutes<1){toast('Sessions under a minute are not logged.');return}
    const topic=study.topics.find(t=>t.id===topicId)
    const entry=await record({kind:'focus',topicId,goalId:topic?.goalId??study.goal?.id??'',minutes,auto:false,text:`Focus session${topic?': '+topic.title:''}`})
    await onActivity(topicId);await completeTasks(topicId)
    toast(`Logged ${minutes} min of focus`,()=>remove(entry.id))
  }
  const left=Math.max(0,length*60-elapsed)
  const clock=`${String(Math.floor(left/60)).padStart(2,'0')}:${String(Math.floor(left%60)).padStart(2,'0')}`
  return <section className="card focus" aria-label="Focus timer">
    <h2><Icon name="clock"/> Focus</h2>
    <Ring value={elapsed/(length*60)} size={120} stroke={9} label={clock} title={`Focus timer ${clock} left`}/>
    <div className="focus-controls">
      <select aria-label="Focus topic" value={topicId} onChange={e=>setTopicId(e.target.value)} disabled={running}>
        <option value="">General study</option>{topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
      <select aria-label="Focus length" value={length} onChange={e=>setLength(Number(e.target.value))} disabled={running||elapsed>0}>
        <option value={25}>25 min</option><option value={50}>50 min</option><option value={15}>15 min</option></select>
    </div>
    <div className="focus-buttons">
      {running?<button onClick={()=>{before.current+=(Date.now()-started.current)/1000;setRunning(false)}}><Icon name="pause" size={16}/> Pause</button>
        :<button className="primary" onClick={()=>{started.current=Date.now();setRunning(true)}}><Icon name="play" size={16}/> {elapsed?'Resume':'Start'}</button>}
      {elapsed>0&&<button onClick={()=>void finish(elapsed)}>Stop and log</button>}
    </div>
  </section>
}

export function Today({study}:{study:Study}){
  const toast=useToast()
  const goal=study.goal!
  const topics=topicsOf(study)
  const byId=new Map(study.topics.map(t=>[t.id,t]))
  const goalTasks=study.tasks.filter(t=>t.goalId===goal.id)
  const tasks=goalTasks.filter(t=>t.day===study.today).sort((a,b)=>Number(a.done)-Number(b.done)||a.order-b.order)
  const track=onTrack(goalTasks,study.today)
  const revision=dueQueue(study.cards,study.today,study.settings.revisionMinutes)
  const minutesToday=minutesByDay(study.events).get(study.today)??0
  const days=streak(study.events,study.today)
  const weak=weakTopics(topics,study.events,study.cards,study.at,study.today)
  const auto=autoDone(study.events)
  const done=tasks.filter(t=>t.done).length
  const next=[1,2,3].map(n=>addDays(study.today,n)).map(day=>({day,tasks:goalTasks.filter(t=>t.day===day)}))
  async function replan(){
    const plan=await rescheduleGoal(goal.id)
    if(plan)toast(`Re-planned from today: ${plan.tasks.length} tasks`,()=>remove(plan.eventId))
  }
  return <div className="today">
    <div className="hello">
      <div><h2>{greeting()}</h2><p className="muted">{label(study.today,{weekday:'long',month:'long',day:'numeric'})}</p></div>
      <div className="chips">
        <span className="chip flame"><Icon name="flame" size={16}/> {days} day{days===1?'':'s'}</span>
        <span className="chip"><Icon name="clock" size={16}/> {minutesText(minutesToday)} today</span>
      </div>
    </div>
    {track.state==='behind'&&<motion.div className="banner warn" role="alert" initial={{opacity:0}} animate={{opacity:1}}>
      <span>You are behind by {track.behindDays} day{track.behindDays>1?'s':''}. Unfinished tasks move forward each morning; re-plan to spread the rest evenly.</span>
      <button onClick={()=>void replan()}>Re-plan from today</button></motion.div>}
    <div className="grid today-grid">
      <section className="card plan" aria-label="Today's plan">
        <header className="card-head"><h2>Today's plan</h2><span className="muted">{done} of {tasks.length} done</span></header>
        {tasks.length?<ul className="tasks">{tasks.map(t=><TaskRow key={t.id} task={t} topic={byId.get(t.topicId)} auto={auto.has(t.id)}/>)}</ul>
          :<p className="muted">Nothing planned for today. Add a task, revise, or get ahead on the roadmap.</p>}
        <AddTask goalId={goal.id} day={study.today} topics={topics}/>
      </section>
      <div className="stack">
        <section className="card revise-card" aria-label="Revision">
          <h2><Icon name="revise"/> Revision</h2>
          {revision.due?<><p className="big-number">{revision.due}<span> due</span></p><p className="muted">About {revision.minutes} min for today's set</p>
            <button className="primary" onClick={()=>go('revise')}>Start revision</button></>
            :<p className="muted">Nothing due. New topics come back the day after you study them.</p>}
        </section>
        <section className="card track" aria-label="On track">
          <h2><Icon name="target"/> On track</h2>
          <div className="track-row"><Ring value={track.planned?track.done/track.planned:1} size={56} stroke={6} label={track.planned?pct(track.done/track.planned):'—'}/>
            <p>{track.state==='none'?'No dated tasks yet.':track.state==='behind'?`Behind by ${track.behindDays} day${track.behindDays>1?'s':''}`:track.state==='ahead'?'Ahead of plan':'On track'}
              <br/><span className="muted">{track.done} of {track.planned} planned tasks done</span></p></div>
        </section>
      </div>
      <FocusTimer study={study}/>
      <section className="card" aria-label="Coming up">
        <h2>Coming up</h2>
        <ul className="upcoming">{next.map(d=><li key={d.day}><b>{label(d.day,{weekday:'short',day:'numeric'})}</b>
          <span>{d.tasks.length?d.tasks.filter(t=>t.kind!=='revise').map(t=>t.title).join(' · ')||'Revision':'Free'}</span></li>)}</ul>
        <button className="ghost" onClick={()=>go('calendar')}>Open calendar <Icon name="right" size={14}/></button>
      </section>
      <section className="card" aria-label="Needs attention">
        <h2>Needs attention</h2>
        {weak.length?<ul className="weak">{weak.map(w=><li key={w.topic.id}><a href={'#/topic/'+w.topic.id}>{w.topic.title}</a>
          <span className="muted">{w.overdue?`${w.overdue} overdue`:`mastery ${pct(w.mastery)}`}</span></li>)}</ul>
          :<p className="muted">No weak spots yet. Topics appear here when mastery is low or a revision is overdue.</p>}
      </section>
    </div>
  </div>
}
