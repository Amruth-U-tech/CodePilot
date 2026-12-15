/**
 * Backup: one JSON file with the study store, chats, memory and settings. API keys are never
 * exported. Import replaces everything or merges (the newer copy of a record wins).
 */
import {TABLES,db} from './db'
import type {TableName} from './types'

export const FORMAT='codepilot-backup'
export const VERSION=1
const CHATS='codepilot',MEMORY='codepilot.memory',SETTINGS='codepilot.settings'

export interface Backup {
  format:typeof FORMAT;version:number;exported:string
  study:Record<TableName,unknown[]>&{meta:unknown[]}
  chats:unknown;memory:unknown;settings:unknown
}
export async function exportData():Promise<Backup>{
  const study={} as Backup['study']
  for(const t of TABLES)study[t]=await db.table(t).toArray()
  study.meta=await db.meta.toArray()
  const local=await chrome.storage.local.get([CHATS,MEMORY,SETTINGS])
  const settings={...(local[SETTINGS]??{})} as Record<string,unknown>
  delete settings.ownKey
  return {format:FORMAT,version:VERSION,exported:new Date().toISOString(),study,chats:local[CHATS]??null,memory:local[MEMORY]??[],settings}
}
export function downloadJson(data:unknown,name:string){
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  const a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

export function parseBackup(text:string):Backup{
  let data:Backup
  try{data=JSON.parse(text)}catch{throw Error('This file is not a CodePilot backup (not valid JSON).')}
  if(data?.format!==FORMAT||typeof data.study!=='object')throw Error('This file is not a CodePilot backup.')
  if(data.version>VERSION)throw Error('This backup comes from a newer CodePilot. Update the extension first.')
  return data
}
type Row={id?:string;key?:string;updated?:number;ts?:number}
const newer=(a:Row,b:Row)=>(a.updated??a.ts??0)>=(b.updated??b.ts??0)

/** Restore a backup. Returns how many records each table received. */
export async function importData(data:Backup,mode:'replace'|'merge'){
  const counts:Record<string,number>={}
  await db.transaction('rw',[...TABLES.map(t=>db.table(t)),db.meta],async()=>{
    for(const t of [...TABLES,'meta'] as const){
      const rows=(Array.isArray(data.study[t])?data.study[t]:[]) as Row[]
      const table=db.table(t)
      if(mode==='replace'){await table.clear();await table.bulkPut(rows);counts[t]=rows.length;continue}
      const keep:Row[]=[]
      for(const row of rows){
        const id=row.id??row.key
        if(!id)continue
        const mine=await table.get(id) as Row|undefined
        if(!mine||(t!=='meta'&&newer(row,mine)))keep.push(row)
      }
      await table.bulkPut(keep);counts[t]=keep.length
    }
  })
  const local=await chrome.storage.local.get([CHATS,MEMORY,SETTINGS])
  const chats=data.chats as {current:string;chats:{id:string;updated?:number}[]}|null
  if(chats?.chats){
    if(mode==='replace'||!local[CHATS])await chrome.storage.local.set({[CHATS]:chats})
    else{
      const mine=local[CHATS] as typeof chats
      const byId=new Map(mine.chats.map(c=>[c.id,c]))
      for(const c of chats.chats){const m=byId.get(c.id);if(!m||(c.updated??0)>(m.updated??0))byId.set(c.id,c)}
      await chrome.storage.local.set({[CHATS]:{current:mine.current,chats:[...byId.values()]}})
    }
    counts.chats=chats.chats.length
  }
  if(Array.isArray(data.memory)&&(mode==='replace'||!local[MEMORY]))await chrome.storage.local.set({[MEMORY]:data.memory})
  if(data.settings&&typeof data.settings==='object'){
    const ownKey=(local[SETTINGS] as {ownKey?:unknown}|undefined)?.ownKey
    await chrome.storage.local.set({[SETTINGS]:{...(mode==='merge'?local[SETTINGS]:{}),...data.settings,...(ownKey?{ownKey}:{})}})
  }
  return counts
}
