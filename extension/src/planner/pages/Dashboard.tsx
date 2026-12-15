/** Dashboard: streak, hours, mastery, revisions, an activity heatmap and the on-track meter. */
import React from 'react'
import {motion} from 'motion/react'
import {addDays,daysBetween,label,weekStart} from '../../study/dates'
import {goalProgress,mastery,minutesByDay,onTrack,streak,weakTopics} from '../../study/progress'
import {outline,topicsOf} from '../data'
import type {Study} from '../data'
import {Bars,Heatmap} from '../charts'
import {Icon,Ring,go,minutesText,pct} from '../ui'

function Tile({icon,value,label:name,hint}:{icon:string;value:string;label:string;hint?:string}){
  return <motion.div className="tile" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}>
    <Icon name={icon} size={20}/><b>{value}</b><span>{name}</span>{hint&&<small className="muted">{hint}</small>}</motion.div>
}

export function Dashboard({study}:{study:Study}){
  const goal=study.goal!
  const topics=topicsOf(study)
  const events=study.events.filter(e=>!e.deleted)
  const perDay=minutesByDay(events)
  const thisWeek=weekStart(study.today)
  const weekMinutes=(start:string)=>[0,1,2,3,4,5,6].reduce((s,n)=>s+(perDay.get(addDays(start,n))??0),0)
  const weeks=[7,6,5,4,3,2,1,0].map(n=>addDays(thisWeek,-7*n))
  const reviewsThisWeek=events.filter(e=>e.kind==='review'&&e.day>=thisWeek).length
  const mastered=topics.filter(t=>t.status==='mastered').length
  const progress=goalProgress(topics,events,study.cards,study.at)
  const track=onTrack(study.tasks.filter(t=>t.goalId===goal.id),study.today)
  const left=goal.deadline?daysBetween(study.today,goal.deadline):null
  const weak=weakTopics(topics,events,study.cards,study.at,study.today,6)
  return <div className="dashboard">
    <div className="tiles">
      <Tile icon="flame" value={String(streak(events,study.today))} label="day streak"/>
      <Tile icon="clock" value={minutesText(weekMinutes(thisWeek))} label="this week" hint={`last week ${minutesText(weekMinutes(addDays(thisWeek,-7)))}`}/>
      <Tile icon="target" value={`${mastered}/${topics.length}`} label="topics mastered"/>
      <Tile icon="revise" value={String(reviewsThisWeek)} label="revisions this week"/>
    </div>
    <div className="grid dash-grid">
      <section className="card goal-card" aria-label="Goal progress">
        <h2>Goal progress</h2>
        <div className="goal-ring"><Ring value={progress} size={150} stroke={12} label={pct(progress)} title={`Goal progress ${pct(progress)}`}/>
          <div><p className="big-number">{left===null?'∞':Math.max(0,left)}<span>{left===null?' open-ended':` day${left===1?'':'s'} left`}</span></p>
            <p className={'track-state '+track.state}>{track.state==='behind'?`Behind by ${track.behindDays} day${track.behindDays>1?'s':''}`:track.state==='ahead'?'Ahead of plan':track.state==='none'?'No tasks yet':'On track'}</p>
            <p className="muted">{track.done} of {track.planned} planned tasks done{goal.deadline?` · due ${label(goal.deadline,{month:'long',day:'numeric'})}`:''}</p></div></div>
      </section>
      <section className="card" aria-label="Hours per week"><h2>Hours per week</h2>
        <Bars unit="hours" data={weeks.map(w=>({label:label(w,{month:'short',day:'numeric'}),value:Math.round(weekMinutes(w)/6)/10,current:w===thisWeek}))}/></section>
      <section className="card wide" aria-label="Activity"><h2>Activity</h2><Heatmap minutes={perDay} today={study.today}/></section>
      <section className="card" aria-label="Mastery by module"><h2>Mastery by module</h2>
        <ul className="module-mastery">{outline(study).filter(o=>o.topics.length).map(({module,topics:list})=>{
          const value=list.reduce((s,t)=>s+mastery(t.id,events,study.cards,study.at),0)/list.length
          return <li key={module.id}><Ring value={value} size={44} stroke={5} label={pct(value)}/><span>{module.title}</span></li>})}</ul></section>
      <section className="card" aria-label="Weak topics"><h2>Weak topics</h2>
        {weak.length?<ul className="weak">{weak.map(w=><li key={w.topic.id}><button className="ghost" onClick={()=>go('topic',w.topic.id)}>{w.topic.title}</button>
          <span className="muted">{w.overdue?`${w.overdue} overdue · `:''}mastery {pct(w.mastery)}</span></li>)}</ul>
          :<p className="muted">Nothing weak yet. Keep revising when topics come due.</p>}</section>
    </div>
  </div>
}
