/** Settings: reminders, revision time, automation, the active goal, and backup / restore. */
import React,{useRef,useState} from 'react'
import {db,getSettings,setSettings,TABLES} from '../../study/db'
import {WEEKDAYS,isDay} from '../../study/dates'
import {deleteGoal,rescheduleGoal,updateGoal} from '../../study/plan'
import {downloadJson,exportData,importData,parseBackup} from '../../study/backup'
import type {Backup} from '../../study/backup'
import {remove} from '../../study/log'
import {COLORS} from '../../study/records'
import type {Goal} from '../../study/types'
import type {Study} from '../data'
import {Icon,go,useToast} from '../ui'

/** Tell the service worker to reschedule the daily reminder after a change. */
const nudgeReminder=()=>chrome.runtime.sendMessage({type:'codepilot.reminder'}).catch(()=>undefined)

export function SettingsPage({study}:{study:Study}){
  const toast=useToast()
  const s=study.settings
  const [pending,setPending]=useState<Backup|null>(null)
  const file=useRef<HTMLInputElement>(null)
  const change=async(patch:Partial<typeof s>)=>{await setSettings(patch);if('reminders' in patch||'reminderTime' in patch)void nudgeReminder()}
  return <div className="settings-page">
    <div className="page-head"><h2>Settings</h2><p className="muted">Server, AI key and chat memory live in the side panel's ⚙ Settings.</p></div>
    <section className="card form">
      <h2>Reminders and revision</h2>
      <label className="switch"><input type="checkbox" checked={s.reminders} onChange={e=>void change({reminders:e.target.checked})}/> Daily reminder (a Chrome notification with counts only)</label>
      <label>Reminder time <input type="time" value={s.reminderTime} onChange={e=>e.target.value&&void change({reminderTime:e.target.value})}/></label>
      <label>Revision per day <select value={s.revisionMinutes} onChange={e=>void change({revisionMinutes:Number(e.target.value)})}>
        {[10,15,20,30,45,60].map(m=><option key={m} value={m}>{m} minutes</option>)}</select></label>
      <label className="switch"><input type="checkbox" checked={s.autoReplan} onChange={e=>void change({autoReplan:e.target.checked})}/> Each morning, move unfinished tasks forward</label>
      <label className="switch"><input type="checkbox" checked={s.sharePlan} onChange={e=>void change({sharePlan:e.target.checked})}/> Share my plan summary with the tutor in chats</label>
    </section>
    {study.goal&&<GoalSettings key={study.goal.id} goal={study.goal}/>}
    <section className="card form">
      <h2>Backup</h2>
      <p className="muted">Your planner lives in this browser only. Export a backup now and then (chats and memory included; API keys never).
        {s.lastBackup?` Last export: ${new Date(s.lastBackup).toLocaleDateString()}.`:' No export yet.'}</p>
      <div className="actions">
        <button className="primary" onClick={async()=>{downloadJson(await exportData(),`codepilot-backup-${study.today}.json`);await setSettings({lastBackup:Date.now()});toast('Backup downloaded')}}>
          <Icon name="upload" size={16}/> Export backup</button>
        <button onClick={()=>file.current?.click()}>Import backup…</button>
        <input ref={file} type="file" accept="application/json,.json" aria-label="Choose a backup file" style={{display:'none'}}
          onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return
            try{setPending(parseBackup(await f.text()))}catch(err){toast(String(err).replace(/^Error: /,''))}}}/>
      </div>
      {pending&&<div className="banner">
        <span>Backup from {new Date(pending.exported).toLocaleString()}: {TABLES.map(t=>`${(pending.study[t]??[]).length} ${t}`).slice(0,5).join(', ')}.</span>
        <button onClick={async()=>{const c=await importData(pending,'merge');setPending(null);toast(`Merged: ${c.topics??0} topics, ${c.events??0} log entries`)}}>Merge</button>
        <button className="danger" onClick={async()=>{if(!confirm('Replace everything in this browser with the backup?'))return
          const c=await importData(pending,'replace');setPending(null);toast(`Restored ${c.topics??0} topics and ${c.chats??0} chats. Reopen the side panel to see restored chats.`)}}>Replace all</button>
        <button className="ghost" onClick={()=>setPending(null)}>Cancel</button></div>}
    </section>
    <section className="card form danger-zone">
      <h2>Start over</h2>
      <p className="muted">Deletes every goal, topic, task, log entry and card in this browser. Chats stay.</p>
      <button className="danger" onClick={async()=>{if(!confirm('Delete all planner data? Export a backup first if you might want it back.'))return
        const keep=await getSettings()
        await db.transaction('rw',[...TABLES.map(t=>db.table(t)),db.meta],async()=>{for(const t of TABLES)await db.table(t).clear();await db.meta.clear()})
        await setSettings({reminders:keep.reminders,reminderTime:keep.reminderTime,revisionMinutes:keep.revisionMinutes,autoReplan:keep.autoReplan,sharePlan:keep.sharePlan})
        toast('Planner data deleted');go('today')}}>Delete planner data</button>
    </section>
  </div>
}

function GoalSettings({goal}:{goal:Goal}){
  const toast=useToast()
  const [form,setForm]=useState({title:goal.title,emoji:goal.emoji,color:goal.color,deadline:goal.deadline,hoursPerDay:goal.hoursPerDay,studyDays:goal.studyDays})
  const dirty=JSON.stringify(form)!==JSON.stringify({title:goal.title,emoji:goal.emoji,color:goal.color,deadline:goal.deadline,hoursPerDay:goal.hoursPerDay,studyDays:goal.studyDays})
  const valid=form.title.trim()&&(!form.deadline||isDay(form.deadline))&&form.hoursPerDay>=0.25&&form.studyDays.length>0
  return <section className="card form">
    <h2>Goal: {goal.emoji} {goal.title}</h2>
    <label>Title <input value={form.title} maxLength={80} onChange={e=>setForm({...form,title:e.target.value})}/></label>
    <label>Emoji <input value={form.emoji} maxLength={4} onChange={e=>setForm({...form,emoji:e.target.value})} className="short"/></label>
    <fieldset className="swatches"><legend>Colour</legend>{COLORS.map(c=><label key={c} data-color={c} className={form.color===c?'on':''}>
      <input type="radio" name="color" value={c} checked={form.color===c} onChange={()=>setForm({...form,color:c})}/><span className="sr">{c}</span></label>)}</fieldset>
    <label>Deadline <input type="date" value={form.deadline} onChange={e=>setForm({...form,deadline:e.target.value})}/></label>
    <label>Hours per day <input type="number" min={0.25} max={16} step={0.25} value={form.hoursPerDay} onChange={e=>setForm({...form,hoursPerDay:Number(e.target.value)})}/></label>
    <fieldset className="days"><legend>Study days</legend>{WEEKDAYS.map((d,i)=><label key={d} className={form.studyDays.includes(i)?'on':''}>
      <input type="checkbox" checked={form.studyDays.includes(i)} onChange={e=>setForm({...form,studyDays:e.target.checked?[...form.studyDays,i].sort():form.studyDays.filter(x=>x!==i)})}/>{d}</label>)}</fieldset>
    <div className="actions">
      <button className="primary" disabled={!dirty||!valid} onClick={async()=>{
        await updateGoal(goal.id,{...form,title:form.title.trim()})
        const plan=await rescheduleGoal(goal.id)
        toast('Goal saved and calendar rebuilt',plan?()=>remove(plan.eventId):undefined)}}>Save and re-plan</button>
      <button onClick={async()=>{await updateGoal(goal.id,{archived:true});toast('Goal archived',()=>updateGoal(goal.id,{archived:false}))}}>Archive goal</button>
      <button className="danger" onClick={async()=>{if(!confirm(`Delete "${goal.title}" with its roadmap, tasks, cards and Library?`))return
        await deleteGoal(goal.id);toast('Goal deleted');go('today')}}>Delete goal</button>
    </div>
  </section>
}
