/**
 * New goal wizard: 1) the goal, deadline and hours; 2) the syllabus (text, PDF or screenshot);
 * 3) the AI roadmap to edit before it fills the calendar. "Start without AI" skips the AI.
 * Every step can be revisited from the step bar or Back, even while the AI is still working.
 */
import React,{useRef,useState} from 'react'
import {motion} from 'motion/react'
import {addDays,daysBetween,isDay,weekday} from '../../study/dates'
import {makeRoadmap} from '../../study/api'
import {createGoal} from '../../study/plan'
import type {DraftModule,GoalForm,Roadmap} from '../../study/plan'
import {pdfText} from '../../study/sources'
import {prepare} from '../../image'
import type {Picture} from '../../image'
import type {Study} from '../data'
import {Icon,go,minutesText,useToast} from '../ui'
import {AiCall} from '../ai'
import {ColorPicker,DaysPicker} from '../pickers'

const EMOJIS=['🎯','🚀','📚','🧠','💻','🧮','🧪','🏆','📝','🌱']
const blankRoadmap=(title:string):Roadmap=>({title,summary:'',tips:[],modules:[{title:'Getting started',topics:[{title:'First topic',minutes:60,why:'',kind:'learn'}]}]})
const STEPS=['Goal','Syllabus','Roadmap']

/** Study minutes available from today to the deadline (0 when open-ended). */
export function available(form:GoalForm,today:string){
  if(!form.deadline||!isDay(form.deadline)||form.deadline<today)return 0
  let days=0
  for(let d=today;d<=form.deadline;d=addDays(d,1))if(form.studyDays.includes(weekday(d)))days++
  return Math.round(days*form.hoursPerDay*60)
}

/** How the goal header will look, so the chosen icon and colour are visible right away. */
function Preview({form}:{form:GoalForm}){
  return <div className="goal-preview cover" data-color={form.color} aria-label="Preview of the goal header">
    <div className="cover-art" aria-hidden="true"/>
    <div className="cover-body"><span className="cover-emoji" aria-hidden="true">{form.emoji}</span>
      <div className="cover-text"><h1>{form.title.trim()||'Your goal'}</h1><p>{form.deadline&&isDay(form.deadline)?`Due ${form.deadline}`:'Open-ended'} · {form.hoursPerDay} h/day</p></div></div>
  </div>
}

export function Setup({study}:{study:Study}){
  const toast=useToast()
  const [step,setStep]=useState(1)
  const [form,setForm]=useState<GoalForm>({title:'',emoji:'🎯',color:'green',deadline:addDays(study.today,28),hoursPerDay:1.5,studyDays:[1,2,3,4,5,6],level:'beginner'})
  const [syllabus,setSyllabus]=useState('')
  const [picture,setPicture]=useState<Picture|null>(null)
  const [reading,setReading]=useState('')
  const [roadmap,setRoadmap]=useState<Roadmap|null>(null)
  const [saving,setSaving]=useState(false)
  // Each AI request gets a number; leaving the step makes an answer that arrives later stale.
  const request=useRef(0)
  const pdf=useRef<HTMLInputElement>(null),shot=useRef<HTMLInputElement>(null)
  const goalValid=form.title.trim().length>0&&form.hoursPerDay>=0.25&&form.studyDays.length>0&&(!form.deadline||(isDay(form.deadline)&&form.deadline>=study.today))
  const capacity=available(form,study.today)
  const planned=roadmap?roadmap.modules.reduce((s,m)=>s+m.topics.reduce((t,x)=>t+x.minutes,0),0):0
  const reachable=(n:number)=>n===1||(n===2&&goalValid)||(n===3&&goalValid&&!!roadmap)
  function goTo(n:number){if(reachable(n)){request.current++;setStep(n)}}
  async function generate(){
    const mine=++request.current
    const result=await makeRoadmap({goal:form.title.trim(),deadline:form.deadline,hours_per_day:form.hoursPerDay,study_days:form.studyDays,level:form.level,
      syllabus:syllabus.slice(0,20000),...(picture?{image:picture.data}:{})})
    if(mine!==request.current)return
    setRoadmap(result);setStep(3)
  }
  function editModule(m:number,patch:Partial<DraftModule>){setRoadmap(r=>r&&{...r,modules:r.modules.map((x,i)=>i===m?{...x,...patch}:x)})}
  async function save(){
    if(!roadmap)return
    setSaving(true)
    try{
      const clean={...roadmap,modules:roadmap.modules.map(m=>({...m,title:m.title.trim()||'Module',topics:m.topics.filter(t=>t.title.trim())})).filter(m=>m.topics.length)}
      const {goal,overflowMinutes}=await createGoal({...form,title:form.title.trim()},clean)
      toast(overflowMinutes?`Plan created. It needs about ${minutesText(overflowMinutes)} more than your schedule allows before the deadline.`:`Plan created for ${goal.title}`)
      go('today')
    }catch(e){toast(String(e));setSaving(false)}
  }
  const enter={initial:{opacity:0,x:16},animate:{opacity:1,x:0}}
  return <div className="setup">
    <ol className="steps" aria-label="Steps">{STEPS.map((s,i)=><li key={s} className={step===i+1?'on':step>i+1?'done':''}>
      <button className="ghost" disabled={!reachable(i+1)} aria-current={step===i+1?'step':undefined} onClick={()=>goTo(i+1)}>
        <span>{step>i+1?<Icon name="check" size={14}/>:i+1}</span>{s}</button></li>)}</ol>
    {step===1&&<motion.section key="goal" className="card form wizard" {...enter}>
      <h2>What are you working toward?</h2>
      <Preview form={form}/>
      <label>Goal <input autoFocus value={form.title} maxLength={80} placeholder="e.g. Crack DSA interviews, Calculus final, Learn Python" onChange={e=>setForm({...form,title:e.target.value})}/></label>
      <fieldset className="emoji-pick"><legend>Icon</legend>{EMOJIS.map(e=><button type="button" key={e} aria-pressed={form.emoji===e} onClick={()=>setForm({...form,emoji:e})}>{e}</button>)}</fieldset>
      <ColorPicker value={form.color} onChange={color=>setForm({...form,color})}/>
      <div className="row">
        <label>Deadline <input type="date" value={form.deadline} min={study.today} onChange={e=>setForm({...form,deadline:e.target.value})}/>
          <small className="muted">{form.deadline&&isDay(form.deadline)?`${daysBetween(study.today,form.deadline)} days from today`:'Leave empty for an open-ended goal'}</small></label>
        <label>Hours per day <input type="number" min={0.25} max={16} step={0.25} value={form.hoursPerDay} onChange={e=>setForm({...form,hoursPerDay:Number(e.target.value)})}/></label>
        <label>Level <select value={form.level} onChange={e=>setForm({...form,level:e.target.value as GoalForm['level']})}>
          <option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option></select></label>
      </div>
      <DaysPicker value={form.studyDays} onChange={studyDays=>setForm({...form,studyDays})}/>
      {capacity>0&&<p className="muted">About {minutesText(capacity)} of study time before the deadline.</p>}
      <div className="actions"><button className="primary" disabled={!goalValid} onClick={()=>goTo(2)}>Next <Icon name="right" size={16}/></button></div>
    </motion.section>}
    {step===2&&<motion.section key="syllabus" className="card form wizard" {...enter}>
      <h2>What should the plan cover?</h2>
      <p className="muted">Paste a syllabus, course outline or list of topics, upload a PDF, or attach a screenshot. Leave it empty and the AI plans from your goal.</p>
      <textarea aria-label="Syllabus" value={syllabus} maxLength={20000} placeholder="e.g. Arrays, strings, hashing, two pointers, sliding window, recursion, trees…" onChange={e=>setSyllabus(e.target.value)}/>
      <div className="actions">
        <button onClick={()=>pdf.current?.click()}><Icon name="file" size={16}/> Add a PDF</button>
        <button onClick={()=>shot.current?.click()}><Icon name="upload" size={16}/> Add a screenshot</button>
        <input ref={pdf} type="file" accept="application/pdf,.pdf" aria-label="Choose a syllabus PDF" style={{display:'none'}} onChange={async e=>{
          const f=e.target.files?.[0];e.target.value='';if(!f)return
          setReading('Reading '+f.name+'…')
          try{const {text}=await pdfText(await f.arrayBuffer(),40);setSyllabus(s=>(s?s+'\n\n':'')+text.slice(0,20000-s.length-2))}
          catch{toast('That PDF could not be read. Paste the text instead.')}finally{setReading('')}}}/>
        <input ref={shot} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a syllabus screenshot" style={{display:'none'}} onChange={async e=>{
          const f=e.target.files?.[0];e.target.value='';if(!f)return
          try{setPicture(await prepare(f))}catch(err){toast(String(err).replace(/^Error: /,''))}}}/>
        {reading&&<span className="muted" role="status">{reading}</span>}
      </div>
      {picture&&<figure className="attach-shot"><img src={picture.thumb} alt="Syllabus screenshot"/><figcaption>Screenshot attached
        <button className="ghost" onClick={()=>setPicture(null)}>Remove</button></figcaption></figure>}
      <div className="actions">
        <button className="ghost" onClick={()=>goTo(1)}><Icon name="left" size={16}/> Back</button>
        <AiCall primary label={roadmap?'Build a new roadmap':'Build my roadmap'} run={generate}/>
        {roadmap?<button onClick={()=>goTo(3)}>Back to my roadmap <Icon name="right" size={16}/></button>
          :<button onClick={()=>{request.current++;setRoadmap(blankRoadmap(form.title));setStep(3)}}>Start without AI</button>}
      </div>
    </motion.section>}
    {step===3&&roadmap&&<motion.section key="roadmap" className="card form wizard" {...enter}>
      <h2>Your roadmap</h2>
      {roadmap.summary&&<p>{roadmap.summary}</p>}
      <p className={'muted'+(capacity&&planned>capacity?' warn-text':'')}>Planned study time: <b>{minutesText(planned)}</b>{capacity?` of ${minutesText(capacity)} available before the deadline`:''}.
        Each topic's number is the study time in minutes the AI estimates; long topics are split across days. Edit anything before saving.</p>
      <ol className="draft-modules">{roadmap.modules.map((m,mi)=><li key={mi}>
        <div className="draft-module-head"><input aria-label={`Module ${mi+1} title`} value={m.title} maxLength={80} onChange={e=>editModule(mi,{title:e.target.value})}/>
          <span className="muted small">{minutesText(m.topics.reduce((s,t)=>s+t.minutes,0))}</span>
          <button className="ghost icon-only" aria-label={`Remove module ${m.title}`} onClick={()=>setRoadmap({...roadmap,modules:roadmap.modules.filter((_,i)=>i!==mi)})}><Icon name="trash" size={15}/></button></div>
        <div className="draft-topic draft-head" aria-hidden="true"><span>Topic</span><span>Study time</span><span>Type</span><span/></div>
        <ul>{m.topics.map((t,ti)=><li key={ti} className="draft-topic">
          <input aria-label={`Topic title ${t.title}`} value={t.title} maxLength={80} onChange={e=>editModule(mi,{topics:m.topics.map((x,i)=>i===ti?{...x,title:e.target.value}:x)})}/>
          <label className="with-unit" title={minutesText(t.minutes)}><input aria-label={`Minutes for ${t.title}`} type="number" min={15} max={600} step={5} value={t.minutes}
            onChange={e=>editModule(mi,{topics:m.topics.map((x,i)=>i===ti?{...x,minutes:Math.max(15,Math.min(600,Number(e.target.value)||15))}:x)})}/><span>min</span></label>
          <select aria-label={`Kind of ${t.title}`} value={t.kind} onChange={e=>editModule(mi,{topics:m.topics.map((x,i)=>i===ti?{...x,kind:e.target.value as typeof t.kind}:x)})}>
            <option value="learn">Learn</option><option value="practice">Practice</option><option value="project">Project</option></select>
          <button className="ghost icon-only" aria-label={`Remove topic ${t.title}`} onClick={()=>editModule(mi,{topics:m.topics.filter((_,i)=>i!==ti)})}><Icon name="x" size={15}/></button>
          {(t.why||t.minutes>=60)&&<small className="muted">{t.minutes>=60?`≈ ${minutesText(t.minutes)}`:''}{t.why&&t.minutes>=60?' · ':''}{t.why}</small>}</li>)}</ul>
        <button className="ghost small" onClick={()=>editModule(mi,{topics:[...m.topics,{title:'New topic',minutes:60,why:'',kind:'learn'}]})}><Icon name="plus" size={14}/> Topic</button>
      </li>)}</ol>
      <button className="ghost" onClick={()=>setRoadmap({...roadmap,modules:[...roadmap.modules,{title:'New module',topics:[{title:'New topic',minutes:60,why:'',kind:'learn'}]}]})}><Icon name="plus" size={16}/> Module</button>
      {roadmap.tips.length>0&&<ul className="tips">{roadmap.tips.map(t=><li key={t}><Icon name="sparkles" size={14}/> {t}</li>)}</ul>}
      <div className="actions">
        <button className="ghost" onClick={()=>goTo(2)}><Icon name="left" size={16}/> Back</button>
        <AiCall label="Regenerate" run={generate}/>
        <button className="primary" disabled={saving||!roadmap.modules.some(m=>m.topics.some(t=>t.title.trim()))} onClick={()=>void save()}><Icon name="check" size={16}/> Create plan</button>
      </div>
    </motion.section>}
  </div>
}
