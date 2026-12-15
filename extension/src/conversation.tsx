import React,{useEffect,useReducer,useRef,useState} from 'react'
import {Client,endSession,health as probe,openSession,packet} from './client'
import type {Health,Packet} from './client'
import {capture} from './content'
import {imageFrom,prepare} from './image'
import type {Picture} from './image'
import {Markdown} from './markdown'
import {digest,execute,stop} from './sandbox/controller'
import {addMemories,saveMemory,saveSettings} from './settings'
import type {Memory,Settings,Style} from './settings'
import {SettingsPanel} from './settings-panel'
import {activeCard,compactHistory,event,fresh,index,liveIds,persist,remember,seal,touch,trim,uid} from './store'
import type {Card,Chat,Run,State,Turn} from './store'
import {runCases} from './suite'
import {Expired,Workspace,Progress} from './workspace'
import * as study from './study/chat-bridge'
import {replanIfNeeded,keepSandbox} from './study/rules'
import {addSource,fitContext,grounding,searchSources} from './study/sources'
import {loadSummary} from './study/summary'
import {TodayStrip} from './today-strip'

const CHAT_LIMIT=50
/** Study time is counted in half-minute steps while the panel is visible and in use. */
const TICK_MS=30_000,IDLE_MS=120_000
const when=(ts?:number)=>ts?new Date(ts).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):''
/** The sandbox's name in the index bar: the AI's title, else the question that produced it. */
function labelOf(chat:Chat,c:Card){
  const asked=chat.turns.find(t=>t.card===c)?.question.trim()
  const text=c.title||(asked?asked.replace(/\s+/g,' '):'')||'Scratchpad'
  return text.length>34?text.slice(0,33)+'…':text
}
// With nothing typed, an attachment alone is enough to ask.
function defaultQuestion(mode:string,picture:boolean){
  if(picture)return mode==='explain'?'Explain what is in my screenshot.':'Solve the problem in my screenshot.'
  return mode==='explain'?'Explain this page excerpt.':'Help me solve this problem.'
}

export function Conversation({initial,initialSettings,initialMemory}:{initial:State;initialSettings:Settings;initialMemory:Memory[]}){
  const state=useRef(initial).current
  const [,refresh]=useReducer(n=>n+1,0)
  const [status,setStatus]=useState('Local only')
  const [notice,setNotice]=useState('')
  const [code,setCode]=useState('')
  const [ask,setAsk]=useState('')
  const [mode,setMode]=useState('solve')
  const [settings,setSettings]=useState(initialSettings)
  const [style,setStyle]=useState<Style>(initialSettings.style)
  const [memory,setMemory]=useState(initialMemory)
  const [server,setServer]=useState<Health|null>(null)
  const [panel,setPanel]=useState<'chat'|'settings'|'history'>('chat')
  const [query,setQuery]=useState('')
  const [attachment,setAttachment]=useState<string|null>(null)
  const [picture,setPicture]=useState<Picture|null>(null)
  const [dragging,setDragging]=useState(false)
  const [progress,setProgress]=useState<Progress|null>(null)
  const [pairing,setPairing]=useState(false)
  const client=useRef<Client|null>(null)
  const opening=useRef(false)
  const saving=useRef(false)
  const pendingSave=useRef<State|null>(null)
  const picker=useRef<HTMLInputElement>(null)
  const sending=useRef(false)
  const lastActive=useRef(0)
  const answered=useRef(new Set<string>())
  const live=useRef({settings,memory})
  live.current={settings,memory}
  const chat=state.chats.find(c=>c.id===state.current)!
  const connected=status==='Connected'
  const open=server!==null&&!server.pairing_required
  const busy=chat.turns.some(t=>t.question&&!t.done&&!t.error)
  const ready=!!(ask.trim()||attachment?.trim()||picture)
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
        await persist(snapshot)
      }
    }catch{setNotice('Browser storage is full. Delete older chats in Chats to save new edits.')}
    finally{saving.current=false}
  }
  // Learn what kind of server this is: public (no pairing code) or private (pairing code).
  useEffect(()=>{
    let current=true
    setServer(null)
    probe(settings.server).then(h=>{if(current)setServer(h)}).catch(()=>{if(current)setServer(null)})
    return ()=>{current=false}
  },[settings.server])
  async function connect(pairingCode?:string){
    if(opening.current)return
    opening.current=true
    setStatus('Connecting')
    try{
      const session=await openSession(live.current.settings.server,{pairing:pairingCode,ownKey:live.current.settings.ownKey})
      chat.session=session;chat.seq=0;delete chat.outbox
      for(const t of chat.turns)if(!t.done&&t.question){
        t.done=true
        if(!t.answer&&!t.explanation&&!t.error)t.error='The connection was reset before the answer arrived. Please ask again.'
      }
      setCode('');setPairing(false);save()
    }catch(e){setStatus('Offline');setNotice(String(e).replace(/^Error: /,''))}
    finally{opening.current=false}
  }
  function receive(p:Packet){
    const isNew=!!p.seq&&p.seq>chat.seq
    event(chat,p)
    if(isNew)followStudy(p)
    if(p.type==='memory.saved'&&live.current.settings.memoryOn&&Array.isArray(p.payload.items)){
      const next=addMemories(live.current.memory,p.payload.items)
      if(next.length!==live.current.memory.length){
        setMemory(next);void saveMemory(next)
        setNotice('Memory updated: '+p.payload.items.join('; '))
      }
    }
    save()
  }
  /** Chat events that feed the study log (topic, flashcards, answers). */
  function followStudy(p:Packet){
    if(p.type==='study.signal')void study.signal(chat,p.turn_id,p.payload).then(id=>{if(id&&id!==chat.topicId){chat.topicId=id;save()}})
    if(p.type==='turn.done'){
      const t=chat.turns.find(x=>x.id===p.turn_id)
      if(t?.question&&!answered.current.has(t.id)){answered.current.add(t.id);void study.answered(chat,t)}
    }
  }
  // Once a day: move unfinished planner tasks forward (no-op when switched off).
  useEffect(()=>{void replanIfNeeded().catch(error=>console.error('CodePilot re-plan:',error))},[])
  // Study clock: minutes count toward the chat's topic while the panel is visible and in use.
  useEffect(()=>{
    const active=()=>{lastActive.current=Date.now()}
    const events=['keydown','pointerdown','wheel'] as const
    for(const e of events)window.addEventListener(e,active,{passive:true,capture:true})
    const timer=setInterval(()=>{
      if(document.visibilityState==='visible'&&Date.now()-lastActive.current<IDLE_MS)void study.studied(chat,TICK_MS/60_000)
    },TICK_MS)
    return ()=>{clearInterval(timer);for(const e of events)window.removeEventListener(e,active,{capture:true})}
  },[chat.id])
  useEffect(()=>{
    setAttachment(null);setPicture(null);setAsk('');setPairing(false)
    if(!chat.session){
      setStatus('Local only')
      if(open)void connect()
      return
    }
    const transport=new Client(chat.session,()=>chat.seq,receive,s=>{
      setStatus(s)
      if(s==='Connected'&&chat.outbox)transport.send(chat.outbox)
      // Public servers may restart (free hosting); history lives here, so simply open a new session.
      if(s==='Session expired'&&open){delete chat.session;save()}
    })
    client.current=transport
    transport.connect()
    return ()=>{transport.close();client.current=null}
  },[chat.id,chat.session?.session_id,open])
  function switchTo(id:string){state.current=id;setPanel('chat');save()}
  function create(){
    if(state.chats.length>=CHAT_LIMIT){setNotice('Delete an older chat (Chats) before starting another.');return}
    const next=fresh();state.chats.push(next);switchTo(next.id)
  }
  function remove(id:string){
    const target=state.chats.find(c=>c.id===id)
    if(!target||!window.confirm(`Delete "${target.title}" and its code and run history?`))return
    if(progress&&target.turns.some(t=>t.card?.id===progress.id))stop()
    if(target.id===chat.id)client.current?.close()
    if(target.session)endSession(target.session).catch(()=>{})
    state.chats=state.chats.filter(c=>c.id!==id)
    if(!state.chats.length)state.chats.push(fresh())
    if(!state.chats.some(c=>c.id===state.current))state.current=state.chats[0].id
    save()
  }
  async function applySettings(next:Settings){
    const reconnect=next.server!==settings.server||JSON.stringify(next.ownKey)!==JSON.stringify(settings.ownKey)
    setSettings(next);setStyle(next.style)
    try{await saveSettings(next)}catch{setNotice('Could not save settings in this browser.')}
    if(reconnect){
      client.current?.close()
      for(const c of state.chats){if(c.session){endSession(c.session).catch(()=>{});delete c.session;c.seq=0}}
      save()
    }
  }
  function changeMemory(next:Memory[]){setMemory(next);void saveMemory(next)}
  /**
   * Send a turn. It carries the plan summary (when sharing is on) and, for a chat with a topic,
   * the best-matching passages from that topic's sources.
   */
  async function submit(question:string,kind:string,source:string,evidence='',context='',image:Picture|null=null){
    const transport=client.current,session=chat.session
    if(!session||!transport||sending.current)return
    sending.current=true
    try{
      const turn:Turn={id:uid(),question,answer:'',error:'',explanation:''}
      if(context)turn.context=context
      if(image)turn.image=image.thumb
      const plan=await loadSummary(chat.topicId??'').catch(()=>null)
      const hits=chat.topicId&&kind!=='review'?await searchSources(chat.topicId,`${question} ${context.slice(0,300)}`).catch(()=>[]):[]
      if(client.current!==transport)return
      const p=packet(session.session_id,turn.id,'turn.submit',{text:question,context:fitContext(context,grounding(hits)),source,mode:kind,evidence,style,
        history:compactHistory(chat),memory:settings.memoryOn?memory.map(m=>m.text):[],...(image?{image:image.data}:{}),...(plan?{plan}:{})})
      transport.send(p);chat.outbox=p
      chat.turns.push(turn)
      chat.updated=Date.now()
      if(chat.title==='New chat'||chat.title==='New workspace')chat.title=question.slice(0,48)
      save();setAsk('');setAttachment(null);setPicture(null);setNotice('')
      void study.asked(chat,turn)
    }catch(e){setNotice(String(e))}
    finally{sending.current=false}
  }
  function send(){
    if(busy||!connected||!ready)return
    const context=(attachment??'').trim()
    void submit(ask.trim()||defaultQuestion(mode,!!picture),mode,activeCard(chat)?.source??'','',context,picture)
  }
  async function addPicture(file:Blob|null){
    if(!file)return
    try{setPicture(await prepare(file));setNotice('')}catch(e){setNotice(String(e).replace(/^Error: /,''))}
  }
  async function run(t:Turn){
    const c=t.card!
    const {source,stdin,revision}=c
    try{
      const snapshot={source,stdin,revision,id:uid(),digest:await digest(source)}
      c.pendingRun=snapshot;seal(c);save()
      const result=await execute(source,stdin,(state,stdout,stderr)=>setProgress({id:c.id,state,stdout,stderr}))
      const done={...result,...snapshot}
      remember(c,done)
      delete c.pendingRun
      void study.ran(chat,c,done)
      chat.updated=Date.now()
      save()
    }catch(e){delete c.pendingRun;save();setNotice(String(e))}finally{setProgress(null)}
  }
  /** One Run gesture runs every test case, each in its own fresh sandbox, one after another. */
  async function runAll(t:Turn){
    const c=t.card!
    const cases=c.tests??[]
    if(!cases.length)return
    const {source,revision}=c
    try{
      const snapshot={source,stdin:'',revision,id:uid(),digest:await digest(source)}
      c.pendingRun=snapshot;seal(c);save()
      const done={...await runCases(source,cases,(state,stdout,stderr)=>setProgress({id:c.id,state,stdout,stderr})),...snapshot}
      remember(c,done)
      delete c.pendingRun
      void study.casesRan(chat,c,done)
      chat.updated=Date.now()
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
        void submit('Explain run from revision '+r.revision,'review',r.source,evidence)
      }
    }catch(e){setNotice(String(e))}
  }
  async function attach(selected:boolean){
    try{setAttachment(await capture(selected));setNotice('')}catch{setNotice('Page text unavailable. Select visible lesson text or paste an excerpt below.');setAttachment('')}
  }
  /** Take the learner back to an indexed sandbox: scroll to it and highlight it briefly. */
  function jump(id:string){
    chat.active=id;save()
    requestAnimationFrame(()=>{
      const el=document.getElementById('sandbox-'+id)
      if(!el)return
      el.scrollIntoView({behavior:'smooth',block:'start'})
      el.classList.remove('flash');void el.offsetWidth;el.classList.add('flash')
    })
  }
  function reopen(c:Card){index(chat,c);jump(c.id)}
  /** The learner picked the chat's topic (it sticks), or went back to automatic. */
  function chooseTopic(id:string){
    chat.topicId=id||undefined;chat.topicLocked=!!id
    if(id)void study.retag(chat,id)
    save()
  }
  /** Keep a sandbox in the topic's Library (it never expires). */
  async function pin(c:Card){
    if(!chat.topicId)return
    const suite=c.runs.filter(r=>r.cases&&r.revision===c.revision).at(-1)
    const passed=suite?.cases?.filter(x=>x.passed).length??0
    const item=await keepSandbox(chat.topicId,{title:c.title??'',source:c.source,stdin:c.stdin,tests:c.tests??[],chatId:chat.id,passed,total:suite?.cases?.length??0})
      .catch(()=>null)
    setNotice(item?'Saved to the Library in your planner.':'Could not save this sandbox.')
  }
  async function saveExcerpt(){
    if(!chat.topicId||!attachment?.trim())return
    try{await addSource(chat.topicId,'Page excerpt · '+new Date().toLocaleDateString(),'page',attachment);setNotice('Saved to this topic\'s sources.')}
    catch(e){setNotice(String(e).replace(/^Error: /,''))}
  }
  const chats=[...state.chats].sort((a,b)=>(b.updated??0)-(a.updated??0)).filter(c=>c.title.toLowerCase().includes(query.trim().toLowerCase()))
  const sandboxes=liveIds(chat).map(id=>chat.turns.find(t=>t.card?.id===id)?.card).filter((c):c is Card=>!!c)
  const current=activeCard(chat)
  return <><header className="mast"><div className="identity"><span className="mark" aria-hidden="true">⌁</span><h1>CodePilot</h1></div>
    <button onClick={()=>open?setPanel('settings'):setPairing(!pairing)} className="connection"><i className={connected?'online':''}/>{status}</button></header>
  {pairing&&<form className="pair" onSubmit={e=>{e.preventDefault();void connect(code.trim())}}><label>Backend pairing code<input type="password" autoComplete="off" value={code} onChange={e=>setCode(e.target.value)} required/></label><button>Connect</button><small>AI chat uses hosted models (your own key if you add one in Settings, otherwise the server's). Python always runs locally.</small></form>}
  <nav><button aria-label="Chat history" onClick={()=>setPanel(panel==='history'?'chat':'history')}>Chats</button>
    <select aria-label="Conversation" value={chat.id} onChange={e=>switchTo(e.target.value)}>{state.chats.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>
    <button onClick={create}>New</button><button aria-label="Settings" title="Settings" onClick={()=>setPanel(panel==='settings'?'chat':'settings')}>⚙</button></nav>
  {panel==='chat'&&<TodayStrip topicId={chat.topicId} locked={chat.topicLocked} onTopic={chooseTopic}/>}
  {panel==='chat'&&sandboxes.length>0&&<div className="sandboxes" role="toolbar" aria-label="Sandboxes in this chat">
    <small title="The 3 newest sandboxes in this chat. Click one to go back to it.">Sandboxes</small>
    {sandboxes.map((c,i)=>{const name=labelOf(chat,c);return <button key={c.id} aria-pressed={current?.id===c.id} title={'Go back to '+name}
      aria-label={`Sandbox ${i+1}: ${name}`} onClick={()=>jump(c.id)}>{i+1} · {name}</button>})}</div>}
  {panel==='settings'?<SettingsPanel settings={settings} memory={memory} health={server} onSave={next=>void applySettings(next)} onMemory={changeMemory} onClose={()=>setPanel('chat')}/>
  :panel==='history'?<section className="history" aria-label="Chat history list">
    <header className="settings-head"><h2>Chats</h2><button onClick={()=>setPanel('chat')}>Close</button></header>
    <input aria-label="Search chats" placeholder="Search chats" value={query} onChange={e=>setQuery(e.target.value)}/>
    <ul>{chats.map(c=><li key={c.id} className={c.id===chat.id?'current':''}>
      <button className="chat-link" onClick={()=>switchTo(c.id)}><strong>{c.title}</strong><small>{when(c.updated)} · {c.turns.filter(t=>t.question).length} messages</small></button>
      <button aria-label={'Delete '+c.title} onClick={()=>remove(c.id)}>Delete</button></li>)}</ul>
    <p className="muted">Chats are saved in this browser only.</p></section>
  :<article>{chat.turns.map(t=>{const final=!!(t.done||t.error);const c=t.card;return <section key={t.id} className="turn">
    {t.question&&<div className="question"><p>{t.question}</p>
      {t.image&&<img className="shot" src={t.image} alt="Attached screenshot"/>}
      {t.context&&<details><summary>Page text sent</summary><p className="excerpt">{t.context}</p></details>}</div>}
    {t.answer&&<div className="answer"><Markdown text={t.answer} final={final}/></div>}
    {c&&(c.expired?<Expired key={c.id} card={c} label={labelOf(chat,c)} reopen={()=>reopen(c)} notice={setNotice}/>
      :<Workspace key={c.id} card={c} label={labelOf(chat,c)} save={save} touch={()=>touch(chat,c)} run={()=>run(t)} runAll={()=>runAll(t)} stop={stop}
        pin={chat.topicId&&c.source.trim()?()=>void pin(c):undefined}
        review={r=>review(t,r)} progress={progress} connected={connected&&!busy} notice={setNotice}/>)}
    {t.explanation&&<div className="explanation"><h2>Explanation</h2><Markdown text={t.explanation} final={final}/></div>}
    {t.error&&<p role="alert" className="err">{t.error}</p>}
    {t.question&&!t.done&&!t.error&&<small role="status">{connected?'Waiting for response…':'Waiting for connection…'}</small>}
  </section>})}</article>}
  <footer className={dragging?'drop':''} onPaste={e=>{const file=imageFrom(e.clipboardData?.items);if(file){e.preventDefault();void addPicture(file)}}}
    onDragOver={e=>{if(Array.from(e.dataTransfer.items).some(i=>i.kind==='file')){e.preventDefault();setDragging(true)}}}
    onDragLeave={()=>setDragging(false)}
    onDrop={e=>{const file=imageFrom(e.dataTransfer.items);setDragging(false);if(file){e.preventDefault();void addPicture(file)}}}>
  {notice&&<p className="notice" role="status">{notice}</p>}
  {picture&&<figure className="attach-shot"><img src={picture.thumb} alt="Screenshot to send"/><figcaption>Screenshot · sent with your next message
    <button type="button" aria-label="Remove screenshot" onClick={()=>setPicture(null)}>Remove</button></figcaption></figure>}
  {attachment!==null&&<div><label htmlFor="excerpt">{attachment.trim()?'Attachment preview':'Paste an excerpt'}</label><textarea id="excerpt" value={attachment} maxLength={8192} onChange={e=>setAttachment(e.target.value)}/><small>Included with the next message to the AI provider.</small><button onClick={()=>setAttachment(null)}>Remove</button>
    {chat.topicId&&attachment.trim()&&<button onClick={()=>void saveExcerpt()}>Save to topic</button>}</div>}
  <form onSubmit={e=>{e.preventDefault();send()}}>
  <label className="sr" htmlFor="ask">Message</label><textarea id="ask" placeholder="Ask anything, or paste a screenshot (Enter sends, Shift+Enter adds a line)" value={ask} onChange={e=>setAsk(e.target.value)} maxLength={8192}
    onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();e.currentTarget.form?.requestSubmit()}}}/>
  <div className="composer"><button type="button" onClick={()=>attach(true)}>Selection</button><button type="button" onClick={()=>attach(false)}>Page text</button>
  <button type="button" title="Attach a screenshot (you can also paste or drop one)" onClick={()=>picker.current?.click()}>Screenshot</button>
  <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label="Choose a screenshot" style={{display:'none'}}
    onChange={e=>{void addPicture(e.target.files?.[0]??null);e.target.value=''}}/>
  <select aria-label="Response type" value={mode} onChange={e=>setMode(e.target.value)}><option value="solve">Solve</option><option value="explain">Explain</option></select>
  <select aria-label="Answer style" value={style} onChange={e=>setStyle(e.target.value as Style)}><option value="quick">Quick</option><option value="detailed">Detailed</option><option value="teach">Teach me</option></select>
  {busy&&connected?<button type="button" onClick={()=>{const t=chat.turns.find(t=>t.question&&!t.done&&!t.error);if(t&&chat.session)client.current?.send(packet(chat.session.session_id,t.id,'turn.cancel',{}))}}>Cancel</button>:<button className="primary" type="submit" disabled={!connected||!ready}>Send</button>}</div></form>
  {!connected&&(open?<small className="connect-link" role="status">Connecting to the CodePilot server… (a sleeping free server can take a minute)</small>
    :<button className="connect-link" onClick={()=>setPairing(true)}>Connect backend for AI chat</button>)}</footer></>
}
