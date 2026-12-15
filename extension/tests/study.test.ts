import 'fake-indexeddb/auto'
import {beforeEach,expect,test,vi} from 'vitest'
import {StudyDB,db,getSettings,setSettings,useDatabase} from '../src/study/db'
import {addDays,dayKey,daysBetween,endOfDay,isDay,weekStart} from '../src/study/dates'
import {fresh,gradeFor,recall,review} from '../src/study/fsrs'
import {addTime,edit,record,remove,restore} from '../src/study/log'
import {dueQueue,goalProgress,mastery,minutesByDay,onTrack,practice,streak,weakTopics} from '../src/study/progress'
import {makeCard,makeTask,makeTopic} from '../src/study/records'
import {addFlashcards,completeTasks,homeGoal,keepSandbox,onActivity,replanIfNeeded,resolveTopic,reviewCard,setStatus,toggleTask} from '../src/study/rules'
import {buildSchedule,shiftUnfinished} from '../src/study/schedule'
import {createGoal,deleteGoal,rescheduleGoal} from '../src/study/plan'
import {LIMITS,loadSummary} from '../src/study/summary'
import {chunkText,grounding,searchSources,addSource} from '../src/study/sources'
import {nextAt,reminderMessage,todayCounts} from '../src/study/remind'
import {cleanRoadmap} from '../src/study/api'
import * as bridge from '../src/study/chat-bridge'
import {exportData,importData,parseBackup} from '../src/study/backup'
import {fresh as freshChat,card as newCard} from '../src/store'
import type {StudyEvent,Task} from '../src/study/types'

let n=0
beforeEach(()=>{useDatabase(new StudyDB('study-test-'+(++n)))})
const today=dayKey()
let ids=0
const id=()=>'id'+(++ids)

test('day keys survive month ends and daylight saving',()=>{
  expect(addDays('2026-01-31',1)).toBe('2026-02-01')
  expect(addDays('2026-03-28',2)).toBe('2026-03-30')
  expect(daysBetween('2026-03-01','2026-04-01')).toBe(31)
  expect(weekStart('2026-12-20')).toBe('2026-12-14')
  expect([isDay('2026-02-30'),isDay('2026-02-28'),isDay('x')]).toEqual([false,true,false])
})

test('the scheduler fills study days, keeps revision and mock-test time, splits long topics and reports overflow',()=>{
  const topics=[{id:'a',title:'Arrays',minutes:90,kind:'learn' as const},{id:'b',title:'Two pointers',minutes:30,kind:'practice' as const}]
  const plan=buildSchedule({goalId:'g',topics,start:'2026-12-14',deadline:'2026-12-31',hoursPerDay:1,studyDays:[1,2,3,4,5]},id)
  const learn=plan.tasks.filter(t=>t.kind==='learn')
  expect(learn.map(t=>[t.day,t.minutes,t.title])).toEqual([['2026-12-14',48,'Arrays (part 1 of 2)'],['2026-12-15',42,'Arrays (part 2 of 2)']])
  // 6 minutes left on Tuesday is below the 15-minute block, so practice starts on Wednesday in one piece.
  expect(plan.tasks.filter(t=>t.kind==='practice').map(t=>[t.day,t.minutes,t.title])).toEqual([['2026-12-16',30,'Two pointers']])
  expect(plan.tasks.filter(t=>t.kind==='revise').every(t=>t.minutes===12&&t.day>'2026-12-14')).toBe(true)
  expect(plan.tasks.filter(t=>t.kind==='quiz').map(t=>t.day)).toEqual(['2026-12-30','2026-12-31'])
  expect(plan.overflowMinutes).toBe(0)
  expect(plan.tasks.every(t=>t.day>='2026-12-14'&&[1,2,3,4,5].includes(new Date(t.day+'T12:00').getDay()))).toBe(true)
  const tight=buildSchedule({goalId:'g',topics:[{id:'c',title:'Graphs',minutes:600,kind:'learn'}],start:'2026-12-14',deadline:'2026-12-15',hoursPerDay:1,studyDays:[]},id)
  expect(tight.overflowMinutes).toBeGreaterThan(0)
  expect(tight.tasks.filter(t=>t.kind==='learn').reduce((s,t)=>s+t.minutes,0)).toBe(600)
  const short=buildSchedule({goalId:'g',topics:[{id:'d',title:'Tiny',minutes:20,kind:'learn'}],start:'2026-12-14',deadline:'',hoursPerDay:0.25,studyDays:[]},id)
  expect(short.tasks.filter(t=>t.kind==='learn').reduce((s,t)=>s+t.minutes,0)).toBe(20)
})

test('unfinished tasks move to the next study days with room; past revision blocks are dropped',()=>{
  const t=(day:string,minutes:number,kind:Task['kind']='learn',done=false):Task=>({...makeTask('g','x',day,'t',kind,minutes,'auto'),done})
  const tasks=[t('2026-12-10',40),t('2026-12-11',30),t('2026-12-11',10,'revise'),t('2026-12-12',20,'learn',true),t('2026-12-14',50)]
  const {moves,drop}=shiftUnfinished(tasks,'2026-12-14',1,[1,2,3,4,5])
  expect(moves.map(m=>m.to)).toEqual(['2026-12-15','2026-12-16'])
  expect(drop).toEqual([tasks[2].id])
})

test('FSRS reviews push the next date out; a quiz score maps to a rating',()=>{
  const start=new Date('2026-12-15T09:00').getTime()
  const s=review(fresh(start),3,start)
  expect(s.due).toBeGreaterThan(start+86_400_000)
  expect(recall(s,start)).toBeCloseTo(1,1)
  expect(recall(fresh(start),start)).toBe(0)
  expect([gradeFor(1),gradeFor(0.8),gradeFor(0.5),gradeFor(0.2)]).toEqual([4,3,2,1])
})

const ev=(e:Partial<StudyEvent>):StudyEvent=>({id:id(),ts:Date.now(),day:today,kind:'note',topicId:'t',goalId:'g',minutes:0,text:'',data:{},auto:true,...e})
test('mastery, streak and on-track come from the log',()=>{
  const runs=[ev({kind:'cases.run',data:{passed:2,judged:4}}),ev({kind:'cases.run',data:{passed:4,judged:4}}),ev({kind:'cases.run',data:{passed:0,judged:0}})]
  expect(practice('t',runs)).toBe(0.75)
  expect(mastery('t',[...runs,ev({kind:'quiz',data:{score:0}})],[],Date.now())).toBeCloseTo(0.5)
  expect(mastery('none',[],[],Date.now())).toBe(0)
  const days=[ev({kind:'time',minutes:12}),ev({kind:'review',day:addDays(today,-1)}),ev({kind:'time',minutes:5,day:addDays(today,-2)}),ev({kind:'time',minutes:30,day:addDays(today,-3)})]
  expect(streak(days,today)).toBe(2)
  expect(streak(days.slice(1),today)).toBe(1)
  expect(minutesByDay([ev({kind:'time',minutes:10}),ev({kind:'time',minutes:5,deleted:true})]).get(today)).toBe(10)
  const plan=[{...makeTask('g','t',addDays(today,-2),'a','learn',30,'auto')},{...makeTask('g','t',today,'b','learn',30,'auto'),done:true}]
  expect(onTrack(plan,today)).toMatchObject({planned:2,done:1,behindDays:1,state:'behind'})
  expect(onTrack([],today).state).toBe('none')
})

test('the revision queue takes the most overdue cards within the daily minutes',()=>{
  const topic={id:'t',goalId:'g'}
  const cards=[makeCard(topic,'sandbox','s','',Date.now()-3*86_400_000),makeCard(topic,'topic','a','',Date.now()-86_400_000),
    makeCard(topic,'flashcard','f','',Date.now()),makeCard(topic,'flashcard','later','',endOfDay(today)+1000)]
  const q=dueQueue(cards,today,12)
  expect(q.queue.map(c=>c.front)).toEqual(['s','a'])
  expect([q.due,q.minutes]).toEqual([3,12])
  expect(dueQueue(cards,today,1).queue.length).toBe(1)
})

test('chats find their topic: the plan topic named, the same name, or a new topic in "From your chats"',async()=>{
  const first=await resolveTopic({name:'Two Pointers',subject:'DSA'})
  const goal=await homeGoal()
  expect(goal.title).toBe('Everyday learning')
  expect(first).toMatchObject({title:'Two Pointers',goalId:goal.id})
  const inbox=await db.topics.get(first!.parentId)
  expect(inbox).toMatchObject({inbox:true,title:'From your chats'})
  expect((await resolveTopic({name:'two-pointers'}))?.id).toBe(first!.id)
  expect((await resolveTopic({id:first!.id,name:'ignored'}))?.id).toBe(first!.id)
  expect(await resolveTopic({name:''})).toBeNull()
  const created=(await db.events.toArray()).filter(e=>e.kind==='topic.created')
  expect(created).toHaveLength(1)
  await remove(created[0].id)
  expect(await db.topics.get(first!.id)).toBeUndefined()
})

test('activity schedules a first revision, moves status forward and respects the learner\'s choice',async()=>{
  const topic=(await resolveTopic({name:'Recursion'}))!
  await record({kind:'chat.asked',topicId:topic.id,goalId:topic.goalId})
  await onActivity(topic.id)
  expect((await db.topics.get(topic.id))!.status).toBe('learning')
  const cards=await db.cards.where('topicId').equals(topic.id).toArray()
  expect(cards).toHaveLength(1)
  expect(cards[0].due).toBeGreaterThan(endOfDay(today))
  await onActivity(topic.id)
  expect(await db.cards.where('topicId').equals(topic.id).count()).toBe(1)
  await setStatus(topic.id,'todo')
  await record({kind:'cases.run',topicId:topic.id,data:{passed:3,judged:3}})
  await onActivity(topic.id)
  expect((await db.topics.get(topic.id))).toMatchObject({status:'todo',statusLocked:true})
})

test('a full pass keeps the sandbox (best 3 per topic) and undo brings the old one back',async()=>{
  const topic=(await resolveTopic({name:'Sliding window'}))!
  const run=(source:string)=>({title:'Window',source,stdin:'',tests:[],passed:2,total:2})
  for(const s of ['a','b','c'])await keepSandbox(topic.id,run('print("'+s+'")'))
  expect(await db.library.count()).toBe(3)
  expect((await keepSandbox(topic.id,run('print("a")')))?.source).toBe('print("a")')
  expect(await db.library.count()).toBe(3)
  // Passing "a" again refreshed it, so "b" is now the oldest and makes room for "d".
  await keepSandbox(topic.id,run('print("d")'))
  const kept=(await db.library.toArray()).map(i=>i.source).sort()
  expect(kept).toEqual(['print("a")','print("c")','print("d")'])
  expect(await db.cards.where('kind').equals('sandbox').count()).toBe(3)
  const saved=(await db.events.where('kind').equals('library.saved').toArray()).sort((a,b)=>a.ts-b.ts).at(-1)!
  await remove(saved.id)
  expect((await db.library.toArray()).map(i=>i.source).sort()).toEqual(['print("a")','print("b")','print("c")'])
  expect(await db.cards.where('kind').equals('sandbox').count()).toBe(3)
})

test('flashcards skip repeats; tasks tick from minutes and passes; unticking undoes the entry',async()=>{
  const topic=(await resolveTopic({name:'Hash maps'}))!
  expect(await addFlashcards(topic.id,[{front:'What is O(1)?',back:'constant'},{front:'what is o(1)',back:'dup'},{front:'',back:'x'}])).toBe(1)
  expect(await addFlashcards(topic.id,[{front:'What is O(1)?',back:'again'}])).toBe(0)
  const learn=makeTask(topic.goalId,topic.id,today,'Hash maps','learn',20,'auto')
  const practiceTask=makeTask(topic.goalId,topic.id,today,'Hash maps practice','practice',20,'auto')
  await db.tasks.bulkAdd([learn,practiceTask])
  await addTime(topic.id,topic.goalId,10);await addTime(topic.id,topic.goalId,7)
  expect((await db.events.where('kind').equals('time').toArray()).map(e=>e.minutes)).toEqual([17])
  await completeTasks(topic.id)
  expect((await db.tasks.get(learn.id))!.done).toBe(true)
  expect((await db.tasks.get(practiceTask.id))!.done).toBe(false)
  await record({kind:'cases.run',topicId:topic.id,data:{passed:2,judged:2}})
  await completeTasks(topic.id)
  expect((await db.tasks.get(practiceTask.id))!.done).toBe(true)
  await toggleTask((await db.tasks.get(learn.id))!)
  expect((await db.tasks.get(learn.id))!.done).toBe(false)
  expect((await db.events.where('kind').equals('task.done').toArray()).filter(e=>!e.deleted)).toHaveLength(1)
})

test('log entries can be edited, hidden and restored',async()=>{
  const e=await record({kind:'note',minutes:15,text:'Read chapter 2'})
  await edit(e.id,{minutes:25,text:'Read chapter 2 and 3'})
  expect(await db.events.get(e.id)).toMatchObject({minutes:25,edited:true})
  await addTime('t','g',5)
  await remove(e.id)
  expect((await db.events.get(e.id))!.deleted).toBe(true)
  await restore(e.id)
  expect((await db.events.get(e.id))!.deleted).toBe(false)
})

test('reviews reschedule, count toward mastery and finish revision blocks when nothing is due',async()=>{
  const topic=(await resolveTopic({name:'Binary search'}))!
  const card=makeCard(topic,'flashcard','mid?','lo+(hi-lo)//2',Date.now()-1000)
  await db.cards.add(card)
  const block=makeTask(topic.goalId,'',today,'Revision: due cards','revise',10,'auto')
  await db.tasks.add(block)
  const entry=await reviewCard(card,3)
  expect((await db.cards.get(card.id))!.due).toBeGreaterThan(endOfDay(today))
  expect((await db.tasks.get(block.id))!.done).toBe(true)
  await remove(entry.id)
  expect((await db.cards.get(card.id))!.due).toBe(card.due)
})

test('a new day moves unfinished tasks forward once',async()=>{
  const goal=await homeGoal()
  const late=makeTask(goal.id,'',addDays(today,-3),'Old work','learn',30,'auto')
  await db.tasks.add(late)
  expect(await replanIfNeeded()).toBe(1)
  expect((await db.tasks.get(late.id))!.day>=today).toBe(true)
  expect(await replanIfNeeded()).toBe(0)
  await setSettings({autoReplan:false,lastReplan:''})
  await db.tasks.update(late.id,{day:addDays(today,-1)})
  expect(await replanIfNeeded()).toBe(0)
})

test('a roadmap becomes a goal with modules, topics and a calendar; re-plan and delete work',async()=>{
  const roadmap=cleanRoadmap({title:'DSA',summary:'Four weeks',tips:['Daily'],modules:[{title:'Basics',topics:[{title:'Arrays',minutes:90,why:'base',kind:'learn'},
    {title:'Two pointers',minutes:'45',kind:'weird'}]},{title:'Empty',topics:[]}]})
  expect(roadmap.modules).toHaveLength(1)
  expect(roadmap.modules[0].topics[1]).toMatchObject({minutes:45,kind:'learn',why:''})
  const {goal}=await createGoal({title:'Crack DSA',emoji:'🚀',color:'blue',deadline:addDays(today,28),hoursPerDay:1.5,studyDays:[0,1,2,3,4,5,6],level:'beginner'},roadmap)
  expect((await getSettings()).activeGoal).toBe(goal.id)
  expect(await db.topics.where('goalId').equals(goal.id).count()).toBe(3)
  const tasks=await db.tasks.where('goalId').equals(goal.id).toArray()
  expect(tasks.filter(t=>t.kind==='learn').reduce((s,t)=>s+t.minutes,0)).toBe(135)
  const summary=(await loadSummary())!
  expect(summary).toMatchObject({goal:'Crack DSA',days_left:28,current_topic:''})
  expect(summary.topics.map(t=>t.title)).toEqual(['Arrays','Two pointers'])
  expect(summary.today[0]).toMatch(/Arrays.*min/)
  await setSettings({sharePlan:false})
  expect(await loadSummary()).toBeNull()
  const again=await rescheduleGoal(goal.id)
  expect(again!.tasks.length).toBeGreaterThan(0)
  await deleteGoal(goal.id)
  expect([await db.goals.count(),await db.topics.count(),await db.tasks.count()]).toEqual([0,0,0])
})

test('the plan summary respects the contract limits',async()=>{
  const goal=await homeGoal()
  const module=makeTopic(goal.id,'','M')
  await db.topics.bulkAdd([module,...Array.from({length:80},(_,i)=>makeTopic(goal.id,module.id,'Topic '+i+' '+'x'.repeat(100),{order:i}))])
  const s=(await loadSummary())!
  expect(s.topics.length).toBe(LIMITS.topics)
  expect(s.topics.every(t=>t.title.length<=LIMITS.text)).toBe(true)
})

test('chat activity flows into the log: topic signal, flashcards, runs, Run all cases and minutes',async()=>{
  const chat=freshChat()
  const turn={id:'turn1',question:'Explain two sum',answer:'',error:'',explanation:''}
  await bridge.asked(chat,turn)
  const topicId=await bridge.signal(chat,'turn1',{topic:{name:'Two Sum',subject:'DSA'},flashcards:[{front:'Two Sum idea?',back:'hash map of complements'}]})
  expect(topicId).toBeTruthy()
  chat.topicId=topicId
  expect((await db.events.where('kind').equals('chat.asked').first())!.topicId).toBe(topicId)
  const c={...newCard('print(1)','turn1'),title:'Two Sum',tests:[]}
  const cases=[{name:'a',kind:'sample' as const,input:'',expected:'1',status:'completed',stdout:'1',stderr:'',passed:true}]
  await bridge.casesRan(chat,c,{id:'r',revision:1,source:'print(1)',stdin:'',digest:'d',status:'completed',stdout:'',stderr:'',duration_ms:5,cases})
  expect(await db.library.count()).toBe(1)
  await bridge.studied(chat,0.5)
  expect((await db.events.where('kind').equals('time').first())!.topicId).toBe(topicId)
  expect(await db.cards.where('topicId').equals(topicId!).count()).toBe(3)
  const other=(await resolveTopic({name:'Hashing'}))!
  chat.topicId=other.id;chat.topicLocked=true
  await bridge.retag(chat,other.id)
  expect(await db.events.where('chatId').equals(chat.id).filter(e=>!e.changes?.length&&e.topicId!==other.id).count()).toBe(0)
  expect(await bridge.signal(chat,'turn2',{topic:{name:'Something else'}})).toBe(other.id)
})

test('sources are chunked, searched in the browser and formatted as grounded context',async()=>{
  const parts=chunkText('First paragraph about hashing.\n\n'+'Collisions happen when two keys share a bucket. '.repeat(40),300)
  expect(parts.length).toBeGreaterThan(3)
  expect(parts.every(p=>p.length<=300)).toBe(true)
  const topic=(await resolveTopic({name:'Hashing'}))!
  await addSource(topic.id,'Lecture 4','text','Open addressing probes the next slot.\n\nChaining keeps a list per bucket and handles collisions.')
  const hits=await searchSources(topic.id,'how does chaining handle collisions')
  expect(hits[0]).toMatchObject({title:'Lecture 4'})
  expect(grounding(hits)).toContain('[Source: Lecture 4 · part 1]')
  await expect(addSource(topic.id,'Empty','text','   ')).rejects.toThrow('no readable text')
})

test('reminders count today\'s work and pick the next reminder time',async()=>{
  expect(reminderMessage({tasks:0,minutes:0,due:0})).toBeNull()
  expect(reminderMessage({tasks:2,minutes:75,due:1})?.message).toBe('2 tasks (75 min) · 1 revision due')
  const at=new Date('2026-12-15T20:00').getTime()
  expect(new Date(nextAt('19:00',at)).getDate()).toBe(16)
  expect(new Date(nextAt('21:30',at)).getHours()).toBe(21)
  const topic=(await resolveTopic({name:'Graphs'}))!
  await db.tasks.add(makeTask(topic.goalId,topic.id,today,'Graphs','learn',40,'auto'))
  await db.cards.add(makeCard(topic,'topic','Graphs','',Date.now()))
  expect(await todayCounts()).toEqual({tasks:1,minutes:40,due:1})
})

test('backups round-trip the study store and chats, and never include API keys',async()=>{
  const store:Record<string,unknown>={'codepilot':{current:'c1',chats:[{id:'c1',updated:1}]},'codepilot.memory':[{text:'Learns Python'}],
    'codepilot.settings':{server:'http://127.0.0.1:8765',ownKey:{provider:'gemini',key:'secret-key-123'}}}
  vi.stubGlobal('chrome',{storage:{local:{get:async(keys:string[])=>Object.fromEntries(keys.filter(k=>k in store).map(k=>[k,store[k]])),
    set:async(items:Record<string,unknown>)=>Object.assign(store,items)}}})
  const topic=(await resolveTopic({name:'Trees'}))!
  const data=await exportData()
  expect(JSON.stringify(data)).not.toContain('secret-key-123')
  const copy=parseBackup(JSON.stringify(data))
  await db.topics.clear()
  const counts=await importData(copy,'merge')
  expect(counts.topics).toBeGreaterThan(0)
  expect(await db.topics.get(topic.id)).toBeTruthy()
  expect((store['codepilot.settings'] as {ownKey:{key:string}}).ownKey.key).toBe('secret-key-123')
  expect(()=>parseBackup('{"format":"other"}')).toThrow('not a CodePilot backup')
  vi.unstubAllGlobals()
})
