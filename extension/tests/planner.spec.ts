import {expect} from '@playwright/test'
import type {Page} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {extensionId,test} from './browser'

const shots='../output/playwright/planner'
/** Evidence screenshots: retried when Windows briefly locks the file (a scanner), never a test failure. */
async function shot(page:Page,name:string){
  for(let attempt=1;;attempt++){
    try{await page.screenshot({path:`${shots}/${name}.png`,fullPage:true});return}
    catch(error){if(attempt===3){console.warn(`Screenshot ${name} not saved:`,String(error));return}await page.waitForTimeout(700)}
  }
}
/** Make every revision card due now (as if their day had come). */
const dueNow=(page:Page)=>page.evaluate(()=>new Promise<number>((resolve,reject)=>{
  const open=indexedDB.open('codepilot-study')
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('cards','readwrite'),store=tx.objectStore('cards'),all=store.getAll()
    let count=0
    all.onsuccess=()=>{for(const c of all.result){c.due=Date.now()-60_000;store.put(c);count++}}
    tx.oncomplete=()=>{db.close();resolve(count)}
    tx.onerror=()=>reject(tx.error)
  }
}))

// The study planner end to end: wizard with an AI roadmap, automatic logging from a chat,
// spaced revision (quiz, flashcards, sandbox redo), undo of an automatic action, and backup.
test('plan a goal, log a chat automatically, revise, undo and back up',async({profile,panel})=>{
  test.setTimeout(420_000)
  await mkdir(shots,{recursive:true})
  const planner=await profile.newPage()
  planner.on('pageerror',error=>console.error('planner:',error.message))
  planner.on('console',msg=>{if(msg.type()==='error')console.error('planner console:',msg.text())})
  await planner.setViewportSize({width:1280,height:900})
  // Reduced motion (honoured by the planner) keeps elements still while the test clicks through.
  await planner.emulateMedia({reducedMotion:'reduce'})
  await planner.goto(`chrome-extension://${extensionId}/planner.html`)
  await expect(planner.getByRole('heading',{name:'Plan your studies'})).toBeVisible()
  // The service worker scheduled the daily reminder, the badge refresh and the new-day re-plan.
  await expect.poll(()=>planner.evaluate(async()=>(await chrome.alarms.getAll()).map(a=>a.name).sort()))
    .toEqual(['codepilot-badge','codepilot-daily','codepilot-new-day'])
  await shot(planner,'01-welcome')

  // Wizard: goal, every day of the week (so today is a study day), syllabus, AI roadmap.
  await planner.getByRole('button',{name:'Plan a goal'}).click()
  await planner.getByLabel('Goal',{exact:true}).fill('Crack DSA interviews')
  // The chosen colour shows at once in the header preview (owner feedback: it seemed not to apply).
  await planner.getByLabel('Rose').check()
  await expect(planner.locator('.goal-preview')).toHaveAttribute('data-color','rose')
  await expect(planner.locator('.swatches label.on')).toHaveAttribute('data-color','rose')
  await planner.locator('.days label',{hasText:'Sun'}).click()
  await planner.getByRole('button',{name:'Next'}).click()
  await planner.getByLabel('Syllabus',{exact:true}).fill('Arrays, two pointers, pair sum practice')
  // Back (and the step bar) return to earlier steps without losing what was typed.
  await planner.getByRole('button',{name:'Back'}).click()
  await expect(planner.getByLabel('Goal',{exact:true})).toHaveValue('Crack DSA interviews')
  await planner.getByRole('button',{name:'Syllabus'}).click()
  await expect(planner.getByLabel('Syllabus',{exact:true})).toHaveValue('Arrays, two pointers, pair sum practice')
  await planner.getByRole('button',{name:'Build my roadmap'}).click()
  await planner.getByLabel('Backend pairing code').fill('browser-test-only')
  await planner.getByRole('button',{name:'Connect'}).click()
  await expect(planner.getByLabel('Module 1 title')).toHaveValue('Foundations')
  // Study time is labelled (minutes, with hours for long topics).
  await expect(planner.locator('.with-unit',{has:planner.getByLabel('Minutes for Two pointers')})).toContainText('min')
  await expect(planner.getByText('≈ 1 h 30 min',{exact:false})).toBeVisible()
  await planner.getByLabel('Minutes for Two pointers').fill('45')
  await shot(planner,'02-roadmap-draft')
  await planner.getByRole('button',{name:'Back'}).click()
  await planner.getByRole('button',{name:'Back to my roadmap'}).click()
  await expect(planner.getByLabel('Minutes for Two pointers')).toHaveValue('45')
  await planner.getByRole('button',{name:'Create plan'}).click()
  await expect(planner.getByRole('heading',{name:'Crack DSA interviews'})).toBeVisible()
  // The goal's colour tints the whole planner, not only the header.
  await expect(planner.locator('.app')).toHaveAttribute('data-color','rose')
  const today=planner.getByRole('region',{name:"Today's plan"})
  await expect(today.locator('.task-title',{hasText:'Arrays and lists'})).toBeVisible()
  await shot(planner,'03-today')

  // A chat in the side panel: the plan summary goes with the message, the AI names the plan's
  // topic, and Run all cases is logged, saved to the Library and moves the topic forward.
  await panel.bringToFront()
  await panel.getByRole('button',{name:'Connect backend for AI chat'}).click()
  await panel.getByLabel('Backend pairing code').fill('browser-test-only')
  await panel.getByRole('button',{name:'Connect',exact:true}).click()
  await expect(panel.getByRole('button',{name:'Connected',exact:true})).toBeVisible()
  await expect(panel.getByRole('button',{name:'Planner'})).toBeVisible()
  await panel.getByLabel('Message',{exact:true}).fill('help me with my study log problem')
  await panel.getByLabel('Message',{exact:true}).press('Enter')
  await expect(panel.getByLabel('Chat topic').locator('option:checked')).toHaveText('Two pointers')
  const card=panel.locator('article section.turn').nth(1).locator('.workspace')
  await card.getByRole('group',{name:'Test cases'}).getByRole('button',{name:'Run all cases'}).click()
  await expect(card.getByRole('status')).toHaveText('completed · 2 of 2 cases passed',{timeout:180_000})

  await planner.bringToFront()
  await planner.getByRole('link',{name:'Log',exact:true}).click()
  await expect(planner.getByText('Asked: help me with my study log problem',{exact:false})).toBeVisible()
  await expect(planner.getByText('Pair sum · two pointers: 2 of 2 cases passed',{exact:false})).toBeVisible()
  await expect(planner.getByText('Saved to Library: Pair sum · two pointers',{exact:false})).toBeVisible()
  await expect(planner.getByText('Two pointers: Learning → Revising',{exact:false})).toBeVisible()
  await shot(planner,'04-log')
  await planner.getByRole('link',{name:'Board',exact:true}).click()
  await expect(planner.getByRole('region',{name:'Revising'}).getByText('Two pointers')).toBeVisible()
  await shot(planner,'05-board')
  // The roadmap opens as a journey: stops, topic markers and the car at the next topic.
  await planner.getByRole('link',{name:'Roadmap',exact:true}).click()
  await expect(planner.getByRole('group',{name:/Journey to Crack DSA interviews/})).toBeVisible()
  await expect(planner.locator('.journey figcaption')).toContainText('Next stop: Arrays and lists')
  await planner.waitForTimeout(600)
  await shot(planner,'05b-journey')
  await planner.getByRole('button',{name:'List',exact:true}).click()
  await expect(planner.getByRole('link',{name:'Pair sum problems'})).toBeVisible()
  await planner.getByRole('button',{name:'Journey',exact:true}).click()
  await planner.getByRole('link',{name:'Two pointers: Revising'}).click()
  await planner.getByRole('tab',{name:'Flashcards'}).click()
  await expect(planner.getByText('When do two pointers work for pair sum?')).toBeVisible()
  await planner.getByRole('tab',{name:'Sources'}).click()
  await planner.getByLabel('Source title').fill('Lecture notes')
  await planner.getByLabel('Source text').fill('Two pointers work on sorted arrays: move the left pointer up when the sum is too small and the right pointer down when it is too big.')
  await planner.getByRole('button',{name:'Add text'}).click()
  await expect(planner.getByText('Lecture notes')).toBeVisible()
  await planner.getByRole('button',{name:'Make a guide from my sources'}).click()
  await expect(planner.getByRole('heading',{name:'Key ideas'})).toBeVisible()
  await shot(planner,'06-topic')

  // Revision: make today the cards' day, then a quiz (AI), flashcards and the sandbox redo.
  expect(await dueNow(planner)).toBe(4)
  await planner.reload()
  await planner.getByRole('link',{name:/^Revise/}).click()
  await expect(planner.getByText('4 of 4 due',{exact:false})).toBeVisible()
  await shot(planner,'07-revise-start')
  await planner.getByRole('button',{name:'Start with a quiz'}).click()
  let changed=false
  // Work through the session in whatever order the cards come; act only on enabled controls.
  const ready=async(locator:ReturnType<Page['getByRole']>)=>await locator.isVisible()&&await locator.isEnabled()
  for(let step=0;step<80;step++){
    if(await planner.getByRole('heading',{name:'Revision done'}).isVisible())break
    const next=planner.getByRole('button',{name:'Next',exact:true})
    const right=planner.getByRole('button',{name:'The correct idea'})
    const reveal=planner.getByRole('button',{name:/Show answer/})
    if(await ready(next)){
      if(!changed){await planner.getByRole('group',{name:'Change rating'}).getByRole('button',{name:'Easy'}).click({timeout:15_000});changed=true}
      await next.click({timeout:15_000})
    }else if(await ready(right)){
      await right.click({timeout:15_000})
      await planner.getByRole('button',{name:/Next question|Finish quiz/}).click({timeout:15_000})
    }else if(await ready(reveal)){
      await planner.keyboard.press('Space');await planner.keyboard.press('3')
    }else if(await planner.getByText('Show my saved code').isVisible()){
      await planner.getByText('Show my saved code').click({timeout:15_000})
      await planner.getByRole('button',{name:'Run all cases'}).click({timeout:15_000})
      await expect(planner.getByRole('group',{name:'Change rating'})).toBeVisible({timeout:180_000})
    }else await planner.waitForTimeout(300)
  }
  if(!await planner.getByRole('heading',{name:'Revision done'}).isVisible())await shot(planner,'debug-revise')
  await expect(planner.getByRole('heading',{name:'Revision done'})).toBeVisible()
  await shot(planner,'08-revise-done')
  // Every card was rated (none skipped): 4 reviews in the log, and nothing due any more.
  const reviewed=await planner.evaluate(()=>new Promise<number>(resolve=>{const o=indexedDB.open('codepilot-study');o.onsuccess=()=>{
    const db=o.result,all=db.transaction('events').objectStore('events').getAll()
    all.onsuccess=()=>{resolve(all.result.filter((e:{kind:string;deleted?:boolean})=>e.kind==='review'&&!e.deleted).length);db.close()}}}))
  expect(reviewed).toBe(4)
  await expect(planner.getByRole('link',{name:/^Revise/})).toHaveText('Revise')

  // Undo an automatic action from the Log: the Library item and its card are removed.
  await planner.getByRole('link',{name:'Log',exact:true}).click()
  await planner.getByLabel('Filter by type').selectOption('auto')
  const saved=planner.locator('.log-list li',{hasText:'Saved to Library: Pair sum'})
  await saved.getByRole('button',{name:'Undo'}).click()
  await planner.getByRole('link',{name:'Library',exact:true}).click()
  await expect(planner.getByRole('heading',{name:'No saved sandboxes yet'})).toBeVisible()

  // Dashboard and calendar render; then backup out and back in.
  await planner.getByRole('link',{name:'Dashboard',exact:true}).click()
  await expect(planner.locator('.tile',{hasText:'day streak'})).toBeVisible()
  await expect(planner.getByRole('img',{name:/Study minutes per day/})).toBeVisible()
  await shot(planner,'09-dashboard')
  await planner.getByRole('link',{name:'Calendar',exact:true}).click()
  await expect(planner.locator('.cal-day.today')).toBeVisible()
  await shot(planner,'10-calendar')
  await planner.getByRole('link',{name:'Settings',exact:true}).click()
  // The reminder takes any 24-hour time from two dropdowns, and the alarm follows it.
  await planner.getByLabel('Reminder time hour').selectOption('21')
  await planner.getByLabel('Reminder time minute').selectOption('47')
  await expect(planner.getByText(/Next reminder: .* at 21:47/)).toBeVisible()
  await expect.poll(()=>planner.evaluate(async()=>{const a=await chrome.alarms.get('codepilot-daily');if(!a)return '';const d=new Date(a.scheduledTime);return d.getHours()+':'+d.getMinutes()})).toBe('21:47')
  const download=planner.waitForEvent('download')
  await planner.getByRole('button',{name:'Export backup'}).click()
  const file=await (await download).path()
  const backup=JSON.parse(await readFile(file,'utf8'))
  expect(backup.format).toBe('codepilot-backup')
  expect(JSON.stringify(backup)).toContain('Crack DSA interviews')
  await planner.getByLabel('Choose a backup file').setInputFiles(file)
  await planner.getByRole('button',{name:'Merge'}).click()
  await expect(planner.getByText('Merged:',{exact:false})).toBeVisible()
  await shot(planner,'11-settings')
  // Dark theme renders the same pages.
  await planner.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
  await planner.getByRole('link',{name:'Today',exact:true}).click()
  await expect(planner.locator('.today')).toBeVisible()
  await planner.waitForTimeout(800)
  await shot(planner,'12-today-dark')
})
