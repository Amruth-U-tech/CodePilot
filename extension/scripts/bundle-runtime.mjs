import fs from 'node:fs/promises'
import path from 'node:path'
import {createHash} from 'node:crypto'
import ts from 'typescript'
const dist = path.resolve('dist')
const runtime = path.join(dist,'runtime')
await fs.mkdir(runtime,{recursive:true})
await fs.copyFile('manifest.json', path.join(dist,'manifest.json'))
async function compile(name) {
  const source = await fs.readFile('src/sandbox/'+name+'.ts','utf8')
  return ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
}
await fs.writeFile(path.join(dist,'frame.js'),await compile('frame'))
const vendor = name => fs.readFile(path.join('node_modules/pyodide',name))
const loader = (await vendor('pyodide.js')).toString()
const engine = (await vendor('pyodide.asm.js')).toString()
const maximum = '"maximum":4294967296/65536'
if (engine.split(maximum).length !== 2) throw Error('Review the Pyodide memory declaration before updating')
const guest = [loader,engine.replace(maximum,'"maximum":4096'),await compile('worker')].join('\n;\n')
const digests = {}
for (const [name, bytes] of Object.entries({'worker.js':Buffer.from(guest),'pyodide.asm.wasm':await vendor('pyodide.asm.wasm'),'python_stdlib.zip':await vendor('python_stdlib.zip'),'pyodide-lock.json':await vendor('pyodide-lock.json')})) {
  await fs.writeFile(path.join(runtime,name),bytes)
  digests[name]=createHash('sha256').update(bytes).digest('hex')
}
await fs.writeFile(path.join(runtime,'integrity.json'),JSON.stringify(digests))
await fs.copyFile('node_modules/pyodide/README.md',path.join(runtime,'PYODIDE-README.md'))
await fs.copyFile('../contracts/events.v1.json',path.join(dist,'events.v1.json'))
const notices=path.join(dist,'licenses')
await fs.mkdir(notices,{recursive:true})
await fs.cp('licenses',notices,{recursive:true})
const lock=JSON.parse(await fs.readFile('package-lock.json','utf8'))
for(const [dir,pkg] of Object.entries(lock.packages)){
  if(!dir||pkg.dev)continue
  // Optional platform packages (for example pdf.js's Node canvas for other systems) may be absent.
  const names=await fs.readdir(dir).catch(error=>{if(error.code==='ENOENT'&&pkg.optional)return [];throw error})
  for(const name of names.filter(n=>/^(license|copying|notice)(\..*)?$/i.test(n))){
    const source=path.join(dir,name)
    if((await fs.stat(source)).isFile()){
      const label=dir.replaceAll('node_modules/','').replaceAll('/','-')
      await fs.copyFile(source,path.join(notices,label+'-'+name))
    }
  }
}
