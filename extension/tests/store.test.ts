import {test,expect} from 'vitest'
import {applyProposal,card,changeSource,event,fresh,remember,seal} from '../src/store'
import type {Packet} from '../src/client'
test('an edited revision keeps its earlier observed result',()=>{
 const c=card('print(1)');remember(c,{id:'r',revision:1,source:c.source,stdin:'',digest:'d',status:'completed',stdout:'1',stderr:'',duration_ms:5})
 changeSource(c,'print(2)');expect(c.revision).toBe(2);expect(c.runs[0].source).toBe('print(1)')
})
test('replay is idempotent and revisions require explicit application',()=>{
 const chat=fresh();const t=chat.turns[0];changeSource(t.card!,'mine')
 const e={seq:1,turn_id:t.id,type:'artifact.ready',payload:{source:'suggested'}} as Packet
 event(chat,e);event(chat,e);expect(t.card?.source).toBe('mine');expect(t.card?.proposal).toBe('suggested')
})
test('typing stays within one revision until the draft is run or a revision is applied',()=>{
 const c=card('print(1)')
 for(const text of ['p','pr','print(3)'])changeSource(c,text)
 expect(c.revision).toBe(2)
 seal(c);changeSource(c,'print(4)');changeSource(c,'print(44)')
 expect(c.revision).toBe(3)
 c.proposal='print(5)';applyProposal(c)
 expect([c.revision,c.source,c.proposal]).toEqual([4,'print(5)',undefined])
 changeSource(c,'print(6)');expect(c.revision).toBe(5)
 const blank=card();changeSource(blank,'x=1');changeSource(blank,'x=12');expect(blank.revision).toBe(1)
})
