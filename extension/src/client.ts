import {validEvent} from './protocol'
import type {OwnKey} from './settings'
export interface Session {session_id:string;token:string;server?:string}
export interface Packet {v:1;type:string;event_id:string;session_id:string;turn_id:string;seq?:number;payload:Record<string,any>}
export interface Health {ready:boolean;public:boolean;pairing_required:boolean;ai_available:boolean;providers:string[];free_messages_per_day:number|null}
const LOCAL='http://127.0.0.1:8765'
const sessions=(server:string)=>server.replace(/\/$/,'')+'/v1/sessions'
export function packet(session:string,turn:string,type:string,payload:Record<string,unknown>):Packet{
  const event={v:1 as const,type,event_id:crypto.randomUUID(),session_id:session,turn_id:turn,payload}
  if(!validEvent(event))throw Error('The request exceeds a field limit or has an invalid format.')
  return event
}
// A free hosted server may be asleep; waking it can take up to a minute.
const WAKE_MS=75000
async function request(url:string,token:string,method='POST',timeout=WAKE_MS){
  const res=await fetch(url,{method,headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(timeout)})
  if(!res.ok)throw Error(res.status===403?'Pairing or session expired. Connect again.':'CodePilot server returned '+res.status)
  return method==='DELETE'?null:await res.json()
}
export async function health(server:string):Promise<Health>{
  const res=await fetch(server.replace(/\/$/,'')+'/healthz',{signal:AbortSignal.timeout(WAKE_MS)})
  if(!res.ok)throw Error('CodePilot server returned '+res.status)
  return {public:false,pairing_required:true,ai_available:false,providers:[],free_messages_per_day:null,...await res.json()}
}
/** Open a server session. Public servers need no pairing code; an own API key is optional. */
export async function openSession(server:string,{pairing,ownKey}:{pairing?:string;ownKey?:OwnKey}={}):Promise<Session>{
  let res:Response
  try{
    res=await fetch(sessions(server),{method:'POST',signal:AbortSignal.timeout(WAKE_MS),
      headers:{'Content-Type':'application/json',...(pairing?{Authorization:'Bearer '+pairing}:{})},
      body:JSON.stringify(ownKey?{byok:{provider:ownKey.provider,key:ownKey.key,...(ownKey.model?{model:ownKey.model}:{})}}:{})})
  }catch{throw Error('Cannot reach the CodePilot server at '+server+'.')}
  if(!res.ok){
    const detail=await res.json().then(b=>typeof b?.detail==='string'?b.detail:'').catch(()=>'')
    throw Error(res.status===403?'Pairing code or extension ID was rejected.':detail||'CodePilot server returned '+res.status)
  }
  const {session_id,token}=await res.json()
  return {session_id,token,server}
}
export const pair=(code:string,server=LOCAL,ownKey?:OwnKey)=>openSession(server,{pairing:code,ownKey})
export const endSession=(s:Session)=>request(sessions(s.server??LOCAL)+'/'+s.session_id,s.token,'DELETE',10000)
export class Client{
  private socket?:WebSocket
  private timer?:ReturnType<typeof setTimeout>
  private closed=false
  private attempts=0
  constructor(private session:Session,private cursor:()=>number,private receive:(p:Packet)=>void,private status:(s:string)=>void){}
  private get base(){return sessions(this.session.server??LOCAL)}
  async connect(){
    if(this.closed)return
    this.status('Connecting')
    try{
      const {ticket}=await request(this.base+'/'+this.session.session_id+'/tickets',this.session.token)
      if(this.closed)return
      const ws=new WebSocket(this.base.replace(/^http/,'ws')+'/'+this.session.session_id+'/events')
      this.socket=ws
      ws.onopen=()=>{
        ws.send(JSON.stringify({ticket}))
        ws.send(JSON.stringify(packet(this.session.session_id,'resume','resume',{after:this.cursor()})))
        this.attempts=0;this.status('Connected')
      }
      ws.onmessage=({data})=>{
        try{
          const evt=JSON.parse(data)
          if(!validEvent(evt)||evt.session_id!==this.session.session_id||!Number.isInteger(evt.seq))throw Error()
          if(evt.seq>this.cursor())this.receive(evt)
        }catch{ws.close(1008,'Invalid event')}
      }
      ws.onclose=evt=>{
        if(this.closed)return
        if([1008,4001,4009].includes(evt.code)){this.status('Session expired');return}
        this.retry()
      }
    }catch(e){if(!this.closed){if(String(e).includes('expired'))this.status('Session expired');else this.retry()}}
  }
  private retry(){
    this.status('Disconnected')
    this.timer=setTimeout(()=>this.connect(),Math.min(15000,1000*2**Math.min(this.attempts++,4)))
  }
  send(event:Packet){
    if(this.socket?.readyState!==WebSocket.OPEN)throw Error('Connect to the CodePilot server to send this message.')
    this.socket.send(JSON.stringify(event))
  }
  close(){this.closed=true;clearTimeout(this.timer);this.socket?.close()}
}
