// Built as a classic worker, after the pinned Pyodide loader and Emscripten module.
declare function loadPyodide(options: object): Promise<{
  setStdout(config: object): void; setStderr(config: object): void; setStdin(config: object):void;
  runPythonAsync(source:string, options:object):Promise<unknown>
}>
// Pyodide reports "PythonError: Traceback ..." including its own runner frames
// (/lib/python3xx.zip/_pyodide/...). Show the learner a standard traceback that
// starts at solution.py, as CPython would.
function learnerTraceback(text:string){
  const body = text.replace(/^PythonError:\s*/,'')
  const lines = body.split('\n')
  const head = lines.indexOf('Traceback (most recent call last):')
  const first = lines.findIndex(line => line.startsWith('  File "solution.py"'))
  if (head < 0 || first < 0) return body
  return [lines[head], ...lines.slice(first)].join('\n')
}
globalThis.onmessage = async event => {
  globalThis.onmessage = null
  const {assets,source,stdin} = event.data
  const base = 'https://runtime.invalid/'
  const send = globalThis.postMessage.bind(globalThis)
  send({type:'progress',stage:'Loading interpreter'})
  let started = false
  let used = 0
  const limit = 65536
  // The bootstrap resolves a closed list of bytes. No call delegates to native fetch.
  globalThis.fetch = async input => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const name = url.startsWith(base) ? url.slice(base.length) : ''
    if (!Object.hasOwn(assets,name)) throw Error('Network unavailable in the Python sandbox.')
    return new Response(assets[name],{headers:{'Content-Type':name.endsWith('.wasm')?'application/wasm':'application/octet-stream'}})
  }
  const stream = (type:string) => {
    const decoder = new TextDecoder()
    return {write(bytes:Uint8Array) {
      const n = Math.min(bytes.length,limit-used)
      if(n) send({type,text:decoder.decode(bytes.subarray(0,n),{stream:true})})
      used += n
      if(n < bytes.length) {
        send({type:'terminal',status:'output_limit'})
        throw Error('Output limit reached')
      }
      return bytes.length
    }}
  }
  try {
    const py = await loadPyodide({indexURL:base, jsglobals:Object.create(null), stdout:()=>{},stderr:()=>{}})
    // Runtime boot has consumed the packaged bytes. Close host capabilities before user code.
    for (const name of ['fetch','XMLHttpRequest','WebSocket','WebTransport','EventSource','Worker','SharedWorker','BroadcastChannel','indexedDB','caches','importScripts']) {
      Object.defineProperty(globalThis,name,{value:undefined,configurable:false,writable:false})
    }
    const lines = stdin === '' ? [] : stdin.split('\n')
    if (lines.at(-1) === '') lines.pop()
    py.setStdin({stdin:()=>lines.shift() ?? undefined})
    py.setStdout(stream('stdout')); py.setStderr(stream('stderr'))
    started = true
    send({type:'ready'})
    await py.runPythonAsync(source,{filename:'solution.py'})
    send({type:'terminal',status:'completed'})
  } catch(error) {
    const message = learnerTraceback(String(error)).slice(-16000)
    if(started) send({type:'stderr',text:message+'\n'})
    send({type:'terminal',status:started?(message.includes('MemoryError')?'resource_limit':'python_error'):'runtime_unavailable',message:started?'':message})
  }
}
