/** Board: topics by status. Drag a card (mouse or keyboard) or use its menu; your choice sticks. */
import React from 'react'
import {DndContext,KeyboardSensor,PointerSensor,useDraggable,useDroppable,useSensor,useSensors} from '@dnd-kit/core'
import type {DragEndEvent} from '@dnd-kit/core'
import {mastery} from '../../study/progress'
import {STATUS_LABEL} from '../../study/records'
import {setStatus} from '../../study/rules'
import {remove} from '../../study/log'
import type {Status,Topic} from '../../study/types'
import {outline} from '../data'
import type {Study} from '../data'
import {Ring,go,minutesText,pct,useToast} from '../ui'

const COLUMNS:Status[]=['todo','learning','revising','mastered']

function TopicCard({topic,module,value}:{topic:Topic;module:string;value:number}){
  const {attributes,listeners,setNodeRef,transform,isDragging}=useDraggable({id:topic.id})
  const style=transform?{transform:`translate3d(${transform.x}px,${transform.y}px,0)`}:undefined
  return <li ref={setNodeRef} style={style} className={'board-card'+(isDragging?' dragging':'')}>
    <div className="drag-handle" {...listeners} {...attributes} aria-label={'Drag '+topic.title}>
      <span className="module-name">{module}</span>
      <strong>{topic.title}</strong>
      <span className="muted small">{minutesText(topic.minutes)}{topic.statusLocked?' · set by you':''}</span>
    </div>
    <div className="board-card-foot">
      <Ring value={value} size={28} stroke={4} title={`Mastery ${pct(value)}`}/>
      <select aria-label={'Move '+topic.title} value={topic.status} onChange={e=>void setStatus(topic.id,e.target.value as Status)}>
        {COLUMNS.map(s=><option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
      <button className="ghost small" onClick={()=>go('topic',topic.id)}>Open</button>
    </div>
  </li>
}
function Column({status,children,count}:{status:Status;children:React.ReactNode;count:number}){
  const {setNodeRef,isOver}=useDroppable({id:status})
  return <section ref={setNodeRef} className={'column status-'+status+(isOver?' over':'')} aria-label={STATUS_LABEL[status]}>
    <header><span className={'dot status-'+status}/>{STATUS_LABEL[status]}<em>{count}</em></header>
    <ul>{children}</ul>
  </section>
}

export function Board({study}:{study:Study}){
  const toast=useToast()
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor))
  const items=outline(study).flatMap(({module,topics})=>topics.map(topic=>({topic,module:module.title})))
  async function drop({active,over}:DragEndEvent){
    if(!over)return
    const topic=study.topics.find(t=>t.id===active.id)
    const status=over.id as Status
    if(!topic||topic.status===status)return
    const entry=await setStatus(topic.id,status)
    toast(`${topic.title} → ${STATUS_LABEL[status]}`,entry?()=>remove(entry.id):undefined)
  }
  return <div className="board">
    <div className="page-head"><h2>Board</h2><p className="muted">Topics move forward by themselves as you study. Drag one to set it yourself.</p></div>
    <DndContext sensors={sensors} onDragEnd={e=>void drop(e)}>
      <div className="columns">{COLUMNS.map(status=>{
        const mine=items.filter(i=>i.topic.status===status)
        return <Column key={status} status={status} count={mine.length}>
          {mine.map(i=><TopicCard key={i.topic.id} topic={i.topic} module={i.module} value={mastery(i.topic.id,study.events,study.cards,study.at)}/>)}
        </Column>})}</div>
    </DndContext>
  </div>
}
