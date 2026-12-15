/** Daily reminder and icon badge: what is planned and due today (counts only, never content). */
import {db,getSettings} from './db'
import {dayKey,endOfDay} from './dates'

/** Next time (epoch ms) the clock shows HH:MM, today if still ahead, else tomorrow. */
export function nextAt(time:string,from=Date.now()){
  const [h,m]=/^\d{1,2}:\d{2}$/.test(time)?time.split(':').map(Number):[19,0]
  const at=new Date(from)
  at.setHours(Math.min(23,h),Math.min(59,m),0,0)
  if(at.getTime()<=from)at.setDate(at.getDate()+1)
  return at.getTime()
}
export async function todayCounts(){
  const today=dayKey()
  const [tasks,due]=await Promise.all([
    db.tasks.where('day').equals(today).filter(t=>!t.done).toArray(),
    db.cards.where('due').belowOrEqual(endOfDay(today)).filter(c=>!c.suspended).count()])
  return {tasks:tasks.length,minutes:tasks.reduce((s,t)=>s+t.minutes,0),due}
}
export function reminderMessage(c:{tasks:number;minutes:number;due:number}){
  if(!c.tasks&&!c.due)return null
  const parts=[]
  if(c.tasks)parts.push(`${c.tasks} task${c.tasks>1?'s':''} (${Math.round(c.minutes)} min)`)
  if(c.due)parts.push(`${c.due} revision${c.due>1?'s':''} due`)
  return {title:'CodePilot · today',message:parts.join(' · ')}
}
export async function reminderSettings(){
  const s=await getSettings()
  return {on:s.reminders,time:s.reminderTime}
}
