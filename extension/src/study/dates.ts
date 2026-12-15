/** Calendar days as local "YYYY-MM-DD" keys: stable across time zones changes within a day and easy to index. */
const pad=(n:number)=>String(n).padStart(2,'0')
export const DAY_MS=86_400_000

export function dayKey(t:number|Date=Date.now()){
  const d=new Date(t)
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`
}
export function parseDay(key:string){
  const [y,m,d]=key.split('-').map(Number)
  return new Date(y,m-1,d)
}
export const isDay=(key:unknown):key is string=>typeof key==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(key)&&dayKey(parseDay(key))===key
export function addDays(key:string,n:number){const d=parseDay(key);return dayKey(new Date(d.getFullYear(),d.getMonth(),d.getDate()+n))}
/** Whole days from a to b (b − a); rounding absorbs daylight-saving hours. */
export const daysBetween=(a:string,b:string)=>Math.round((parseDay(b).getTime()-parseDay(a).getTime())/DAY_MS)
export const weekday=(key:string)=>parseDay(key).getDay()
export const startOfDay=(key:string)=>parseDay(key).getTime()
export const endOfDay=(key:string)=>parseDay(addDays(key,1)).getTime()-1
/** Monday of the week containing key. */
export function weekStart(key:string){const w=weekday(key);return addDays(key,w===0?-6:1-w)}
export const range=(from:string,count:number)=>Array.from({length:count},(_,i)=>addDays(from,i))
export function label(key:string,options:Intl.DateTimeFormatOptions={weekday:'short',month:'short',day:'numeric'}){
  return parseDay(key).toLocaleDateString(undefined,options)
}
export const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
