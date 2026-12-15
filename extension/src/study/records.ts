/** Factories for new rows, so every record starts complete and consistent. */
import {newId,now} from './db'
import {fresh} from './fsrs'
import type {CardKind,Goal,ReviewCard,Task,TaskKind,Topic,TopicKind} from './types'

export const COLORS=['green','blue','violet','rose','amber','teal','indigo','orange'] as const
export const STATUS_LABEL={todo:'To learn',learning:'Learning',revising:'Revising',mastered:'Mastered'} as const

export function makeGoal(fields:Partial<Goal>&Pick<Goal,'title'>):Goal{
  const stamp=now()
  return {id:newId(),emoji:'🎯',color:'green',deadline:'',hoursPerDay:1,studyDays:[1,2,3,4,5,6],level:'beginner',summary:'',tips:[],
    ...fields,title:fields.title.trim().slice(0,80)||'My goal',created:stamp,updated:stamp}
}
export function makeTopic(goalId:string,parentId:string,title:string,extra:Partial<Topic>={}):Topic{
  const stamp=now()
  return {id:newId(),goalId,parentId,title:title.trim().slice(0,80)||'Untitled',order:0,minutes:60,why:'',kind:'learn' as TopicKind,
    status:'todo',notes:'',...extra,created:stamp,updated:stamp}
}
export function makeTask(goalId:string,topicId:string,day:string,title:string,kind:TaskKind='custom',minutes=30,origin:Task['origin']='user'):Task{
  const stamp=now()
  return {id:newId(),goalId,topicId,day,title:title.trim().slice(0,120)||'Task',kind,minutes:Math.max(5,Math.round(minutes)),done:false,origin,order:0,created:stamp,updated:stamp}
}
export function makeCard(topic:Pick<Topic,'id'|'goalId'>,kind:CardKind,front:string,back:string,due:number,libraryId?:string):ReviewCard{
  const stamp=now()
  return {id:newId(),topicId:topic.id,goalId:topic.goalId,kind,front:front.slice(0,300),back:back.slice(0,1200),
    ...(libraryId?{libraryId}:{}),...fresh(due),created:stamp,updated:stamp}
}
