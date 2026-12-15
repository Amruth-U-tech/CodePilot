import {test,expect} from 'vitest'
import {activeCard,applyProposal,changeSource,compactHistory,event,fresh,index,liveIds,suiteReport,summary,touch,verdict} from '../src/store'
import type {CaseResult,Chat,Turn} from '../src/store'
import type {Packet} from '../src/client'

let seq=0
function ask(chat:Chat,question:string,payload?:Record<string,unknown>):Turn{
  const t:Turn={id:'t'+(++seq),question,answer:'',error:'',explanation:''}
  chat.turns.push(t)
  if(payload)event(chat,{seq:chat.seq+1,turn_id:t.id,type:'artifact.ready',payload} as Packet)
  return t
}
const tests=[{name:'Example 1',kind:'sample',input:'1 2 3',expected:'6',why:'given'},{name:'Empty',kind:'edge',input:'',expected:'0',why:'no numbers'}]

test('each chat indexes its 3 newest sandboxes; the 4th expires the oldest, which stays readable and can reopen',()=>{
  const chat=fresh()
  const made=['Two pointer','Two Sum','Sliding window','Binary search'].map(title=>ask(chat,'q '+title,{source:`# ${title}`,title,tests:[]}).card!)
  expect(liveIds(chat)).toEqual(made.slice(1).map(c=>c.id))
  expect(made[0].expired).toBe(true)
  expect(made[0].source).toBe('# Two pointer')
  expect(activeCard(chat)).toBe(made[3])
  index(chat,made[0])
  expect(liveIds(chat)).toEqual([made[2].id,made[3].id,made[0].id])
  expect([made[0].expired,made[1].expired]).toEqual([undefined,true])
  expect(activeCard(chat)).toBe(made[0])
})

test('the scratch editor joins the index once it holds code, and the active sandbox is what gets sent',()=>{
  const chat=fresh()
  const scratch=chat.turns[0].card!
  touch(chat,scratch)
  expect(liveIds(chat)).toEqual([])
  changeSource(scratch,'print("mine")');touch(chat,scratch)
  expect(liveIds(chat)).toEqual([scratch.id])
  const ai=ask(chat,'sum',{source:'print(sum(map(int,input().split())))',title:'Sum',tests}).card!
  expect(activeCard(chat)).toBe(ai)
  touch(chat,scratch)
  expect(activeCard(chat)).toBe(scratch)
})

test('AI test cases fill the Input box; a repair brings its own cases with the revision',()=>{
  const chat=fresh()
  const t=ask(chat,'sum',{source:'print(1)',title:'Sum',tests})
  expect([t.card!.stdin,t.card!.tests?.length,t.card!.title]).toEqual(['1 2 3',2,'Sum'])
  event(chat,{seq:chat.seq+1,turn_id:t.id,type:'artifact.ready',payload:{source:'print(2)',tests:[tests[1]]}} as Packet)
  expect(t.card!.proposal).toBe('print(2)')
  applyProposal(t.card!)
  expect([t.card!.source,t.card!.tests?.map(c=>c.name)]).toEqual(['print(2)',['Empty']])
})

test('older chats get an index from their newest sandboxes',()=>{
  const chat=fresh()
  for(const n of [1,2,3,4,5])ask(chat,'q'+n,{source:'print('+n+')',tests:[]})
  delete chat.live
  for(const t of chat.turns)delete t.card?.expired
  expect(liveIds(chat).length).toBe(3)
  expect(chat.turns.filter(t=>t.card?.expired).length).toBe(2)
})

test('cases pass on matching output, ignoring trailing spaces; no expected output means no verdict',()=>{
  expect(verdict('completed','6  \n\n','6')).toBe(true)
  expect(verdict('completed','7','6')).toBe(false)
  expect(verdict('python_error','6','6')).toBe(false)
  expect(verdict('completed','6','  ')).toBe(null)
})

test('a Run all report names every case and stays within the run.result limit',()=>{
  const big='x'.repeat(40000)
  const results:CaseResult[]=Array.from({length:8},(_,i)=>({name:'case '+i,kind:'edge',input:big,expected:i%2?'':big,
    status:i===2?'python_error':'completed',stdout:big,stderr:i===2?'Traceback ... ZeroDivisionError':'',passed:i%2?null:i!==2}))
  const report=suiteReport(results)
  expect(report.status).toBe('python_error')
  for(let i=0;i<8;i++)expect(report.stdout).toContain(`Case ${i+1} · case ${i}`)
  expect(report.stderr).toContain('ZeroDivisionError')
  const bytes=new TextEncoder().encode(report.stdout).length+new TextEncoder().encode(report.stderr).length
  expect(bytes).toBeLessThanOrEqual(65536)
  expect(summary(results)).toBe('3 of 4 cases passed · 4 without expected output')
})

test('history keeps the page excerpt and notes a screenshot, so follow-up questions keep the problem',()=>{
  const chat=fresh()
  const t=ask(chat,'Help me solve this problem.')
  t.context='Given an array nums, return the indices of two numbers that add up to target.'
  t.image='data:image/jpeg;base64,AAAA'
  const learner=compactHistory(chat).find(item=>item.role==='learner')!
  expect(learner.text).toContain('[Page excerpt]')
  expect(learner.text).toContain('add up to target')
  expect(learner.text).toContain('[Screenshot attached')
  expect(learner.text).not.toContain('base64')
})
