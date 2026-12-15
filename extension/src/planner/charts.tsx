/** Hand-made SVG charts: activity heatmap and weekly bars (small, themeable, accessible). */
import React from 'react'
import {addDays,label,weekStart} from '../study/dates'

/** GitHub-style grid of study minutes per day for the last `weeks` weeks (Monday rows first). */
export function Heatmap({minutes,today,weeks=26}:{minutes:Map<string,number>;today:string;weeks?:number}){
  const start=addDays(weekStart(today),-(weeks-1)*7)
  const cell=13,gap=3
  const level=(m:number)=>m<=0?0:m<15?1:m<40?2:m<90?3:4
  const cells=[]
  for(let w=0;w<weeks;w++)for(let d=0;d<7;d++){
    const day=addDays(start,w*7+d)
    if(day>today)continue
    const m=Math.round(minutes.get(day)??0)
    cells.push(<rect key={day} x={w*(cell+gap)} y={d*(cell+gap)} width={cell} height={cell} rx={3} className={'heat heat-'+level(m)}>
      <title>{label(day)}: {m} min</title></rect>)
  }
  const total=[...minutes.entries()].filter(([d])=>d>=start).reduce((s,[,m])=>s+m,0)
  return <figure className="heatmap"><svg viewBox={`0 0 ${weeks*(cell+gap)} ${7*(cell+gap)}`} role="img"
    aria-label={`Study minutes per day for the last ${weeks} weeks: ${Math.round(total)} minutes in total`}>{cells}</svg>
    <figcaption><span>Less</span>{[0,1,2,3,4].map(l=><i key={l} className={'heat-'+l}/>)}<span>More</span></figcaption></figure>
}

/** Vertical bars with value labels (for example hours per week). */
export function Bars({data,unit}:{data:{label:string;value:number;current?:boolean}[];unit:string}){
  const max=Math.max(1,...data.map(d=>d.value))
  return <div className="bars" role="img" aria-label={data.map(d=>`${d.label}: ${d.value} ${unit}`).join(', ')}>
    {data.map(d=><div key={d.label} className={'bar'+(d.current?' current':'')}>
      <span className="bar-value">{d.value?d.value.toFixed(d.value<10?1:0):''}</span>
      <div className="bar-fill" style={{height:`${Math.max(2,(d.value/max)*100)}%`}}/>
      <span className="bar-label">{d.label}</span></div>)}
  </div>
}
