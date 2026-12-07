const enc = new TextEncoder()
export const bytes = (s:string) => enc.encode(s).length
export async function digest(source:string | ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256',typeof source === 'string'?enc.encode(source):source)
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}
export interface Result {status:string;stdout:string;stderr:string;duration_ms:number}
let bundle:Promise<Record<string,ArrayBuffer>> | undefined
function runtime(){
  return bundle ??= (async()=>{
    const prefix=chrome.runtime.getURL('runtime/')
    const manifest=await (await fetch(prefix+'integrity.json')).json()
    const files:Record<string,ArrayBuffer>={}
    await Promise.all(['worker.js','pyodide.asm.wasm','python_stdlib.zip','pyodide-lock.json'].map(async name=>{
      const response=await fetch(prefix+name)
      if(!response.ok)throw Error('Missing runtime asset '+name)
      const data=await response.arrayBuffer()
      if(await digest(data)!==manifest[name])throw Error('Runtime integrity check failed.')
      files[name]=data
    }))
    return files
  })().catch(error=>{bundle=undefined;throw error})
}
let stopActive:(()=>void)|undefined
export function stop(){stopActive?.()}
export async function execute(source:string, stdin:string, update:(state:string,stdout:string,stderr:string)=>void):Promise<Result>{
  if(stopActive)throw Error('A run is already active.')
  if(bytes(source)>65536||bytes(stdin)>16384)throw Error('Source or stdin exceeds its size limit.')
  const frame=document.createElement('iframe')
  frame.hidden=true; frame.setAttribute('sandbox','allow-scripts')
  const channel=new MessageChannel()
  const start=performance.now()
  return new Promise(resolve=>{
    let stdout='',stderr='',used=0,done=false,ready=false
    let stage='Opening sandbox'
    let timer=setTimeout(()=>finish('timed_out','Python startup timed out during '+stage.toLowerCase()+'.'),60000)
    function finish(status:string, message=''){
      if(done)return
      done=true;clearTimeout(timer);window.removeEventListener('pagehide',stop)
      channel.port1.postMessage('dispose');channel.port1.close();frame.remove();stopActive=undefined
      resolve({status,stdout,stderr:stderr+message,duration_ms:Math.round(performance.now()-start)})
    }
    stopActive=()=>finish('cancelled')
    window.addEventListener('pagehide',stop,{once:true})
    channel.port1.onmessage=({data})=>{
      if(done||!data||typeof data!=='object')return
      if(data.type==='progress'&&['Creating worker','Loading interpreter'].includes(data.stage)){
        stage=data.stage;update(stage,stdout,stderr)
      }else if(data.type==='ready'&&!ready){
        ready=true;clearTimeout(timer);timer=setTimeout(()=>finish('timed_out'),5000);update('Running',stdout,stderr)
      }else if((data.type==='stdout'||data.type==='stderr')&&typeof data.text==='string'){
        const encoded=enc.encode(data.text.slice(0,65536))
        const room=65536-used
        const part=new TextDecoder().decode(encoded.subarray(0,room))
        used+=Math.min(room,encoded.length)
        if(data.type==='stdout')stdout+=part;else stderr+=part
        update('Running',stdout,stderr)
        if(encoded.length>room||data.text.length>65536)finish('output_limit')
      }else if(data.type==='terminal'&&['completed','python_error','resource_limit','runtime_unavailable','output_limit'].includes(data.status)){
        finish(data.status,typeof data.message==='string'?data.message.slice(0,1024):'')
      }
    }
    frame.onload=async()=>{
      try{
        stage='Verifying runtime assets';update(stage,stdout,stderr)
        const {'worker.js':script,...assets}=await runtime()
        stage='Starting worker'
        if(!done)frame.contentWindow!.postMessage({type:'init',script,assets,source,stdin},'*',[channel.port2])
      }catch(error){finish('runtime_unavailable',String(error))}
    }
    frame.src=chrome.runtime.getURL('sandbox.html')
    document.body.append(frame);update('Starting Python',stdout,stderr)
  })
}
