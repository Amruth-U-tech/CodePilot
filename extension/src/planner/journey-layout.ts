/**
 * Geometry for the roadmap's "journey" view: a winding road from Start to the goal, one stop
 * per module and one marker per topic along the road. Pure maths (no DOM), so it is cheap and
 * unit-tested; the SVG component only draws what this returns.
 */
export interface Pt {x:number;y:number}
interface Seg {a:Pt;c1:Pt;c2:Pt;b:Pt}
export interface JourneyTopic {id:string;title:string;done:boolean}
export interface JourneyModule {id:string;title:string;topics:JourneyTopic[]}
export interface Journey {
  width:number;height:number;road:string
  start:Pt;finish:Pt
  stops:(Pt&{side:'left'|'right'})[]
  markers:(Pt&{id:string;moduleIndex:number})[]
  /** Where the learner is: the first unfinished topic (or the finish when all are done). */
  car:Pt;carTopic:string|null
  /** Share of the road travelled, 0–1, and the road from Start to the car (drawn in colour). */
  progress:number;travelled:string
}

export const WIDTH=760
const LEFT=230,RIGHT=530,GAP=200,TOP=96

const lerp=(a:Pt,b:Pt,t:number):Pt=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t})
/** A point on a cubic Bézier curve. */
export function at(s:Seg,t:number):Pt{
  const ab=lerp(s.a,s.c1,t),bc=lerp(s.c1,s.c2,t),cd=lerp(s.c2,s.b,t)
  return lerp(lerp(ab,bc,t),lerp(bc,cd,t),t)
}
/** An S-shaped piece of road between two points. */
function segment(a:Pt,b:Pt):Seg{
  const dy=(b.y-a.y)*0.55
  return {a,c1:{x:a.x,y:a.y+dy},c2:{x:b.x,y:b.y-dy},b}
}
/** The part of a segment from its start to parameter t (de Casteljau split). */
function head(s:Seg,t:number):Seg{
  const p01=lerp(s.a,s.c1,t),p12=lerp(s.c1,s.c2,t),p23=lerp(s.c2,s.b,t)
  const p012=lerp(p01,p12,t),p123=lerp(p12,p23,t)
  return {a:s.a,c1:p01,c2:p012,b:lerp(p012,p123,t)}
}
const curve=(s:Seg)=>`C ${s.c1.x.toFixed(1)} ${s.c1.y.toFixed(1)}, ${s.c2.x.toFixed(1)} ${s.c2.y.toFixed(1)}, ${s.b.x.toFixed(1)} ${s.b.y.toFixed(1)}`
/** Length of a segment from its start to parameter t (sampled; plenty for drawing). */
function lengthTo(s:Seg,t=1,steps=24){
  let total=0,prev=s.a
  for(let i=1;i<=steps;i++){const p=at(s,(i/steps)*t);total+=Math.hypot(p.x-prev.x,p.y-prev.y);prev=p}
  return total
}

export function journey(modules:JourneyModule[]):Journey{
  const start={x:WIDTH/2,y:40}
  const stops=modules.map((_,i)=>({x:i%2?RIGHT:LEFT,y:TOP+90+i*GAP,side:(i%2?'right':'left') as 'left'|'right'}))
  const finish={x:WIDTH/2,y:(stops.at(-1)?.y??TOP)+170}
  const points=[start,...stops,finish]
  const segs=points.slice(1).map((b,i)=>segment(points[i],b))
  // Topics of module i sit on the road leaving its stop (segment i+1).
  const markers:Journey['markers']=[]
  modules.forEach((m,i)=>m.topics.forEach((t,k)=>{
    const p=at(segs[i+1],(k+1)/(m.topics.length+1))
    markers.push({...p,id:t.id,moduleIndex:i})
  }))
  const flat=modules.flatMap((m,i)=>m.topics.map((t,k)=>({t,i,k,n:m.topics.length})))
  const next=flat.find(f=>!f.t.done)
  const lengths=segs.map(s=>lengthTo(s))
  const total=lengths.reduce((a,b)=>a+b,0)||1
  let car=finish,travelled=total,carTopic:string|null=null,path=segs
  if(next){
    const segIndex=next.i+1,t=(next.k+1)/(next.n+1)
    car=at(segs[segIndex],t)
    carTopic=next.t.id
    travelled=lengths.slice(0,segIndex).reduce((a,b)=>a+b,0)+lengthTo(segs[segIndex],t)
    path=[...segs.slice(0,segIndex),head(segs[segIndex],t)]
  }else if(!flat.length){car=start;travelled=0;path=[]}
  const move=`M ${start.x} ${start.y} `
  return {width:WIDTH,height:finish.y+90,road:move+segs.map(curve).join(' '),start,finish,stops,markers,car,carTopic,
    progress:Math.max(0,Math.min(1,travelled/total)),travelled:path.length?move+path.map(curve).join(' '):''}
}
