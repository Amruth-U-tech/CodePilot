import {validEvent} from './protocol'
const base='http://127.0.0.1:8765/v1/sessions'
export interface Session {session_id:string;token:string}
export interface Packet {v:1;type:string;event_id:string;session_id:string;turn_id:string;seq?:number;payload:Record<string,any>}
export function packet(session:string,turn:string,type:string,payload:Record<string,unknown>):Packet{
  const event={v:1 as const,type,event_id:crypto.randomUUID(),session_id:session,turn_id:turn,payload}
  if(!validEvent(event))throw Error('The request exceeds a field limit or has an invalid format.')
  return event
}
async function request(url:string,token:string,method='POST'){
  const res=await fetch(url,{method,headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(5000)})
  if(!res.ok)throw Error(res.status===403?'Pairing or session expired. Connect again.':'Local API returned '+res.status)
  return method==='DELETE'?null:await res.json()
}
export async function pair(code:string):Promise<Session>{
  const {session_id,token}=await request(base,code)
  return {session_id,token}
}
export const endSession=(s:Session)=>request(base+'/'+s.session_id,s.token,'DELETE')
export class Client{
  private socket?:WebSocket
  private timer?:ReturnType<typeof setTimeout>
  private closed=false
  private attempts=0
  constructor(private session:Session,private cursor:()=>number,private receive:(p:Packet)=>void,private status:(s:string)=>void){}
  async connect(){
    if(this.closed)return
    this.status('Connecting')
    try{
      const {ticket}=await request(base+'/'+this.session.session_id+'/tickets',this.session.token)
      if(this.closed)return
      const ws=new WebSocket(base.replace('http:','ws:')+'/'+this.session.session_id+'/events')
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
    if(this.socket?.readyState!==WebSocket.OPEN)throw Error('Connect the local backend to send this message.')
    this.socket.send(JSON.stringify(event))
  }
  close(){this.closed=true;clearTimeout(this.timer);this.socket?.close()}
}
