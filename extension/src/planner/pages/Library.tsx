/** Library: sandboxes kept for revision (saved automatically on a full pass, or with Save in a chat). */
import React from 'react'
import {db,revert,snapshot} from '../../study/db'
import {dayKey,label} from '../../study/dates'
import type {LibraryItem} from '../../study/types'
import type {Study} from '../data'
import {Empty,Icon,Modal,go,useToast} from '../ui'
import {SandboxRunner} from '../runner'

export function Library({study,open}:{study:Study;open?:string}){
  const toast=useToast()
  const items=[...study.library].sort((a,b)=>b.updated-a.updated)
  const current=items.find(i=>i.id===open)
  const topicTitle=(id:string)=>study.topics.find(t=>t.id===id)?.title??'No topic'
  async function removeItem(item:LibraryItem){
    const changes=[await snapshot('library',item.id),...await Promise.all(study.cards.filter(c=>c.libraryId===item.id).map(c=>snapshot('cards',c.id)))]
    await db.transaction('rw',[db.library,db.cards],async()=>{await db.library.delete(item.id);await db.cards.bulkDelete(changes.slice(1).map(c=>c.id))})
    toast(`Removed ${item.title}`,()=>revert(changes))
  }
  if(!items.length)return <Empty icon="library" title="No saved sandboxes yet">
    <p className="muted">When Run all cases passes in a chat with a topic, the sandbox is saved here and comes back for revision. You can also press Save on a sandbox in the side panel.</p></Empty>
  return <div className="library">
    <div className="page-head"><h2>Library</h2><p className="muted">Programs you solved, kept for revision. They never expire.</p></div>
    <ul className="library-grid">{items.map(item=><li key={item.id} className="card lib-card">
      <header><Icon name="code"/><h3>{item.title}</h3></header>
      <p className="muted small">{topicTitle(item.topicId)} · saved {label(dayKey(item.updated),{month:'short',day:'numeric'})}</p>
      <p>{item.tests.length} test case{item.tests.length===1?'':'s'}{item.total?` · last run ${item.passed}/${item.total} passed`:''}</p>
      <pre className="code-peek">{item.source.split('\n').slice(0,6).join('\n')}</pre>
      <div className="actions"><button className="primary" onClick={()=>go('library',item.id)}>Open</button>
        <button className="ghost icon-only" aria-label={'Remove '+item.title} onClick={()=>void removeItem(item)}><Icon name="trash" size={15}/></button></div>
    </li>)}</ul>
    {current&&<Modal wide title={current.title} onClose={()=>go('library')}><SandboxRunner item={current}/></Modal>}
  </div>
}
