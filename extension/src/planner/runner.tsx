/** A sandbox inside the planner (Library and revision): the chat's editor card, without the AI. */
import React,{useReducer,useRef,useState} from 'react'
import {digest,execute,stop} from '../sandbox/controller'
import {card,remember,seal,uid} from '../store'
import type {Case,Run} from '../store'
import {runCases,score} from '../suite'
import {Workspace} from '../workspace'
import type {Progress} from '../workspace'
import {useToast} from './ui'

export interface SandboxItem {title:string;source:string;stdin:string;tests:Case[]}
export function SandboxRunner({item,blank,onSuite}:{item:SandboxItem;blank?:boolean;onSuite?:(r:{passed:number;judged:number;total:number;status:string})=>void}){
  const toast=useToast()
  const [,refresh]=useReducer(n=>n+1,0)
  const [progress,setProgress]=useState<Progress|null>(null)
  const c=useRef(Object.assign(card(blank?`# ${item.title}\n# Write the program again from memory, then press Run all cases.\n`:item.source),
    {title:item.title,tests:item.tests,stdin:item.tests[0]?.input??item.stdin})).current
  async function run(all:boolean){
    const {source,stdin,revision}=c
    try{
      const snapshot={source,stdin:all?'':stdin,revision,id:uid(),digest:await digest(source)}
      seal(c);refresh()
      const update=(state:string,stdout:string,stderr:string)=>setProgress({id:c.id,state,stdout,stderr})
      const result:Run=all?{...await runCases(source,c.tests??[],update),...snapshot}:{...await execute(source,stdin,update),...snapshot}
      remember(c,result)
      if(all&&result.cases)onSuite?.({...score(result.cases),status:result.status})
    }catch(e){toast(String(e).replace(/^Error: /,''))}
    finally{setProgress(null);refresh()}
  }
  return <Workspace card={c} label={item.title} save={refresh} touch={()=>{}} run={()=>void run(false)} runAll={()=>void run(true)} stop={stop}
    progress={progress} connected={false} notice={toast}/>
}
