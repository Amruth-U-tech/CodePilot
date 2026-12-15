/**
 * Spaced repetition with FSRS (the scheduler Anki uses), through ts-fsrs. Intervals are whole days:
 * short-term (minute) learning steps are off because revision here happens once a day.
 */
import {createEmptyCard,fsrs} from 'ts-fsrs'
import type {Card,Grade as FsrsGrade} from 'ts-fsrs'
import type {ReviewCard} from './types'

export type Grade=1|2|3|4
export const GRADES:{grade:Grade;label:string;key:string}[]=[
  {grade:1,label:'Again',key:'1'},{grade:2,label:'Hard',key:'2'},{grade:3,label:'Good',key:'3'},{grade:4,label:'Easy',key:'4'},
]
const scheduler=fsrs({enable_short_term:false,enable_fuzz:false,request_retention:0.9,maximum_interval:365})
export type Schedule=Pick<ReviewCard,'due'|'stability'|'difficulty'|'scheduled_days'|'learning_steps'|'reps'|'lapses'|'state'|'last_review'>

const toCard=(s:Schedule):Card=>({due:new Date(s.due),stability:s.stability,difficulty:s.difficulty,scheduled_days:s.scheduled_days,
  learning_steps:s.learning_steps,reps:s.reps,lapses:s.lapses,state:s.state as Card['state'],last_review:s.last_review?new Date(s.last_review):undefined})
const fromCard=(c:Card):Schedule=>({due:c.due.getTime(),stability:c.stability,difficulty:c.difficulty,scheduled_days:c.scheduled_days,
  learning_steps:c.learning_steps,reps:c.reps,lapses:c.lapses,state:c.state,...(c.last_review?{last_review:c.last_review.getTime()}:{})})

/** A new card that first comes up at `due`. */
export function fresh(due:number):Schedule{return {...fromCard(createEmptyCard(new Date(due))),due}}
export function review(s:Schedule,grade:Grade,at=Date.now()):Schedule{
  return fromCard(scheduler.next(toCard(s),new Date(at),grade as unknown as FsrsGrade).card)
}
/** Chance of recalling it now (0–1); 0 for a card never reviewed. */
export function recall(s:Schedule,at=Date.now()){
  if(!s.reps)return 0
  const value=scheduler.retrievability(toCard(s),new Date(at))
  return Number.isFinite(value)?Math.max(0,Math.min(1,value)):0
}
/** Quiz or test-case score (0–1) to a rating. */
export const gradeFor=(score:number):Grade=>score>=1?4:score>=0.75?3:score>=0.5?2:1
