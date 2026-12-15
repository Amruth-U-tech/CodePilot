/** Small shared pieces of the planner: icons, progress ring, status pill, toasts, router, modal. */
import React,{createContext,useCallback,useContext,useEffect,useState} from 'react'
import {AnimatePresence,motion} from 'motion/react'
import {STATUS_LABEL} from '../study/records'
import type {Status} from '../study/types'

const PATHS:Record<string,string>={
  today:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  roadmap:'<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>',
  board:'<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  revise:'<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  dashboard:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  log:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  library:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  settings:'<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',check:'<path d="m5 12 5 5L20 7"/>',
  flame:'<path d="M12 22c4 0 7-3 7-7 0-5-4-7-5-11-2 3-3 4-3 7-1-1-2-2-2-4-2 2-4 5-4 8 0 4 3 7 7 7z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',x:'<path d="M6 6l12 12M18 6 6 18"/>',
  left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',upload:'<path d="M12 16V4M6 10l6-6 6 6M4 20h16"/>',
  sparkles:'<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
  play:'<path d="M7 4l13 8-13 8z"/>',pause:'<path d="M8 4v16M16 4v16"/>',undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  code:'<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>',cards:'<rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 2h12a2 2 0 0 1 2 2v12"/>',
  file:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',moon:'<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
  up:'<path d="m18 15-6-6-6 6"/>',down:'<path d="m6 9 6 6 6-6"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
}
export function Icon({name,size=18,label}:{name:keyof typeof PATHS|string;size?:number;label?:string}){
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
    strokeLinecap="round" strokeLinejoin="round" role={label?'img':undefined} aria-label={label} aria-hidden={label?undefined:true}
    dangerouslySetInnerHTML={{__html:PATHS[name]??''}}/>
}

/** Progress ring (0–1) with an optional centre label. */
export function Ring({value,size=40,stroke=5,label,title}:{value:number;size?:number;stroke?:number;label?:string;title?:string}){
  const r=(size-stroke)/2,c=2*Math.PI*r,v=Math.max(0,Math.min(1,value||0))
  return <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={title??`${Math.round(v*100)}%`}>
    <circle cx={size/2} cy={size/2} r={r} className="ring-track" strokeWidth={stroke} fill="none"/>
    <motion.circle cx={size/2} cy={size/2} r={r} className="ring-value" strokeWidth={stroke} fill="none" strokeLinecap="round"
      strokeDasharray={c} initial={{strokeDashoffset:c}} animate={{strokeDashoffset:c*(1-v)}} transition={{duration:0.8,ease:'easeOut'}}
      transform={`rotate(-90 ${size/2} ${size/2})`}/>
    {label!==undefined&&<text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-label" fontSize={size*0.26}>{label}</text>}
  </svg>
}
export const pct=(v:number)=>Math.round(Math.max(0,Math.min(1,v))*100)+'%'
export function StatusPill({status}:{status:Status}){return <span className={'pill status-'+status}>{STATUS_LABEL[status]}</span>}
export function Empty({icon,title,children}:{icon:string;title:string;children?:React.ReactNode}){
  return <div className="empty"><div className="empty-icon"><Icon name={icon} size={28}/></div><h3>{title}</h3>{children}</div>
}
export function minutesText(m:number){
  const v=Math.round(m)
  return v>=60?`${Math.floor(v/60)} h${v%60?` ${v%60} min`:''}`:`${v} min`
}

// Toasts with an optional Undo -----------------------------------------------------------
interface Toast {id:number;text:string;undo?:()=>Promise<unknown>|void}
const ToastContext=createContext<(text:string,undo?:Toast['undo'])=>void>(()=>{})
export const useToast=()=>useContext(ToastContext)
let toastId=0
export function Toasts({children}:{children:React.ReactNode}){
  const [items,setItems]=useState<Toast[]>([])
  const push=useCallback((text:string,undo?:Toast['undo'])=>{
    const id=++toastId
    setItems(list=>[...list.slice(-2),{id,text,undo}])
    setTimeout(()=>setItems(list=>list.filter(t=>t.id!==id)),undo?7000:3500)
  },[])
  return <ToastContext.Provider value={push}>{children}
    <div className="toasts" role="status" aria-live="polite"><AnimatePresence>{items.map(t=><motion.div key={t.id} className="toast"
      initial={{opacity:0,y:16,scale:0.97}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,y:8}}>
      <span>{t.text}</span>{t.undo&&<button onClick={async()=>{setItems(l=>l.filter(x=>x.id!==t.id));await t.undo!()}}><Icon name="undo" size={14}/> Undo</button>}
    </motion.div>)}</AnimatePresence></div>
  </ToastContext.Provider>
}

// Hash router: #/page/argument ---------------------------------------------------------
export function useRoute(){
  const read=()=>{const [page='today',arg='']=location.hash.replace(/^#\/?/,'').split('/');return {page,arg:decodeURIComponent(arg)}}
  const [route,setRoute]=useState(read)
  useEffect(()=>{const on=()=>setRoute(read());window.addEventListener('hashchange',on);return ()=>window.removeEventListener('hashchange',on)},[])
  return route
}
export const go=(page:string,arg='')=>{location.hash='#/'+page+(arg?'/'+encodeURIComponent(arg):'')}

export function Modal({title,onClose,children,wide}:{title:string;onClose:()=>void;children:React.ReactNode;wide?:boolean}){
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)},[onClose])
  return <div className="overlay" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
    <motion.div className={'modal'+(wide?' wide':'')} role="dialog" aria-modal="true" aria-label={title} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}>
      <header><h2>{title}</h2><button className="ghost icon-only" aria-label="Close" onClick={onClose}><Icon name="x"/></button></header>
      {children}
    </motion.div></div>
}
