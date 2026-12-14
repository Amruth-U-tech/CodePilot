import React,{useEffect,useRef,useState} from 'react'
import {EditorView,basicSetup} from 'codemirror'
import {python} from '@codemirror/lang-python'
import type {Card,Run} from './store'
import {applyProposal,changeSource} from './store'
export interface Progress {id:string;state:string;stdout:string;stderr:string}
interface Props {card:Card;save:()=>void;run:()=>void;stop:()=>void;review:(r:Run)=>void;progress:Progress|null;connected:boolean;notice:(s:string)=>void}
export function Workspace({card:c,save,run,stop,review,progress,connected,notice}:Props){
  const host=useRef<HTMLDivElement>(null)
  const editor=useRef<EditorView|null>(null)
  const [selected,setSelected]=useState('')
  const active=progress?.id===c.id
  const latest=c.runs.find(r=>r.id===selected)??c.runs.at(-1)
  useEffect(()=>{
    if(!host.current)return
    const view=new EditorView({parent:host.current,doc:c.source,extensions:[
      basicSetup,python(),EditorView.contentAttributes.of({'aria-label':'Source','role':'textbox','aria-multiline':'true',spellcheck:'false'}),
      EditorView.updateListener.of(update=>{if(update.docChanged){changeSource(c,update.state.doc.toString());save()}})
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
  return <section className="workspace">
    <header className="filebar"><strong>solution.py</strong><span className="lang">Python</span>
    <button className="primary" onClick={()=>{setSelected('');active?stop():run()}} disabled={!!progress&&!active}>{active?'Stop':'Run'}</button>
    <button onClick={()=>navigator.clipboard.writeText(c.source).then(()=>notice('Code copied.'),()=>notice('Copy unavailable. Select the code to copy it.'))}>Copy</button></header>
    <div className="editor" ref={host}/>
    {c.proposal!==undefined&&<aside>A revised solution is available. <button onClick={()=>{applyProposal(c);save()}}>Apply revision</button> <button onClick={()=>{delete c.proposal;save()}}>Keep draft</button></aside>}
    <label className="field">Input <small>stdin</small><textarea aria-label="Input" value={c.stdin} onChange={e=>{c.stdin=e.target.value;save()}} placeholder="Optional, one line per input"/></label>
    <div className="result"><div className="resulthead"><strong>Output</strong>
    <span role="status">{active?progress!.state:latest?latest.status:'Ready'}</span></div>
    {c.runs.length>0&&<select aria-label="Run history" value={latest?.id} onChange={e=>setSelected(e.target.value)}>{c.runs.map((r,i)=><option key={r.id} value={r.id}>Run {i+1} · revision {r.revision} · {r.duration_ms} ms</option>)}</select>}
    {(latest||active)&&<><small>stdout</small><pre aria-label="Standard output">{active?progress!.stdout:latest?.stdout}</pre>
    {(active?progress!.stderr:latest?.stderr)&&<><small>stderr</small><pre className="err" aria-label="Standard error">{active?progress!.stderr:latest?.stderr}</pre></>}</>}
    {latest&&!active&&<details><summary>Executed source and input</summary><pre>{latest.source}</pre><small>stdin</small><pre>{latest.stdin}</pre></details>}
    {latest&&!active&&<button disabled={!connected} onClick={()=>review(latest)}>Explain this run</button>}</div>
  </section>
}
