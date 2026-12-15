/**
 * The roadmap as a road trip: modules are stops on a winding road, topics are markers along it,
 * the car shows the next topic, the flag is the goal. One static SVG (no libraries, no loops);
 * the travelled road draws in once, and motion is skipped when reduced motion is on.
 */
import React,{useMemo} from 'react'
import {motion} from 'motion/react'
import {dayKey,daysBetween,label} from '../study/dates'
import {STATUS_LABEL} from '../study/records'
import type {Topic} from '../study/types'
import {outline} from './data'
import type {Study} from './data'
import {journey} from './journey-layout'
import {go,minutesText} from './ui'

const short=(text:string,n:number)=>text.length>n?text.slice(0,n-1)+'…':text
const finished=(t:Topic)=>t.status==='revising'||t.status==='mastered'

function Tree({x,y,s=1}:{x:number;y:number;s?:number}){
  return <g className="tree" transform={`translate(${x} ${y}) scale(${s})`} aria-hidden="true">
    <rect x={-2.5} y={6} width={5} height={10} rx={1.5}/><path d="M0 -18 L12 4 L-12 4 Z"/><path d="M0 -26 L9 -8 L-9 -8 Z"/></g>
}

export function JourneyMap({study}:{study:Study}){
  const goal=study.goal!
  const groups=outline(study).filter(o=>o.topics.length)
  const key=groups.map(g=>g.module.id+':'+g.topics.map(t=>t.id+t.status).join(',')).join('|')
  const map=useMemo(()=>journey(groups.map(g=>({id:g.module.id,title:g.module.title,
    topics:g.topics.map(t=>({id:t.id,title:t.title,done:finished(t)}))}))),[key])
  const byId=new Map(study.topics.map(t=>[t.id,t]))
  const daysOf=(topics:Topic[])=>study.tasks.filter(t=>topics.some(x=>x.id===t.topicId)).map(t=>t.day).sort()
  const current=map.carTopic?byId.get(map.carTopic):undefined
  const left=goal.deadline?Math.max(0,daysBetween(study.today,goal.deadline)):null
  const allDone=!map.carTopic&&map.markers.length>0
  return <figure className="journey" data-color={goal.color}>
    <svg viewBox={`0 0 ${map.width} ${map.height}`} role="group" aria-label={`Journey to ${goal.title}: ${Math.round(map.progress*100)}% of the road travelled`}>
      <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="sky-top"/><stop offset="1" className="sky-bottom"/></linearGradient></defs>
      <rect width={map.width} height={map.height} rx={22} fill="url(#sky)"/>
      {map.stops.map((s,i)=><Tree key={'t'+i} x={s.side==='left'?map.width-80:80} y={s.y+70} s={0.9+((i*37)%5)/10}/>)}
      {map.stops.map((s,i)=>i%2===0&&<Tree key={'u'+i} x={s.side==='left'?map.width-130:130} y={s.y+105} s={0.7}/>)}
      <path d={map.road} className="road"/>
      <path d={map.road} className="road-line"/>
      {map.travelled&&<motion.path d={map.travelled} className="road-done" initial={{pathLength:0}} animate={{pathLength:1}} transition={{duration:1.2,ease:'easeOut'}}/>}
      <g className="milestone" transform={`translate(${map.start.x} ${map.start.y})`}>
        <circle r={15}/><text className="pin" y={6}>📍</text>
        <text className="label strong" x={24} y={-2}>Start</text><text className="label" x={24} y={14}>{label(study.today,{month:'short',day:'numeric'})}</text>
      </g>
      {map.stops.map((s,i)=>{
        const g=groups[i],days=daysOf(g.topics),doneCount=g.topics.filter(finished).length
        const anchor=s.side==='left'?'end':'start',x=s.side==='left'?-34:34
        return <g key={g.module.id} className={'stop'+(doneCount===g.topics.length?' complete':'')} transform={`translate(${s.x} ${s.y})`}>
          <circle r={20}/><text className="stop-index" y={6}>{doneCount===g.topics.length?'✓':i+1}</text>
          <text className="label strong" x={x} y={-8} textAnchor={anchor}>{short(g.module.title,26)}</text>
          <text className="label" x={x} y={10} textAnchor={anchor}>{doneCount}/{g.topics.length} topics · {minutesText(g.topics.reduce((m,t)=>m+t.minutes,0))}</text>
          {days.length>0&&<text className="label faint" x={x} y={27} textAnchor={anchor}>{label(days[0],{month:'short',day:'numeric'})} – {label(days.at(-1)!,{month:'short',day:'numeric'})}</text>}
        </g>})}
      {map.markers.map(m=>{const t=byId.get(m.id)!;return <a key={m.id} href={'#/topic/'+m.id} aria-label={`${t.title}: ${STATUS_LABEL[t.status]}`}
        onClick={e=>{e.preventDefault();go('topic',m.id)}}>
        <circle cx={m.x} cy={m.y} r={8} className={'marker status-'+t.status+(m.id===map.carTopic?' next':'')}><title>{t.title} · {STATUS_LABEL[t.status]}</title></circle></a>})}
      <g className="milestone finish" transform={`translate(${map.finish.x} ${map.finish.y})`}>
        <circle r={20}/><text className="pin" y={7}>🏁</text>
        <text className="label strong" x={30} y={-2}>{short(goal.title,30)}</text>
        <text className="label" x={30} y={15}>{goal.deadline?`${label(goal.deadline,{month:'short',day:'numeric'})} · ${left} day${left===1?'':'s'} left`:'Open-ended'}</text>
      </g>
      <g className="car" transform={`translate(${map.car.x} ${map.car.y})`}>
        <g className="car-body"><circle r={19}/><text y={7}>{allDone?'🎉':'🚗'}</text></g>
      </g>
    </svg>
    <figcaption>{allDone?'Every topic is revising or mastered: you have arrived.':current
      ?<>Next stop: <button className="ghost" onClick={()=>go('topic',current.id)}>{current.title}</button> · {Math.round(map.progress*100)}% of the road travelled
        {current&&study.cards.some(c=>c.topicId===current.id)?` · next revision ${label(dayKey(Math.min(...study.cards.filter(c=>c.topicId===current.id).map(c=>c.due))),{month:'short',day:'numeric'})}`:''}</>
      :'Add topics to start the journey.'}</figcaption>
  </figure>
}
