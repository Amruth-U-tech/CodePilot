/**
 * Study planner data model. Everything lives in the browser database (see db.ts); every record has
 * a short unique id and an updated time so a later cloud sync can merge it.
 */
import type {Case} from '../store'

export type Status='todo'|'learning'|'revising'|'mastered'
export type Level='beginner'|'intermediate'|'advanced'
export type TopicKind='learn'|'practice'|'project'
export type TaskKind='learn'|'practice'|'project'|'revise'|'quiz'|'custom'
/** Who made a record: the AI planner, the learner, or an automatic rule. */
export type Origin='ai'|'user'|'auto'

export interface Goal {
  id:string;title:string;emoji:string;color:string
  /** Day key (YYYY-MM-DD) or '' for open-ended goals. */
  deadline:string
  hoursPerDay:number
  /** 0 = Sunday … 6 = Saturday. */
  studyDays:number[]
  level:Level
  summary:string;tips:string[]
  archived?:boolean
  created:number;updated:number
}

/** A roadmap node: a module (parentId '') or a topic inside a module. */
export interface Topic {
  id:string;goalId:string;parentId:string
  title:string;order:number;minutes:number;why:string;kind:TopicKind
  status:Status
  /** Set when the learner chose the status; automatic rules then leave it alone. */
  statusLocked?:boolean
  notes:string
  /** The module that collects topics found in chats but not in the plan. */
  inbox?:boolean
  guide?:{summary:string;questions:string[];made:number}
  created:number;updated:number
}

export interface Task {
  id:string;goalId:string;topicId:string
  day:string;title:string;kind:TaskKind;minutes:number
  done:boolean;doneAt?:number
  origin:Origin;order:number
  created:number;updated:number
}

export type TableName='goals'|'topics'|'tasks'|'events'|'cards'|'library'|'sources'|'chunks'
/** One row's state before an automatic or learner change; undo restores it (null = the row was new). */
export interface Change {table:TableName;id:string;before:unknown}

export type EventKind=
  |'chat.asked'|'chat.answered'|'run'|'cases.run'
  |'time'|'focus'|'quiz'|'review'|'note'
  |'task.done'|'topic.status'|'topic.created'|'library.saved'|'cards.added'
  |'plan.created'|'plan.shifted'|'source.added'
/** The log: the source of truth for progress. Activity events can be edited or deleted; change events can be undone. */
export interface StudyEvent {
  id:string;ts:number;day:string;kind:EventKind
  topicId:string;goalId:string;chatId?:string
  minutes:number;text:string
  data:Record<string,unknown>
  auto:boolean
  deleted?:boolean;edited?:boolean
  changes?:Change[]
}

export type CardKind='topic'|'flashcard'|'sandbox'
/** A revision item with its FSRS schedule (times are epoch milliseconds). */
export interface ReviewCard {
  id:string;topicId:string;goalId:string;kind:CardKind
  front:string;back:string;libraryId?:string
  due:number;stability:number;difficulty:number;scheduled_days:number;learning_steps:number
  reps:number;lapses:number;state:number;last_review?:number
  suspended?:boolean
  created:number;updated:number
}

/** A sandbox kept for revision; it never expires like the 3-per-chat index. */
export interface LibraryItem {
  id:string;topicId:string;goalId:string;chatId?:string
  title:string;source:string;stdin:string;tests:Case[]
  passed:number;total:number
  created:number;updated:number
}

export interface Source {id:string;topicId:string;goalId:string;title:string;kind:'text'|'pdf'|'page';chars:number;pages?:number;created:number}
export interface Chunk {id:string;sourceId:string;topicId:string;idx:number;text:string}

export interface StudySettings {
  reminders:boolean
  /** Local time HH:MM of the daily reminder. */
  reminderTime:string
  revisionMinutes:number
  autoReplan:boolean
  sharePlan:boolean
  activeGoal:string
  lastReplan:string
  lastBackup:number
}
