/**
 * Revise: today's due items, one at a time. Topics get a short AI quiz (rated from the score),
 * flashcards are rated by you (keys 1–4), saved sandboxes are redone and rated from Run all cases.
 * Every rating can be changed afterwards.
 */
import React,{useEffect,useRef,useState} from 'react'
import {motion} from 'motion/react'
import {dayKey,label} from '../../study/dates'
import {GRADES,gradeFor} from '../../study/fsrs'
import type {Grade} from '../../study/fsrs'
import {makeQuiz} from '../../study/api'
import type {QuizQuestion} from '../../study/api'
import {record,remove} from '../../study/log'
import {dueQueue} from '../../study/progress'
import {reviewCard} from '../../study/rules'
import type {ReviewCard} from '../../study/types'
import {db} from '../../study/db'
import {Markdown} from '../../markdown'
import type {Study} from '../data'
import {Empty,Icon,go,useToast} from '../ui'
import {AiCall} from '../ai'
import {SandboxRunner} from '../runner'

interface Done {cardId:string;grade:Grade;eventId:string}
const GRADE_NAME:Record<Grade,string>={1:'Again',2:'Hard',3:'Good',4:'Easy'}

function Rated({done,card,saving,onChange,onNext}:{done:Done;card?:ReviewCard;saving:boolean;onChange:(g:Grade)=>void;onNext:()=>void}){
  return <motion.div className="rated" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}>
    <p>Rated <b>{GRADE_NAME[done.grade]}</b>{card?` · next review ${label(dayKey(card.due),{weekday:'short',month:'short',day:'numeric'})}`:''}</p>
    <div className="grades" role="group" aria-label="Change rating">{GRADES.map(g=><button key={g.grade} className={g.grade===done.grade?'selected':''}
      disabled={saving} onClick={()=>onChange(g.grade)}>{g.label}</button>)}</div>
    <button className="primary" autoFocus disabled={saving} onClick={onNext}>{saving?'Saving…':'Next'} <Icon name="right" size={16}/></button>
  </motion.div>
}

function QuizItem({questions,onScore}:{questions:QuizQuestion[];onScore:(correct:number)=>void}){
  const [i,setI]=useState(0)
  const [picked,setPicked]=useState<number|null>(null)
  const [correct,setCorrect]=useState(0)
  const [finished,setFinished]=useState(false)
  const q=questions[i]
  return <div className="quiz">
    <p className="muted small">Question {i+1} of {questions.length}</p>
    <h3>{q.question}</h3>
    <ol className="choices">{q.choices.map((c,n)=><li key={n}><button disabled={picked!==null}
      className={picked===null?'':n===q.answer?'right':n===picked?'wrong':''}
      onClick={()=>{setPicked(n);if(n===q.answer)setCorrect(x=>x+1)}}>{c}</button></li>)}</ol>
    {picked!==null&&<motion.div className="explain" initial={{opacity:0}} animate={{opacity:1}}>
      <p><b>{picked===q.answer?'Correct.':'Not quite.'}</b></p>{q.explain&&<Markdown text={q.explain} final/>}
      <button className="primary" autoFocus disabled={finished} onClick={()=>{
        if(i+1<questions.length){setI(i+1);setPicked(null)}
        else{setFinished(true);onScore(correct)}}}>{i+1<questions.length?'Next question':'Finish quiz'}</button></motion.div>}
  </div>
}

export function Revise({study}:{study:Study}){
  const toast=useToast()
  const [ids,setIds]=useState<string[]|null>(null)
  const [index,setIndex]=useState(0)
  const [revealed,setRevealed]=useState(false)
  const [blank,setBlank]=useState(true)
  // Ratings by card: a change that finishes late can only ever update its own card.
  const [rated,setRated]=useState<Record<string,Done>>({})
  const [saving,setSaving]=useState(false)
  const [quiz,setQuiz]=useState<Map<string,QuizQuestion[]>|null>(null)
  const [quizFailed,setQuizFailed]=useState(false)
  // The card already rated: a double key press or click must not rate it twice.
  const ratedId=useRef('')
  // The live position, read by button handlers that may come from an earlier render.
  const position=useRef<{ids:string[]|null;index:number}>({ids:null,index:0})
  position.current={ids,index}
  const plan=dueQueue(study.cards,study.today,study.settings.revisionMinutes)
  const card=ids?study.cards.find(c=>c.id===ids[index]):undefined
  const done=card?rated[card.id]??null:null
  const keep=(d:Done)=>setRated(r=>({...r,[d.cardId]:d}))
  const topic=card?study.topics.find(t=>t.id===card.topicId):undefined
  const item=card?.libraryId?study.library.find(l=>l.id===card.libraryId):undefined

  async function rate(grade:Grade,extra:{score?:number;auto?:boolean}={}){
    if(!card||ratedId.current===card.id)return
    ratedId.current=card.id
    const id=card.id
    const entry=await reviewCard(card,grade,extra)
    keep({cardId:id,grade,eventId:entry.id})
  }
  async function change(grade:Grade){
    const current=done
    if(!current||current.grade===grade||saving)return
    setSaving(true)
    try{
      await remove(current.eventId)
      const fresh=await db.cards.get(current.cardId)
      if(fresh)keep({cardId:fresh.id,grade,eventId:(await reviewCard(fresh,grade)).id})
    }finally{setSaving(false)}
  }
  /**
   * Move on from the card `from`. A click that comes from an earlier render (a double click,
   * or a button still on screen) must not skip the next card, so the live position decides.
   */
  function next(from:string){
    const at=position.current
    if(!at.ids||from!==at.ids[at.index])return
    position.current={ids:at.ids,index:at.index+1}
    setRevealed(false);setBlank(true)
    setIndex(i=>i+1)
  }
  // Flashcard keys: Space shows the answer, 1–4 rate it.
  useEffect(()=>{
    if(!card||card.kind!=='flashcard'||done)return
    const key=(e:KeyboardEvent)=>{
      if((e.target as HTMLElement).closest('input,textarea,select'))return
      if(e.key===' '&&!revealed){e.preventDefault();setRevealed(true)}
      else if(revealed&&['1','2','3','4'].includes(e.key))void rate(Number(e.key) as Grade)
    }
    window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
  },[card?.id,revealed,done])

  async function loadQuiz(queue:ReviewCard[]){
    const topics=[...new Set(queue.filter(c=>c.kind==='topic').map(c=>c.topicId))].slice(0,5)
      .map(id=>study.topics.find(t=>t.id===id)).filter(t=>!!t)
    if(!topics.length){setQuiz(new Map());return}
    const result=await makeQuiz(topics.map(t=>({title:t!.title,notes:(t!.notes||t!.why||'').slice(0,2000)})),2)
    const map=new Map<string,QuizQuestion[]>()
    for(const t of topics){
      const mine=result.questions.filter(q=>q.topic.trim().toLowerCase()===t!.title.trim().toLowerCase())
      if(mine.length)map.set(t!.id,mine)
    }
    setQuiz(map)
  }

  if(!ids){
    if(!plan.due)return <Empty icon="revise" title="Nothing due right now">
      <p className="muted">Topics come back the day after you first study them, then at growing intervals.</p>
      <button onClick={()=>go('today')}>Back to Today</button></Empty>
    const kinds={topic:0,flashcard:0,sandbox:0}
    for(const c of plan.queue)kinds[c.kind]++
    return <div className="revise-start">
      <motion.section className="card hero-card" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}}>
        <h2><Icon name="revise"/> Today's revision</h2>
        <p className="big-number">{plan.queue.length}<span> of {plan.due} due · about {plan.minutes} min</span></p>
        <ul className="kinds">{kinds.topic>0&&<li>{kinds.topic} topic quiz{kinds.topic>1?'zes':''}</li>}
          {kinds.flashcard>0&&<li>{kinds.flashcard} flashcard{kinds.flashcard>1?'s':''}</li>}
          {kinds.sandbox>0&&<li>{kinds.sandbox} sandbox{kinds.sandbox>1?'es':''} to redo</li>}</ul>
        <div className="actions">
          {kinds.topic>0?<AiCall primary label="Start with a quiz" run={async()=>{await loadQuiz(plan.queue);setIds(plan.queue.map(c=>c.id));setIndex(0)}}/>
            :<button className="primary" onClick={()=>{setQuiz(new Map());setIds(plan.queue.map(c=>c.id));setIndex(0)}}>Start</button>}
          {kinds.topic>0&&<button onClick={()=>{setQuizFailed(true);setQuiz(new Map());setIds(plan.queue.map(c=>c.id));setIndex(0)}}>Start without AI</button>}
        </div>
        <p className="muted small">The daily limit is {study.settings.revisionMinutes} minutes (Settings). Ratings schedule the next review with FSRS.</p>
      </motion.section>
    </div>
  }

  if(!card||index>=ids.length){
    const all=Object.values(rated)
    return <div className="revise-end"><motion.section className="card hero-card" initial={{scale:0.97,opacity:0}} animate={{scale:1,opacity:1}}>
      <span className="hero-emoji" aria-hidden="true">🎉</span><h2>Revision done</h2>
      <p>{all.length} item{all.length===1?'':'s'} reviewed: {([4,3,2,1] as Grade[]).map(g=>`${all.filter(d=>d.grade===g).length} ${GRADE_NAME[g]}`).join(' · ')}</p>
      <div className="actions"><button className="primary" onClick={()=>go('today')}>Back to Today</button>
        <button onClick={()=>{setIds(null);setIndex(0);setRated({});ratedId.current=''}}>Check for more</button></div>
    </motion.section></div>
  }

  const questions=card.kind==='topic'?quiz?.get(card.topicId):undefined
  return <div className="revise">
    <div className="progress-line" aria-label={`Item ${index+1} of ${ids.length}`}><i style={{width:`${(index/ids.length)*100}%`}}/></div>
    {/* The next card replaces this one at once (no exit animation keeps old buttons clickable). */}
      <motion.section key={card.id} className="card review-card" initial={{opacity:0,x:24}} animate={{opacity:1,x:0}}>
        <header><span className={'tag kind-'+card.kind}>{card.kind==='topic'?'Topic':card.kind==='flashcard'?'Flashcard':'Sandbox'}</span>
          <span className="muted">{topic?.title}</span>
          {!done&&<button className="ghost" onClick={()=>next(card.id)}>Skip</button>}</header>
        {card.kind==='flashcard'&&<div className="flashcard">
          <h3>{card.front}</h3>
          {revealed?<motion.div initial={{opacity:0}} animate={{opacity:1}} className="answer-text"><Markdown text={card.back} final/></motion.div>
            :<button className="primary" onClick={()=>setRevealed(true)}>Show answer <kbd>Space</kbd></button>}
          {revealed&&!done&&<div className="grades" role="group" aria-label="How well did you remember?">{GRADES.map(g=>
            <button key={g.grade} onClick={()=>void rate(g.grade)}>{g.label} <kbd>{g.key}</kbd></button>)}</div>}
        </div>}
        {card.kind==='topic'&&!done&&(questions?<QuizItem questions={questions} onScore={async correct=>{
            const score=correct/questions.length
            await record({kind:'quiz',topicId:card.topicId,goalId:card.goalId,minutes:2,auto:false,text:`Quiz on ${topic?.title??'a topic'}: ${correct}/${questions.length}`,
              data:{score,correct,total:questions.length}})
            await rate(gradeFor(score),{score,auto:true})}}/>
          :<div className="self-check">
            <h3>{card.front}</h3>
            <p className="muted">{quizFailed?'Recall the key ideas, an example and the edge cases, then rate yourself.':'No quiz questions came back for this topic. Recall it yourself, then rate.'}</p>
            {topic?.why&&<p>{topic.why}</p>}
            <div className="grades" role="group" aria-label="How well did you remember?">{GRADES.map(g=><button key={g.grade} onClick={()=>void rate(g.grade)}>{g.label}</button>)}</div>
          </div>)}
        {card.kind==='sandbox'&&!done&&(item?<div className="sandbox-review">
          <h3>{item.title}</h3><p className="muted">Write it again from memory (or look at your saved code), then press Run all cases.</p>
          <label className="check-line"><input type="checkbox" checked={!blank} onChange={e=>setBlank(!e.target.checked)}/> Show my saved code</label>
          <SandboxRunner key={card.id+String(blank)} item={item} blank={blank} onSuite={r=>{
            const s=r.judged?r.passed/r.judged:0
            void rate(s>=1?3:s>=0.5?2:1,{score:s,auto:true})}}/>
        </div>:<p className="muted">This sandbox was removed from the Library. <button onClick={()=>void rate(3)}>Mark reviewed</button></p>)}
        {done&&<Rated done={done} card={study.cards.find(c=>c.id===done.cardId)} saving={saving} onChange={g=>void change(g).catch(e=>toast(String(e)))} onNext={()=>next(done.cardId)}/>}
      </motion.section>

  </div>
}
