/** Calendar: a week of study blocks and revisions due. Drag a task to another day. */
import React,{useState} from 'react'
import {DndContext,KeyboardSensor,PointerSensor,useDraggable,useDroppable,useSensor,useSensors} from '@dnd-kit/core'
import type {DragEndEvent} from '@dnd-kit/core'
import {db,now,revert,snapshot} from '../../study/db'
import {addDays,dayKey,label,range,weekStart} from '../../study/dates'
import type {Task,Topic} from '../../study/types'
import {topicsOf} from '../data'
import type {Study} from '../data'
import {Icon,minutesText,useToast} from '../ui'
import {AddTask,TaskRow,autoDone} from './tasks'

function DraggableTask({task,topic,auto}:{task:Task;topic?:Topic;auto:boolean}){
  const {attributes,listeners,setNodeRef,transform,isDragging}=useDraggable({id:task.id})
  return <div ref={setNodeRef} className={'cal-task'+(isDragging?' dragging':'')} style={transform?{transform:`translate3d(${transform.x}px,${transform.y}px,0)`}:undefined}>
    <span className="grip" {...listeners} {...attributes} aria-label={'Move '+task.title}>⋮⋮</span>
    <ul className="tasks"><TaskRow task={task} topic={topic} auto={auto} compact/></ul>
  </div>
}
function Day({day,children,today,minutes,capacity,due}:{day:string;children:React.ReactNode;today:boolean;minutes:number;capacity:number;due:number}){
  const {setNodeRef,isOver}=useDroppable({id:day})
  return <section ref={setNodeRef} className={'cal-day'+(today?' today':'')+(isOver?' over':'')} aria-label={label(day,{weekday:'long',month:'long',day:'numeric'})}>
    <header><b>{label(day,{weekday:'short'})}</b><span>{label(day,{day:'numeric'})}</span></header>
    <div className="load" title={`${minutesText(minutes)} planned of ${minutesText(capacity)}`}><i style={{width:`${Math.min(100,minutes/Math.max(1,capacity)*100)}%`}} className={minutes>capacity?'over':''}/></div>
    {due>0&&<span className="due-chip"><Icon name="revise" size={13}/> {due} due</span>}
    {children}
  </section>
}

export function Calendar({study}:{study:Study}){
  const toast=useToast()
  const goal=study.goal!
  const [start,setStart]=useState(()=>weekStart(study.today))
  const [adding,setAdding]=useState('')
  const days=range(start,7)
  const topics=topicsOf(study)
  const byId=new Map(study.topics.map(t=>[t.id,t]))
  const auto=autoDone(study.events)
  const tasks=study.tasks.filter(t=>t.goalId===goal.id&&t.day>=days[0]&&t.day<=days[6])
  const capacity=Math.round(goal.hoursPerDay*60)
  const dueOn=(day:string)=>day===study.today
    ?study.cards.filter(c=>!c.suspended&&dayKey(c.due)<=day).length
    :day>study.today?study.cards.filter(c=>!c.suspended&&dayKey(c.due)===day).length:0
  const sensors=useSensors(useSensor(PointerSensor,{activationConstraint:{distance:6}}),useSensor(KeyboardSensor))
  async function drop({active,over}:DragEndEvent){
    const task=study.tasks.find(t=>t.id===active.id)
    if(!task||!over||over.id===task.day)return
    const change=await snapshot('tasks',task.id)
    await db.tasks.update(task.id,{day:String(over.id),updated:now()})
    toast(`Moved to ${label(String(over.id))}`,()=>revert([change]))
  }
  return <div className="calendar">
    <div className="page-head"><h2>{label(days[0],{month:'long',day:'numeric'})} – {label(days[6],{month:'long',day:'numeric'})}</h2>
      <div className="actions">
        <button className="icon-only" aria-label="Previous week" onClick={()=>setStart(addDays(start,-7))}><Icon name="left"/></button>
        <button onClick={()=>setStart(weekStart(study.today))}>This week</button>
        <button className="icon-only" aria-label="Next week" onClick={()=>setStart(addDays(start,7))}><Icon name="right"/></button>
      </div></div>
    <DndContext sensors={sensors} onDragEnd={e=>void drop(e)}>
      <div className="week">{days.map(day=>{
        const mine=tasks.filter(t=>t.day===day).sort((a,b)=>a.order-b.order)
        return <Day key={day} day={day} today={day===study.today} minutes={mine.reduce((s,t)=>s+t.minutes,0)} capacity={capacity} due={dueOn(day)}>
          {mine.map(t=><DraggableTask key={t.id} task={t} topic={byId.get(t.topicId)} auto={auto.has(t.id)}/>)}
          {adding===day?<AddTask goalId={goal.id} day={day} topics={topics} onDone={()=>setAdding('')}/>
            :<button className="ghost add-day" aria-label={'Add task on '+label(day)} onClick={()=>setAdding(day)}><Icon name="plus" size={14}/></button>}
        </Day>})}</div>
    </DndContext>
  </div>
}
