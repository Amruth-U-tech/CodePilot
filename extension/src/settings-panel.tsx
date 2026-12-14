import React,{useState} from 'react'
import type {Health} from './client'
import {PROVIDERS,addMemories,normalizeServer} from './settings'
import type {Memory,OwnKey,Provider,Settings,Style} from './settings'

interface Props {
  settings:Settings
  memory:Memory[]
  health:Health|null
  onSave:(next:Settings)=>void
  onMemory:(next:Memory[])=>void
  onClose:()=>void
}

/** Server, own API key (BYOK), answer style and the memory list: all stored in this browser. */
export function SettingsPanel({settings,memory,health,onSave,onMemory,onClose}:Props){
  const [server,setServer]=useState(settings.server)
  const [provider,setProvider]=useState<Provider>(settings.ownKey?.provider??'gemini')
  const [key,setKey]=useState(settings.ownKey?.key??'')
  const [model,setModel]=useState(settings.ownKey?.model??'')
  const [style,setStyle]=useState<Style>(settings.style)
  const [note,setNote]=useState('')
  const [fact,setFact]=useState('')
  const info=PROVIDERS.find(p=>p.id===provider)!
  function save(e:React.FormEvent){
    e.preventDefault()
    try{
      const ownKey:OwnKey|undefined=key.trim()?{provider,key:key.trim(),...(model.trim()?{model:model.trim()}:{})}:undefined
      onSave({...settings,server:normalizeServer(server),ownKey,style})
      setNote('Saved. New conversations use these settings.')
    }catch(error){setNote(String(error).replace(/^Error: /,''))}
  }
  const status=health?`${health.public?'Public server':'Private server (pairing code)'} · AI: ${health.providers.length?health.providers.join(', '):'own key only'}${health.free_messages_per_day?` · ${health.free_messages_per_day} free messages/day`:''}`:'Server not reachable (code still runs locally).'
  return <section className="settings" aria-label="Settings">
    <header className="settings-head"><h2>Settings</h2><button onClick={onClose}>Close</button></header>
    <form onSubmit={save}>
      <fieldset><legend>Server</legend>
        <label>CodePilot server<input value={server} onChange={e=>setServer(e.target.value)} spellCheck={false} required/></label>
        <small role="status">{status}</small>
      </fieldset>
      <fieldset><legend>Your own AI key (optional)</legend>
        <label>Provider<select value={provider} onChange={e=>setProvider(e.target.value as Provider)}>
          {PROVIDERS.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label>API key<input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} placeholder="Paste your key"/></label>
        <label>Model (optional)<input value={model} onChange={e=>setModel(e.target.value)} placeholder={info.model} spellCheck={false}/></label>
        <small>{info.hint}. Stored only in this browser and sent to the CodePilot server for your session; never saved or logged there.</small>
      </fieldset>
      <fieldset><legend>Answers</legend>
        <label>Default style<select value={style} onChange={e=>setStyle(e.target.value as Style)}>
          <option value="quick">Quick</option><option value="detailed">Detailed</option><option value="teach">Teach me</option></select></label>
      </fieldset>
      <div className="row"><button className="primary">Save settings</button>{settings.ownKey&&<button type="button" onClick={()=>{setKey('');onSave({...settings,ownKey:undefined});setNote('Key removed.')}}>Remove key</button>}</div>
      {note&&<p className="notice" role="status">{note}</p>}
    </form>
    <fieldset className="memory"><legend>Memory</legend>
      <label className="check"><input type="checkbox" checked={settings.memoryOn} onChange={e=>onSave({...settings,memoryOn:e.target.checked})}/>Let CodePilot remember things about me across chats</label>
      <small>CodePilot saves short facts (goals, level, preferred language) and uses them to personalise answers. You can delete any of them.</small>
      {memory.length?<ul aria-label="Saved memories">{memory.map(m=><li key={m.id}><span>{m.text}</span><button aria-label={'Forget '+m.text} onClick={()=>onMemory(memory.filter(x=>x.id!==m.id))}>Forget</button></li>)}</ul>:<p className="muted">Nothing saved yet.</p>}
      <form className="row" onSubmit={e=>{e.preventDefault();if(fact.trim()){onMemory(addMemories(memory,[fact]));setFact('')}}}>
        <input aria-label="Add a memory" value={fact} maxLength={300} onChange={e=>setFact(e.target.value)} placeholder="e.g. I'm preparing for a C++ placement test"/><button>Add</button></form>
      {memory.length>0&&<button onClick={()=>{if(window.confirm('Forget everything CodePilot remembers about you?'))onMemory([])}}>Forget all</button>}
    </fieldset>
  </section>
}
