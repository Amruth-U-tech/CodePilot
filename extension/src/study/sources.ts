/**
 * Topic sources (the NotebookLM part): notes, PDFs and page text kept per topic, searched in the
 * browser with MiniSearch (no AI calls) to ground chat answers in the learner's own material.
 */
import MiniSearch from 'minisearch'
import {db,newId,now} from './db'
import {record} from './log'
import type {Chunk,Source} from './types'

export const MAX_SOURCE_CHARS=400_000
/** Split text into ~900-character passages at paragraph or sentence boundaries. */
export function chunkText(text:string,size=900):string[]{
  const clean=text.replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim()
  if(!clean)return []
  const pieces=clean.split(/\n\n+/).flatMap(p=>p.length<=size?[p]:p.match(new RegExp(`[^.!?]{1,${size}}[.!?]*\\s*`,'g'))??[p])
  const chunks:string[]=[]
  let current=''
  for(const piece of pieces){
    if(current&&current.length+piece.length+2>size){chunks.push(current.trim());current=''}
    current+=(current?'\n\n':'')+piece
  }
  if(current.trim())chunks.push(current.trim())
  return chunks
}

export async function addSource(topicId:string,title:string,kind:Source['kind'],text:string,pages?:number){
  const topic=await db.topics.get(topicId)
  if(!topic)throw Error('Choose a topic for this source.')
  const body=text.slice(0,MAX_SOURCE_CHARS)
  const parts=chunkText(body)
  if(!parts.length)throw Error('This source has no readable text. For a scanned PDF, paste a screenshot of the page in a chat instead.')
  const source:Source={id:newId(),topicId,goalId:topic.goalId,title:title.trim().slice(0,120)||'Untitled source',kind,chars:body.length,
    ...(pages?{pages}:{}),created:now()}
  const chunks:Chunk[]=parts.map((part,idx)=>({id:newId(),sourceId:source.id,topicId,idx,text:part}))
  await db.transaction('rw',[db.sources,db.chunks],async()=>{await db.sources.add(source);await db.chunks.bulkAdd(chunks)})
  await record({kind:'source.added',topicId,goalId:topic.goalId,auto:false,text:`Added source "${source.title}" to ${topic.title}`,
    data:{sourceId:source.id,chunks:chunks.length,truncated:text.length>MAX_SOURCE_CHARS}})
  return source
}
export async function deleteSource(id:string){
  await db.transaction('rw',[db.sources,db.chunks],async()=>{await db.chunks.where('sourceId').equals(id).delete();await db.sources.delete(id)})
}
export async function sourceText(id:string,limit=12000){
  const parts=(await db.chunks.where('sourceId').equals(id).sortBy('idx')).map(c=>c.text)
  return parts.join('\n\n').slice(0,limit)
}

export interface Hit {title:string;idx:number;text:string;score:number}
/** The topic's passages that best match a question (keyword search with prefix and fuzzy matching). */
export async function searchSources(topicId:string,query:string,limit=3):Promise<Hit[]>{
  if(!topicId||!query.trim())return []
  const chunks=await db.chunks.where('topicId').equals(topicId).toArray()
  if(!chunks.length)return []
  const titles=new Map((await db.sources.where('topicId').equals(topicId).toArray()).map(s=>[s.id,s.title]))
  const index=new MiniSearch<Chunk>({fields:['text'],storeFields:['text','sourceId','idx']})
  index.addAll(chunks)
  return index.search(query,{prefix:true,fuzzy:0.2,combineWith:'OR'}).slice(0,limit)
    .map(r=>({title:titles.get(r.sourceId as string)??'Source',idx:Number(r.idx),text:String(r.text),score:r.score}))
}
/** Passages formatted for the chat's context field, within a character budget. */
export function grounding(hits:Hit[],budget=3000){
  let out=''
  for(const h of hits){
    const block=`[Source: ${h.title} · part ${h.idx+1}]\n${h.text}\n\n`
    if(out.length+block.length>budget){
      const room=budget-out.length
      if(room>200)out+=block.slice(0,room)
      break
    }
    out+=block
  }
  return out.trim()
}

/** The learner's excerpt plus source passages, within the chat context limit (8,192 bytes). */
export function fitContext(excerpt:string,passages:string,maxBytes=8000){
  const size=(s:string)=>new TextEncoder().encode(s).length
  if(!passages)return excerpt
  const joined=(p:string)=>excerpt?`${excerpt}\n\n${p}`:p
  let p=passages
  while(p&&size(joined(p))>maxBytes)p=p.slice(0,Math.floor(p.length*0.8))
  return p.length>200?joined(p):excerpt
}

/** Text of a PDF, read in the browser with pdf.js (loaded only when needed). */
export async function pdfText(data:ArrayBuffer,maxPages=300){
  const pdfjs=await import('pdfjs-dist')
  const worker=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc=worker
  const task=pdfjs.getDocument({data:new Uint8Array(data)})
  const doc=await task.promise
  try{
    const pages=Math.min(doc.numPages,maxPages)
    const out:string[]=[]
    let size=0
    for(let n=1;n<=pages&&size<MAX_SOURCE_CHARS;n++){
      const page=await doc.getPage(n)
      const content=await page.getTextContent()
      const text=content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('').replace(/[ \t]+\n/g,'\n')
      out.push(text);size+=text.length
    }
    return {text:out.join('\n\n'),pages:doc.numPages}
  }finally{await task.destroy()}
}
