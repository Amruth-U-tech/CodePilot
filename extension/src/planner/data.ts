/** Live data for the planner: every page reads one snapshot that refreshes when any page writes. */
import {useEffect,useState} from 'react'
import {useLiveQuery} from 'dexie-react-hooks'
import {db,getSettings} from '../study/db'
import {dayKey} from '../study/dates'
import type {Goal,LibraryItem,ReviewCard,Source,StudyEvent,StudySettings,Task,Topic} from '../study/types'

export interface Study {
  goals:Goal[];topics:Topic[];tasks:Task[];events:StudyEvent[];cards:ReviewCard[];library:LibraryItem[];sources:Source[]
  settings:StudySettings;goal:Goal|null;today:string;at:number
}
/** A clock that ticks each minute, so "today" and due revisions stay right past midnight. */
function useMinute(){
  const [at,setAt]=useState(Date.now())
  useEffect(()=>{const t=setInterval(()=>setAt(Date.now()),60_000);return ()=>clearInterval(t)},[])
  return at
}
export function useStudy():Study|undefined{
  const at=useMinute()
  return useLiveQuery(async()=>{
    const [goals,topics,tasks,events,cards,library,sources,settings]=await Promise.all([
      db.goals.toArray(),db.topics.toArray(),db.tasks.toArray(),db.events.toArray(),db.cards.toArray(),db.library.toArray(),db.sources.toArray(),getSettings()])
    const open=goals.filter(g=>!g.archived)
    const goal=open.find(g=>g.id===settings.activeGoal)??open.sort((a,b)=>b.updated-a.updated)[0]??null
    return {goals,topics,tasks,events,cards,library,sources,settings,goal,today:dayKey(at),at}
  },[at])
}

/** The active goal's modules (in order) with their topics (in order). */
export function outline(study:Study,goalId=study.goal?.id){
  const mine=study.topics.filter(t=>t.goalId===goalId)
  return mine.filter(t=>!t.parentId).sort((a,b)=>a.order-b.order)
    .map(module=>({module,topics:mine.filter(t=>t.parentId===module.id).sort((a,b)=>a.order-b.order)}))
}
export const topicsOf=(study:Study,goalId=study.goal?.id)=>outline(study,goalId).flatMap(o=>o.topics)
export const topicTitle=(study:Study,id:string)=>study.topics.find(t=>t.id===id)?.title??''
