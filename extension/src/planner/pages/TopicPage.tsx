/** A topic in depth (the NotebookLM part): notes, sources and guide, flashcards, sandboxes, activity. */
import React,{useEffect,useRef,useState} from 'react'
import {db,now,revert,snapshot} from '../../study/db'
import {dayKey,label} from '../../study/dates'
import {makeGuide} from '../../study/api'
import {mastery,minutesByTopic} from '../../study/progress'
import {makeCard} from '../../study/records'
import {setStatus} from '../../study/rules'
import {addSource,deleteSource,pdfText,sourceText} from '../../study/sources'
import type {Status} from '../../study/types'
import {Markdown} from '../../markdown'
import type {Study} from '../data'
import {Empty,Icon,Ring,StatusPill,go,minutesText,pct,useToast} from '../ui'
import {InlineText} from './Roadmap'
import {AiCall} from '../ai'
import {describe} from './LogPage'

const TABS=['Notes','Sources','Flashcards','Sandboxes','Activity'] as const

export function TopicPage({study,id}:{study:Study;id:string}){
  const toast=useToast()
  const topic=study.topics.find(t=>t.id===id)
  const [tab,setTab]=useState<(typeof TABS)[number]>('Notes')
  const [notes,setNotes]=useState(topic?.notes??'')
  const [preview,setPreview]=useState(false)
  const saveTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  useEffect(()=>{setNotes(topic?.notes??'')},[id])
  if(!topic)return <Empty icon="search" title="Topic not found"><button onClick={()=>go('roadmap')}>Back to the roadmap</button></Empty>
  const module=study.topics.find(t=>t.id===topic.parentId)
  const m=mastery(topic.id,study.events,study.cards,study.at)
  const cards=study.cards.filter(c=>c.topicId===topic.id)
  const next=cards.filter(c=>!c.suspended).map(c=>c.due).sort((a,b)=>a-b)[0]
  const minutes=minutesByTopic(study.events).get(topic.id)??0
  function editNotes(value:string){
    setNotes(value)
    clearTimeout(saveTimer.current)
    saveTimer.current=setTimeout(()=>void db.topics.update(topic!.id,{notes:value.slice(0,20000),updated:now()}),500)
  }
  return <div className="topic-page">
    <a className="back" href="#/roadmap"><Icon name="left" size={14}/> {module?.title??'Roadmap'}</a>
    <header className="topic-head">
      <Ring value={m} size={64} stroke={7} label={pct(m)} title={`Mastery ${pct(m)}`}/>
      <div><InlineText value={topic.title} label={topic.title} className="topic-title" onSave={v=>void db.topics.update(topic.id,{title:v,updated:now()})}/>
        <p className="muted">{minutesText(minutes)} studied · planned {minutesText(topic.minutes)} · next revision {next?label(dayKey(next)):'not scheduled'}</p></div>
      <div className="topic-status"><StatusPill status={topic.status}/>
        <select aria-label="Topic status" value={topic.status} onChange={e=>void setStatus(topic.id,e.target.value as Status)}>
          <option value="todo">To learn</option><option value="learning">Learning</option><option value="revising">Revising</option><option value="mastered">Mastered</option></select></div>
    </header>
    {topic.why&&<p className="summary">{topic.why}</p>}
    <div className="tabs" role="tablist">{TABS.map(t=><button key={t} role="tab" aria-selected={tab===t} onClick={()=>setTab(t)}>{t}</button>)}</div>
    {tab==='Notes'&&<section className="card notes">
      <div className="card-head"><h2>Notes</h2><button className="ghost" onClick={()=>setPreview(p=>!p)}>{preview?'Edit':'Preview'}</button></div>
      {preview?<Markdown text={notes||'*No notes yet.*'} final/>
        :<textarea aria-label="Topic notes" value={notes} onChange={e=>editNotes(e.target.value)} placeholder="Write notes in Markdown. LaTeX ($x^2$) and tables work."/>}
    </section>}
    {tab==='Sources'&&<Sources study={study} topicId={topic.id} title={topic.title}/>}
    {tab==='Flashcards'&&<section className="card">
      <div className="card-head"><h2>Flashcards</h2><span className="muted">{cards.filter(c=>c.kind==='flashcard').length} cards · made from your chats or by you</span></div>
      <form className="add-card" onSubmit={async e=>{
        e.preventDefault()
        const form=e.currentTarget,data=new FormData(form)
        const front=String(data.get('front')).trim(),back=String(data.get('back')).trim()
        if(!front||!back)return
        const card=makeCard(topic,'flashcard',front,back,Date.now()+86_400_000)
        await db.cards.add(card);form.reset()
        toast('Flashcard added',()=>db.cards.delete(card.id))
      }}><input name="front" aria-label="Question" placeholder="Question" maxLength={300}/><input name="back" aria-label="Answer" placeholder="Answer" maxLength={600}/>
        <button className="primary"><Icon name="plus" size={16}/> Add</button></form>
      <ul className="flashcards">{cards.filter(c=>c.kind==='flashcard').map(c=><li key={c.id} className={c.suspended?'suspended':''}>
        <div><b>{c.front}</b><span>{c.back}</span></div>
        <span className="muted small">{c.suspended?'paused':`next ${label(dayKey(c.due))}`}</span>
        <button className="ghost small" onClick={()=>void db.cards.update(c.id,{suspended:!c.suspended,updated:now()})}>{c.suspended?'Resume':'Pause'}</button>
        <button className="ghost icon-only" aria-label={'Delete flashcard '+c.front} onClick={async()=>{const ch=await snapshot('cards',c.id);await db.cards.delete(c.id);toast('Flashcard deleted',()=>revert([ch]))}}><Icon name="trash" size={15}/></button>
      </li>)}</ul>
    </section>}
    {tab==='Sandboxes'&&<section className="card">
      <h2>Saved sandboxes</h2>
      {study.library.filter(l=>l.topicId===topic.id).length?<ul className="library-list">{study.library.filter(l=>l.topicId===topic.id).map(l=><li key={l.id}>
        <Icon name="code"/><b>{l.title}</b><span className="muted">{l.total?`${l.passed}/${l.total} cases`:'saved'}</span>
        <button className="ghost" onClick={()=>go('library',l.id)}>Open</button></li>)}</ul>
        :<p className="muted">When Run all cases passes in a chat about this topic, the sandbox is saved here for revision.</p>}
    </section>}
    {tab==='Activity'&&<section className="card">
      <h2>Activity</h2>
      <ul className="log-list">{study.events.filter(e=>e.topicId===topic.id&&!e.deleted).sort((a,b)=>b.ts-a.ts).slice(0,60).map(e=><li key={e.id}>
        <span className="muted small">{label(e.day,{month:'short',day:'numeric'})}</span><span>{describe(e)}</span></li>)}</ul>
    </section>}
  </div>
}

function Sources({study,topicId,title}:{study:Study;topicId:string;title:string}){
  const toast=useToast()
  const [text,setText]=useState('')
  const [name,setName]=useState('')
  const [busy,setBusy]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const topic=study.topics.find(t=>t.id===topicId)!
  const sources=study.sources.filter(s=>s.topicId===topicId).sort((a,b)=>b.created-a.created)
  async function upload(f:File){
    setBusy('Reading '+f.name+'…')
    try{
      const isPdf=f.type==='application/pdf'||/\.pdf$/i.test(f.name)
      const read=isPdf?await pdfText(await f.arrayBuffer()):{text:await f.text(),pages:undefined}
      await addSource(topicId,f.name.replace(/\.[^.]+$/,''),isPdf?'pdf':'text',read.text,read.pages)
      toast(`Added ${f.name}`)
    }catch(e){toast(String(e).replace(/^Error: /,''))}
    finally{setBusy('')}
  }
  return <>
    <section className="card">
      <div className="card-head"><h2>Sources</h2><span className="muted">Chats about this topic quote the best-matching passages and cite them.</span></div>
      <div className="source-add">
        <input aria-label="Source title" placeholder="Title (optional)" value={name} onChange={e=>setName(e.target.value)} maxLength={120}/>
        <textarea aria-label="Source text" placeholder="Paste notes, an article or a transcript…" value={text} onChange={e=>setText(e.target.value)}/>
        <div className="actions">
          <button className="primary" disabled={!text.trim()} onClick={async()=>{try{await addSource(topicId,name||'Notes','text',text);setText('');setName('');toast('Source added')}catch(e){toast(String(e).replace(/^Error: /,''))}}}>Add text</button>
          <button onClick={()=>file.current?.click()}><Icon name="upload" size={16}/> Upload PDF or text file</button>
          <input ref={file} type="file" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" aria-label="Choose a source file" style={{display:'none'}}
            onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void upload(f)}}/>
          {busy&&<span className="muted" role="status">{busy}</span>}
        </div>
      </div>
      <ul className="source-list">{sources.map(s=><li key={s.id}><Icon name="file"/><b>{s.title}</b>
        <span className="muted small">{s.kind.toUpperCase()}{s.pages?` · ${s.pages} pages`:''} · {s.chars<1000?`${s.chars} characters`:`${Math.round(s.chars/1000)}k characters`}</span>
        <button className="ghost icon-only" aria-label={'Remove source '+s.title} onClick={()=>void deleteSource(s.id)}><Icon name="trash" size={15}/></button></li>)}</ul>
    </section>
    {sources.length>0&&<section className="card guide">
      <div className="card-head"><h2><Icon name="sparkles"/> Topic guide</h2>
        <AiCall label={topic.guide?'Remake guide':'Make a guide from my sources'} run={async()=>{
          const texts=await Promise.all(sources.slice(0,6).map(async s=>`[Source: ${s.title}]\n${await sourceText(s.id,Math.floor(19000/Math.min(6,sources.length)))}`))
          const guide=await makeGuide(title,texts.join('\n\n').slice(0,19500))
          await db.topics.update(topicId,{guide:{...guide,made:Date.now()},updated:now()})
          toast('Guide ready')
        }}/></div>
      {topic.guide?<><Markdown text={topic.guide.summary} final/>
        {topic.guide.questions.length>0&&<><h3>Check yourself</h3><ol>{topic.guide.questions.map(q=><li key={q}>{q}</li>)}</ol></>}</>
        :<p className="muted">The guide summarises your sources and lists questions to test yourself (one AI message).</p>}
    </section>}
  </>
}
