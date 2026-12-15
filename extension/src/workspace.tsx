import React,{useEffect,useRef,useState} from 'react'
import {EditorView,basicSetup} from 'codemirror'
import {python} from '@codemirror/lang-python'
import type {Card,Run} from './store'
import {applyProposal,changeSource,summary} from './store'
export interface Progress {id:string;state:string;stdout:string;stderr:string}
interface Props {card:Card;label:string;save:()=>void;touch:()=>void;run:()=>void;runAll:()=>void;stop:()=>void
  /** Absent outside a chat (the planner's Library): no Explain this run. */
  review?:(r:Run)=>void
  /** Save to the topic's Library; absent when the chat has no topic. */
  pin?:()=>void
  progress:Progress|null;connected:boolean;notice:(s:string)=>void}
const copy=(text:string,notice:(s:string)=>void)=>navigator.clipboard.writeText(text).then(()=>notice('Code copied.'),()=>notice('Copy unavailable. Select the code to copy it.'))
export function Workspace({card:c,label,save,touch,run,runAll,stop,review,pin,progress,connected,notice}:Props){
  const host=useRef<HTMLDivElement>(null)
  const editor=useRef<EditorView|null>(null)
  const edited=useRef(touch)
  edited.current=touch
  const [selected,setSelected]=useState('')
  const active=progress?.id===c.id
  const latest=c.runs.find(r=>r.id===selected)??c.runs.at(-1)
  const suite=!active&&latest?.cases&&latest.revision===c.revision?latest.cases:undefined
  useEffect(()=>{
    if(!host.current)return
    const view=new EditorView({parent:host.current,doc:c.source,extensions:[
      basicSetup,python(),EditorView.contentAttributes.of({'aria-label':'Source','role':'textbox','aria-multiline':'true',spellcheck:'false'}),
      EditorView.updateListener.of(update=>{if(update.docChanged){changeSource(c,update.state.doc.toString());edited.current();save()}})
    ]})
    editor.current=view
    // A card created off-screen (below a long streamed answer) can be measured with stale
    // line heights; re-measure when it scrolls into view, resizes or fonts finish loading.
    const remeasure=()=>view.requestMeasure()
    const seen=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))remeasure()})
    const sized=new ResizeObserver(remeasure)
    seen.observe(host.current);sized.observe(host.current)
    void document.fonts?.ready.then(remeasure)
    return ()=>{seen.disconnect();sized.disconnect();editor.current=null;view.destroy()}
  },[c.id])
  useEffect(()=>{
    const view=editor.current
    if(view&&view.state.doc.toString()!==c.source)view.dispatch({changes:{from:0,to:view.state.doc.length,insert:c.source}})
  },[c.source,c.id])
  const tests=c.tests??[]
  return <section className="workspace" id={'sandbox-'+c.id} aria-label={'Sandbox '+label}>
    <header className="filebar"><strong>solution.py</strong>{c.title&&<span className="title" title={c.title}>{c.title}</span>}<span className="lang">Python</span>
    <button className="primary" onClick={()=>{setSelected('');touch();active?stop():run()}} disabled={!!progress&&!active}>{active?'Stop':'Run'}</button>
    <button onClick={()=>copy(c.source,notice)}>Copy</button>{pin&&<button title="Keep this sandbox in the planner's Library" onClick={pin}>Save</button>}</header>
    <div className="editor" ref={host}/>
    {c.proposal!==undefined&&<aside>A revised solution is available. <button onClick={()=>{applyProposal(c);save()}}>Apply revision</button> <button onClick={()=>{delete c.proposal;delete c.proposalTests;save()}}>Keep draft</button></aside>}
    <label className="field">Input <small>stdin</small><textarea aria-label="Input" value={c.stdin} onChange={e=>{c.stdin=e.target.value;save()}} placeholder="Optional, one line per input"/></label>
    {tests.length>0&&<div className="cases" role="group" aria-label="Test cases">
      <div className="caseshead"><strong>Test cases</strong><small>written by the AI, so check them too</small>
        <button className="primary" disabled={!!progress} onClick={()=>{setSelected('');touch();runAll()}}>Run all cases</button></div>
      <ol>{tests.map((t,i)=>{const r=suite?.[i];return <li key={i}>
        <div className="casehead"><span className={'kind '+t.kind}>{t.kind}</span><strong>{t.name}</strong>
          {r&&<span className={'verdict '+(r.passed===null?'':r.passed?'pass':'fail')}>{r.passed===null?r.status:r.passed?'✓ pass':r.status==='completed'?'✗ fail':'✗ '+r.status}</span>}
          <button aria-label={'Use '+t.name} title="Put this input in the Input box" onClick={()=>{c.stdin=t.input;save()}}>Use</button></div>
        {t.why&&<small>{t.why}</small>}
        <details><summary>Input and expected output</summary><small>input</small><pre>{t.input||'(empty)'}</pre><small>expected</small><pre>{t.expected||'(not given)'}</pre>
          {r&&<><small>output</small><pre>{r.stdout||'(none)'}</pre>{r.stderr&&<pre className="err">{r.stderr}</pre>}</>}</details>
      </li>})}</ol></div>}
    <div className="result"><div className="resulthead"><strong>Output</strong>
    <span role="status">{active?progress!.state:latest?latest.cases?`${latest.status} · ${summary(latest.cases)}`:latest.status:'Ready'}</span></div>
    {c.runs.length>0&&<select aria-label="Run history" value={latest?.id} onChange={e=>setSelected(e.target.value)}>{c.runs.map((r,i)=><option key={r.id} value={r.id}>Run {i+1}{r.cases?' · all cases':''} · revision {r.revision} · {r.duration_ms} ms</option>)}</select>}
    {(latest||active)&&<><small>stdout</small><pre aria-label="Standard output">{active?progress!.stdout:latest?.stdout}</pre>
    {(active?progress!.stderr:latest?.stderr)&&<><small>stderr</small><pre className="err" aria-label="Standard error">{active?progress!.stderr:latest?.stderr}</pre></>}</>}
    {latest&&!active&&!latest.cases&&<details><summary>Executed source and input</summary><pre>{latest.source}</pre><small>stdin</small><pre>{latest.stdin}</pre></details>}
    {latest&&!active&&review&&<button disabled={!connected} onClick={()=>review(latest)}>Explain this run</button>}</div>
  </section>
}

/** A sandbox that left the chat's index of three: its code stays readable and can be reopened. */
export function Expired({card:c,label,reopen,notice}:{card:Card;label:string;reopen:()=>void;notice:(s:string)=>void}){
  return <details className="expired" id={'sandbox-'+c.id}><summary>Older sandbox · {label} <small>(only the 3 newest in a chat stay open)</small></summary>
    <pre>{c.source}</pre>
    <div className="composer"><button onClick={()=>copy(c.source,notice)}>Copy code</button><button onClick={reopen}>Reopen as sandbox</button></div>
  </details>
}
