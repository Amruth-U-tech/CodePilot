/** A button that runs one AI request, with busy state, a readable error and the pairing prompt. */
import React,{useState} from 'react'
import {PairingNeeded,rememberPairing} from '../study/api'
import {Icon} from './ui'

export function AiCall({label,run,primary,disabled}:{label:string;run:()=>Promise<void>;primary?:boolean;disabled?:boolean}){
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [pairing,setPairing]=useState(false)
  const [code,setCode]=useState('')
  async function start(){
    setBusy(true);setError('')
    try{await run()}
    catch(e){
      if(e instanceof PairingNeeded)setPairing(true)
      else setError(String(e instanceof Error?e.message:e))
    }finally{setBusy(false)}
  }
  return <span className="ai-call">
    <button type="button" className={primary?'primary':''} disabled={busy||disabled} onClick={()=>void start()}>
      <Icon name="sparkles" size={16}/> {busy?'Working…':label}</button>
    {pairing&&<form className="pairing" onSubmit={e=>{e.preventDefault();rememberPairing(code);setPairing(false);void start()}}>
      <input type="password" autoComplete="off" aria-label="Backend pairing code" placeholder="Backend pairing code" value={code} onChange={e=>setCode(e.target.value)} required/>
      <button>Connect</button></form>}
    {error&&<span className="err" role="alert">{error}</span>}
  </span>
}
