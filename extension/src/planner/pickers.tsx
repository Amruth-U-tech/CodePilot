/** Form pickers shared by the goal wizard and Settings: colour, study days and a 24-hour time. */
import React from 'react'
import {WEEKDAYS} from '../study/dates'
import {COLORS} from '../study/records'
import {Icon} from './ui'

const NAMES:Record<string,string>={green:'Green',blue:'Blue',violet:'Violet',rose:'Rose',amber:'Amber',teal:'Teal',indigo:'Indigo',orange:'Orange'}

/** One swatch per goal colour; the chosen one shows a tick. Arrow keys move between them. */
export function ColorPicker({value,onChange,name='goal-color'}:{value:string;onChange:(c:string)=>void;name?:string}){
  return <fieldset className="swatches"><legend>Colour</legend>
    {COLORS.map(c=><label key={c} data-color={c} className={value===c?'on':''} title={NAMES[c]}>
      <input type="radio" name={name} value={c} checked={value===c} onChange={()=>onChange(c)} aria-label={NAMES[c]}/>
      {value===c&&<Icon name="check" size={15}/>}</label>)}
  </fieldset>
}

export function DaysPicker({value,onChange}:{value:number[];onChange:(days:number[])=>void}){
  return <fieldset className="days"><legend>Study days</legend>{WEEKDAYS.map((d,i)=><label key={d} className={value.includes(i)?'on':''}>
    <input type="checkbox" checked={value.includes(i)} onChange={e=>onChange(e.target.checked?[...value,i].sort():value.filter(x=>x!==i))}/>{d}</label>)}</fieldset>
}

const pad=(n:number)=>String(n).padStart(2,'0')
const twelve=(h:number)=>`${h%12||12} ${h<12?'AM':'PM'}`
/**
 * A 24-hour time as two dropdowns (hour 00–23, minute 00–59). Every change is a complete
 * HH:MM value, so nothing half-typed is ever saved (the browser's time box saved "02:00"
 * while "21" was still being typed, and could show a 12-hour clock).
 */
export function TimePicker({value,onChange,label}:{value:string;onChange:(time:string)=>void;label:string}){
  const [h,m]=/^\d{1,2}:\d{2}$/.test(value)?value.split(':').map(Number):[19,0]
  return <div className="time-picker" role="group" aria-label={label}>
    <select aria-label={label+' hour'} value={h} onChange={e=>onChange(`${pad(Number(e.target.value))}:${pad(m)}`)}>
      {Array.from({length:24},(_,i)=><option key={i} value={i}>{pad(i)} ({twelve(i)})</option>)}</select>
    <span aria-hidden="true">:</span>
    <select aria-label={label+' minute'} value={m} onChange={e=>onChange(`${pad(h)}:${pad(Number(e.target.value))}`)}>
      {Array.from({length:60},(_,i)=><option key={i} value={i}>{pad(i)}</option>)}</select>
  </div>
}
