// Classic script in the manifest's unique-origin sandbox page.
window.addEventListener('message', function bootstrap(event) {
  if (event.source !== parent || event.data?.type !== 'init' || event.ports.length !== 1) return
  window.removeEventListener('message',bootstrap)
  const port = event.ports[0]
  port.postMessage({type:'progress',stage:'Creating worker'})
  const {script,assets,source,stdin} = event.data
  const url = URL.createObjectURL(new Blob([script],{type:'application/javascript'}))
  const worker = new Worker(url)
  const dispose = () => { worker.terminate(); URL.revokeObjectURL(url); port.close() }
  worker.onmessage = msg => port.postMessage(msg.data)
  worker.onerror = () => port.postMessage({type:'terminal', status:'runtime_unavailable',message:'Python worker failed to start.'})
  port.onmessage = dispose
  window.addEventListener('pagehide',dispose,{once:true})
  worker.postMessage({assets,source,stdin})
})
