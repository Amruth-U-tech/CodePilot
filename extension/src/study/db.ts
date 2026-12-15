/**
 * The central study store: one IndexedDB database shared by the side panel, the planner tab and
 * the service worker (all pages of the same extension). Dexie's live queries refresh every open
 * page when any of them writes.
 */
import Dexie from 'dexie'
import type {Table} from 'dexie'
import type {Change,Chunk,Goal,LibraryItem,ReviewCard,Source,StudyEvent,StudySettings,TableName,Task,Topic} from './types'

export class StudyDB extends Dexie{
  goals!:Table<Goal,string>
  topics!:Table<Topic,string>
  tasks!:Table<Task,string>
  events!:Table<StudyEvent,string>
  cards!:Table<ReviewCard,string>
  library!:Table<LibraryItem,string>
  sources!:Table<Source,string>
  chunks!:Table<Chunk,string>
  meta!:Table<{key:string;value:unknown},string>
  constructor(name='codepilot-study'){
    super(name)
    // Add a new version() block for schema changes; never edit a released one.
    this.version(1).stores({
      goals:'id,updated',
      topics:'id,goalId,parentId,status,updated',
      tasks:'id,goalId,topicId,day,updated',
      events:'id,ts,day,kind,topicId,goalId,chatId',
      cards:'id,topicId,goalId,kind,due,libraryId',
      library:'id,topicId,goalId,updated',
      sources:'id,topicId,goalId',
      chunks:'id,sourceId,topicId',
      meta:'key',
    })
  }
}

export let db=new StudyDB()
/** Tests use a fresh database per case. */
export function useDatabase(next:StudyDB){db=next}

export const TABLES:TableName[]=['goals','topics','tasks','events','cards','library','sources','chunks']
export const newId=()=>crypto.randomUUID().replace(/-/g,'').slice(0,12)
export const now=()=>Date.now()

/** Snapshot a row before changing it, so the change can be undone. */
export async function snapshot(table:TableName,id:string):Promise<Change>{
  return {table,id,before:(await db.table(table).get(id))??null}
}
/** Put rows back as they were (newest change first). */
export async function revert(changes:Change[]){
  for(const c of [...changes].reverse()){
    if(c.before===null)await db.table(c.table).delete(c.id)
    else await db.table(c.table).put(c.before)
  }
}

export const DEFAULT_SETTINGS:StudySettings={
  reminders:true,reminderTime:'19:00',revisionMinutes:20,autoReplan:true,sharePlan:true,
  activeGoal:'',lastReplan:'',lastBackup:0,
}
export async function getSettings():Promise<StudySettings>{
  const row=await db.meta.get('settings')
  return {...DEFAULT_SETTINGS,...(row?.value as Partial<StudySettings>|undefined)}
}
export async function setSettings(patch:Partial<StudySettings>){
  const next={...await getSettings(),...patch}
  await db.meta.put({key:'settings',value:next})
  return next
}
