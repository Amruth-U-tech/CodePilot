import React,{useEffect,useReducer,useRef,useState} from 'react'
import {Client,endSession,packet,pair} from './client'
import {capture} from './content'
import {digest,execute,stop} from './sandbox/controller'
import {event,fresh,remember,seal,trim,uid} from './store'
import type {Run,State,Turn} from './store'
import {Workspace,Progress} from './workspace'

export function Conversation({initial}:{initial:State}){
  const state=useRef(initial).current
  const [,refresh]=useReducer(n=>n+1,0)
  const [status,setStatus]=useState('Local only')
  const [notice,setNotice]=useState('')
  const [code,setCode]=useState('')
  const [ask,setAsk]=useState('')
  const [mode,setMode]=useState('solve')
  const [attachment,setAttachment]=useState<string|null>(null)
  const [progress,setProgress]=useState<Progress|null>(null)
  const [pairing,setPairing]=useState(false)
  const client=useRef<Client|null>(null)
  const saving=useRef(false)
  const pendingSave=useRef<State|null>(null)
  const chat=state.chats.find(c=>c.id===state.current)!
  const connected=status==='Connected'
  const busy=chat.turns.some(t=>t.question&&!t.done&&!t.error)
  function save(){
    refresh()
    try{
      trim(state)
      pendingSave.current=structuredClone(state)
      if(!saving.current)void flush()
    }catch(e){setNotice(String(e))}
  }
  async function flush(){
    saving.current=true
    try{
      while(pendingSave.current){
        const snapshot=pendingSave.current
        pendingSave.current=null
        await chrome.storage.session.set({codepilot:snapshot})
      }
    }catch{setNotice('Session storage is full. End an older workspace to save edits.')}
    finally{saving.current=false}
  }
  useEffect(()=>{
    setAttachment(null);setAsk('');setNotice('');setPairing(false)
    if(!chat.session){setStatus('Local only');return}
    const transport=new Client(chat.session,()=>chat.seq,p=>{event(chat,p);save()},s=>{
      setStatus(s)
      if(s==='Connected'&&chat.outbox)transport.send(chat.outbox)
    })
    client.current=transport
    transport.connect()
    return ()=>{transport.close();client.current=null}
  },[chat.id,chat.session?.session_id])
  function switchTo(id:string){state.current=id;save()}
  function create(){
    if(state.chats.length>=12){setNotice('End an older workspace before opening another.');return}
    const next=fresh();state.chats.push(next);switchTo(next.id)
  }
  async function end(){
    if(!window.confirm('End this conversation and remove its drafts and run history?'))return
    if(progress&&chat.turns.some(t=>t.card?.id===progress.id))stop()
    client.current?.close()
    if(chat.session)endSession(chat.session).catch(()=>{})
    state.chats=state.chats.filter(c=>c.id!==chat.id)
    if(!state.chats.length)state.chats.push(fresh())
    switchTo(state.chats[0].id)
  }
  async function connect(){
    try{
      const session=await pair(code.trim())
      chat.session=session;chat.seq=0;delete chat.outbox
      for(const t of chat.turns){if(!t.done&&t.question)t.done=true}
      setCode('');setPairing(false);save()
    }catch(e){setNotice(String(e))}
  }
  function submit(question:string,kind:string,source:string,evidence='',context=''){
    if(!chat.session||!client.current)return
    try{
      const turn:Turn={id:uid(),question,answer:'',error:'',explanation:''}
      const p=packet(chat.session.session_id,turn.id,'turn.submit',{text:question,context,source,mode:kind,evidence})
      client.current.send(p);chat.outbox=p
      chat.turns.push(turn)
      if(chat.title==='New workspace')chat.title=question.slice(0,36)
      save();setAsk('');setAttachment(null);setNotice('')
    }catch(e){setNotice(String(e))}
  }
  async function run(t:Turn){
    const c=t.card!
    const {source,stdin,revision}=c
    try{
      const snapshot={source,stdin,revision,id:uid(),digest:await digest(source)}
      c.pendingRun=snapshot;seal(c);save()
      const result=await execute(source,stdin,(state,stdout,stderr)=>setProgress({id:c.id,state,stdout,stderr}))
      remember(c,{...result,...snapshot})
      delete c.pendingRun
      save()
    }catch(e){delete c.pendingRun;save();setNotice(String(e))}finally{setProgress(null)}
  }
  function review(t:Turn,r:Run){
    if(!chat.session||!client.current)return
    try{
      const latest=chat.turns.filter(item=>item.question).at(-1)
      if(latest===t&&t.request?.digest===r.digest&&t.done){
        const p=packet(chat.session.session_id,t.id,'run.result',{run_id:t.request.run_id,digest:r.digest,status:r.status,stdout:r.stdout,stderr:r.stderr,duration_ms:r.duration_ms,revision:r.revision})
        client.current.send(p);chat.outbox=p;t.done=false;delete t.request;save()
      }else{
        const evidence=JSON.stringify({status:r.status,revision:r.revision,stdin:r.stdin,stdout:r.stdout,stderr:r.stderr}).slice(0,65536)
        submit('Explain run from revision '+r.revision,'review',r.source,evidence)
      }
    }catch(e){setNotice(String(e))}
  }
  async function attach(selected:boolean){
    try{setAttachment(await capture(selected));setNotice('')}catch{setNotice('Page text unavailable. Select visible lesson text or paste an excerpt below.');setAttachment('')}
  }
  return <><header className="mast"><div className="identity"><span className="mark" aria-hidden="true">⌁</span><h1>CodePilot</h1></div><button onClick={()=>setPairing(!pairing)} className="connection"><i className={connected?'online':''}/>{status}</button></header>
  {pairing&&<form className="pair" onSubmit={e=>{e.preventDefault();connect()}}><label>Backend pairing code<input type="password" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)} required/></label><button>Connect</button><small>AI chat uses hosted models (Hugging Face, then Gemini or OpenRouter as fallbacks). Python always runs locally.</small></form>}
  <nav><select aria-label="Conversation" value={chat.id} onChange={e=>switchTo(e.target.value)}>{state.chats.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select><button onClick={create}>New</button><button onClick={end}>End</button></nav>
  <article>{chat.turns.map(t=><section key={t.id} className="turn">
    {t.question&&<p className="question">{t.question}</p>}
    {t.answer&&<p className="answer">{t.answer}</p>}
    {t.card&&<Workspace key={t.card.id} card={t.card} save={save} run={()=>run(t)} stop={stop} review={r=>review(t,r)} progress={progress} connected={connected&&!busy} notice={setNotice}/>}
    {t.explanation&&<div className="explanation"><h2>Explanation</h2><p>{t.explanation}</p></div>}
    {t.error&&<p role="alert" className="err">{t.error}</p>}
    {t.question&&!t.done&&!t.error&&<small role="status">{connected?'Waiting for response…':'Waiting for connection…'}</small>}
  </section>)}</article>
  <footer>{notice&&<p className="notice" role="status">{notice}</p>}
  {attachment!==null&&<div><label htmlFor="excerpt">{attachment.trim()?'Attachment preview':'Paste an excerpt'}</label><textarea id="excerpt" value={attachment} maxLength={8192} onChange={e=>setAttachment(e.target.value)}/><small>Included with the next message to the AI provider.</small><button onClick={()=>setAttachment(null)}>Remove</button></div>}
  <form onSubmit={e=>{e.preventDefault();if(ask.trim()&&!busy)submit(ask.trim(),mode,chat.turns.filter(t=>t.card).at(-1)?.card?.source??'','',(attachment??'').trim())}}>
  <label className="sr" htmlFor="ask">Message</label><textarea id="ask" placeholder="Ask about your code…" value={ask} onChange={e=>setAsk(e.target.value)} maxLength={8192}/>
  <div className="composer"><button type="button" onClick={()=>attach(true)}>Selection</button><button type="button" onClick={()=>attach(false)}>Page text</button>
  <select aria-label="Response type" value={mode} onChange={e=>setMode(e.target.value)}><option value="solve">Solve</option><option value="explain">Explain</option></select>
  {busy&&connected?<button type="button" onClick={()=>{const t=chat.turns.find(t=>t.question&&!t.done&&!t.error);if(t&&chat.session)client.current?.send(packet(chat.session.session_id,t.id,'turn.cancel',{}))}}>Cancel</button>:<button className="primary" type="submit" disabled={!connected||!ask.trim()}>Send</button>}</div></form>
  {!connected&&<button className="connect-link" onClick={()=>setPairing(true)}>Connect backend for AI chat</button>}</footer></>
}
