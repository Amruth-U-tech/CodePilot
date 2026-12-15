/** Task rows and the add-task form, shared by Today and Calendar. */
import React,{useState} from 'react'
import {motion} from 'motion/react'
import {db,snapshot,revert} from '../../study/db'
import {toggleTask} from '../../study/rules'
import {makeTask} from '../../study/records'
import type {Task,Topic} from '../../study/types'
import {Icon,go,minutesText,useToast} from '../ui'

const KIND_LABEL:Record<Task['kind'],string>={learn:'Learn',practice:'Practice',project:'Project',revise:'Revise',quiz:'Mock test',custom:'Task'}
export function TaskRow({task,topic,auto,compact}:{task:Task;topic?:Topic;auto?:boolean;compact?:boolean}){
  const toast=useToast()
  async function removeTask(){
    const change=await snapshot('tasks',task.id)
    await db.tasks.delete(task.id)
    toast('Task deleted',()=>revert([change]))
  }
  return <motion.li layout className={'task kind-'+task.kind+(task.done?' done':'')} initial={{opacity:0,y:6}} animate={{opacity:1,y:0}}>
    <button className="check" role="checkbox" aria-checked={task.done} aria-label={(task.done?'Mark not done: ':'Mark done: ')+task.title}
      onClick={()=>void toggleTask(task)}>{task.done&&<motion.span initial={{scale:0}} animate={{scale:1}}><Icon name="check" size={14}/></motion.span>}</button>
    <div className="task-body">
      <span className="task-title">{task.title}</span>
      <span className="task-meta"><span className={'tag kind-'+task.kind}>{KIND_LABEL[task.kind]}</span>{minutesText(task.minutes)}
        {topic&&!compact&&<a href={'#/topic/'+topic.id} onClick={e=>{e.preventDefault();go('topic',topic.id)}}>{topic.title}</a>}
        {task.done&&auto&&<span className="tag auto" title="Ticked automatically from your activity">auto</span>}</span>
    </div>
    {task.origin==='user'&&<button className="ghost icon-only" aria-label={'Delete task '+task.title} onClick={()=>void removeTask()}><Icon name="trash" size={15}/></button>}
  </motion.li>
}

export function AddTask({goalId,day,topics,onDone}:{goalId:string;day:string;topics:Topic[];onDone?:()=>void}){
  const toast=useToast()
  const [title,setTitle]=useState('')
  const [minutes,setMinutes]=useState(30)
  const [topicId,setTopicId]=useState('')
  return <form className="add-task" onSubmit={async e=>{
    e.preventDefault()
    if(!title.trim())return
    const task=makeTask(goalId,topicId,day,title,'custom',minutes,'user')
    await db.tasks.add(task)
    setTitle('');onDone?.()
    toast('Task added',()=>db.tasks.delete(task.id))
  }}>
    <input aria-label="New task" placeholder="Add a task…" value={title} onChange={e=>setTitle(e.target.value)} maxLength={120}/>
    <input aria-label="Minutes" type="number" min={5} max={600} step={5} value={minutes} onChange={e=>setMinutes(Number(e.target.value)||30)}/>
    <select aria-label="Task topic" value={topicId} onChange={e=>setTopicId(e.target.value)}><option value="">No topic</option>
      {topics.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
    <button className="primary" disabled={!title.trim()}><Icon name="plus" size={16}/> Add</button>
  </form>
}

/** Ids of tasks the automatic rules ticked (shown with an "auto" tag). */
export const autoDone=(events:{kind:string;auto:boolean;deleted?:boolean;data:Record<string,unknown>}[])=>
  new Set(events.filter(e=>e.kind==='task.done'&&e.auto&&!e.deleted).map(e=>String(e.data.taskId)))
