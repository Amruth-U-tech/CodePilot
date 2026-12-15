/** The planner tab: sidebar navigation, goal header, pages, quick search (Ctrl+K) and toasts. */
import React,{useEffect,useMemo,useRef,useState} from 'react'
import {MotionConfig,motion} from 'motion/react'
import {setSettings} from '../study/db'
import {daysBetween,label} from '../study/dates'
import {dueQueue,goalProgress,streak} from '../study/progress'
import {replanIfNeeded} from '../study/rules'
import {Icon,Ring,Toasts,go,pct,useRoute} from './ui'
import {useStudy,topicsOf} from './data'
import type {Study} from './data'
import {Today} from './pages/Today'
import {Roadmap} from './pages/Roadmap'
import {Board} from './pages/Board'
import {Calendar} from './pages/Calendar'
import {TopicPage} from './pages/TopicPage'
import {Revise} from './pages/Revise'
import {LogPage} from './pages/LogPage'
import {Dashboard} from './pages/Dashboard'
import {Library} from './pages/Library'
import {SettingsPage} from './pages/SettingsPage'
import {Setup} from './pages/Setup'

const NAV=[['today','Today'],['roadmap','Roadmap'],['board','Board'],['calendar','Calendar'],['revise','Revise'],
  ['dashboard','Dashboard'],['log','Log'],['library','Library'],['settings','Settings']] as const
const COVERED=new Set(['today','roadmap','board','calendar','dashboard'])

function useTheme(){
  const [theme,setTheme]=useState(()=>{try{return localStorage.getItem('codepilot.theme')??''}catch{return ''}})
  useEffect(()=>{
    if(theme)document.documentElement.dataset.theme=theme;else delete document.documentElement.dataset.theme
    try{theme?localStorage.setItem('codepilot.theme',theme):localStorage.removeItem('codepilot.theme')}catch{/* private window */}
  },[theme])
  const dark=theme?theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches
  return {dark,toggle:()=>setTheme(dark?'light':'dark')}
}

function Cover({study}:{study:Study}){
  const goal=study.goal!
  const left=goal.deadline?daysBetween(study.today,goal.deadline):null
  const progress=goalProgress(topicsOf(study),study.events,study.cards,study.at)
  return <header className="cover" data-color={goal.color}>
    <div className="cover-art" aria-hidden="true"/>
    <div className="cover-body">
      <span className="cover-emoji" aria-hidden="true">{goal.emoji}</span>
      <div className="cover-text"><h1>{goal.title}</h1>
        <p>{goal.deadline?left!==null&&left>=0?`${left} day${left===1?'':'s'} left · ${label(goal.deadline,{month:'long',day:'numeric'})}`:'Deadline passed':'Open-ended goal'}
          {' · '}{goal.hoursPerDay} h/day</p></div>
      <Ring value={progress} size={64} stroke={7} label={pct(progress)} title={`Goal progress ${pct(progress)}`}/>
    </div>
  </header>
}

function Palette({study,onClose}:{study:Study;onClose:()=>void}){
  const [q,setQ]=useState('')
  const [index,setIndex]=useState(0)
  const items=useMemo(()=>[
    ...NAV.map(([page,name])=>({label:'Go to '+name,run:()=>go(page)})),
    {label:'Plan a new goal',run:()=>go('setup')},{label:'Start revision',run:()=>go('revise')},
    ...study.topics.filter(t=>t.parentId).map(t=>({label:'Topic: '+t.title,run:()=>go('topic',t.id)})),
  ].filter(i=>i.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0,12),[q,study.topics])
  return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <motion.div className="palette" role="dialog" aria-modal="true" aria-label="Quick search" initial={{opacity:0,scale:0.98}} animate={{opacity:1,scale:1}}>
      <div className="palette-input"><Icon name="search"/><input autoFocus aria-label="Search pages, topics and actions" placeholder="Search pages, topics and actions…" value={q}
        onChange={e=>{setQ(e.target.value);setIndex(0)}}
        onKeyDown={e=>{
          if(e.key==='ArrowDown'){e.preventDefault();setIndex(i=>Math.min(items.length-1,i+1))}
          if(e.key==='ArrowUp'){e.preventDefault();setIndex(i=>Math.max(0,i-1))}
          if(e.key==='Enter'&&items[index]){items[index].run();onClose()}
          if(e.key==='Escape')onClose()}}/></div>
      <ul role="listbox" aria-label="Results">{items.map((item,i)=><li key={item.label} role="option" aria-selected={i===index}
        onMouseEnter={()=>setIndex(i)} onClick={()=>{item.run();onClose()}}>{item.label}</li>)}
        {!items.length&&<li className="muted">No matches</li>}</ul>
    </motion.div></div>
}

function Shell({study}:{study:Study}){
  const route=useRoute()
  const theme=useTheme()
  const [palette,setPalette]=useState(false)
  const [menu,setMenu]=useState(false)
  const main=useRef<HTMLElement>(null)
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setPalette(p=>!p)}}
    window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
  },[])
  useEffect(()=>{main.current?.scrollTo({top:0});setMenu(false)},[route.page,route.arg])
  const goals=study.goals.filter(g=>!g.archived)
  const due=dueQueue(study.cards,study.today,Infinity).due
  const days=streak(study.events,study.today)
  const noGoal=!study.goal
  const page=noGoal&&!['setup','settings','log','library'].includes(route.page)?'welcome':route.page
  // The active goal's colour tints the whole planner (rings, bars, calendar, roadmap), not only its header.
  return <div className={'app'+(menu?' menu-open':'')} data-color={study.goal?.color??'green'}>
    <aside className="side" aria-label="Planner navigation">
      <div className="brand"><span className="mark" aria-hidden="true">⌁</span><b>CodePilot</b><span>Planner</span></div>
      {goals.length>0&&<label className="goal-switch"><span className="sr">Goal</span>
        <select aria-label="Goal" value={study.goal?.id??''} onChange={e=>void setSettings({activeGoal:e.target.value})}>
          {goals.map(g=><option key={g.id} value={g.id}>{g.emoji} {g.title}</option>)}</select></label>}
      <button className="new-goal" onClick={()=>go('setup')}><Icon name="plus" size={16}/> New goal</button>
      <nav>{NAV.map(([id,name])=><a key={id} href={'#/'+id} aria-current={route.page===id?'page':undefined}>
        <Icon name={id}/><span>{name}</span>{id==='revise'&&due>0&&<em aria-label={due+' due'}>{due}</em>}</a>)}</nav>
      <div className="side-foot">
        <span className="streak" title="Days in a row with study"><Icon name="flame" size={16}/> {days} day streak</span>
        <button className="ghost" onClick={()=>setPalette(true)} title="Quick search (Ctrl+K)"><Icon name="search" size={16}/> <kbd>Ctrl K</kbd></button>
        <button className="ghost icon-only" aria-label={theme.dark?'Light theme':'Dark theme'} onClick={theme.toggle}><Icon name={theme.dark?'today':'moon'} size={16}/></button>
      </div>
    </aside>
    <button className="menu-button ghost icon-only" aria-label="Menu" onClick={()=>setMenu(m=>!m)}><Icon name="menu"/></button>
    <main ref={main}>
      {study.goal&&COVERED.has(page)&&<Cover study={study}/>}
      <div className="page" key={page+route.arg}>
        {page==='welcome'?<Welcome/>
        :page==='today'?<Today study={study}/>
        :page==='roadmap'?<Roadmap study={study}/>
        :page==='board'?<Board study={study}/>
        :page==='calendar'?<Calendar study={study}/>
        :page==='topic'?<TopicPage study={study} id={route.arg}/>
        :page==='revise'?<Revise study={study}/>
        :page==='dashboard'?<Dashboard study={study}/>
        :page==='log'?<LogPage study={study}/>
        :page==='library'?<Library study={study} open={route.arg}/>
        :page==='settings'?<SettingsPage study={study}/>
        :page==='setup'?<Setup study={study}/>
        :<Today study={study}/>}
      </div>
    </main>
    {palette&&<Palette study={study} onClose={()=>setPalette(false)}/>}
  </div>
}

function Welcome(){
  return <section className="welcome">
    <motion.div className="hero" initial={{opacity:0,y:14}} animate={{opacity:1,y:0}}>
      <span className="hero-emoji" aria-hidden="true">🗺️</span>
      <h1>Plan your studies</h1>
      <p>Tell CodePilot your goal and deadline. It builds a roadmap, fills your calendar, logs what you study in any chat and brings topics back for revision right before you would forget them.</p>
      <button className="primary big" onClick={()=>go('setup')}><Icon name="sparkles"/> Plan a goal</button>
    </motion.div>
    <div className="features">
      {[['roadmap','Roadmap and calendar','Modules, topics and daily tasks that fit your hours.'],['log','Automatic log','Chats, runs and test cases are recorded for you, and you can edit any entry.'],
        ['revise','Spaced revision','Quizzes, flashcards and saved sandboxes, scheduled with FSRS.'],['dashboard','Progress','Streaks, mastery and an on-track meter for your deadline.']]
        .map(([icon,title,text])=><div key={icon} className="feature"><Icon name={icon} size={22}/><h3>{title}</h3><p>{text}</p></div>)}
    </div>
  </section>
}

export function App(){
  const study=useStudy()
  useEffect(()=>{void replanIfNeeded().catch(error=>console.error('CodePilot re-plan:',error))},[])
  return <MotionConfig reducedMotion="user"><Toasts>{study?<Shell study={study}/>:<div className="loading" role="status">Opening your planner…</div>}</Toasts></MotionConfig>
}
