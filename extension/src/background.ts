import {nextAt,reminderMessage,reminderSettings,todayCounts} from './study/remind'
import {replanIfNeeded} from './study/rules'

// Handle the toolbar gesture so Chrome grants activeTab on the selected lesson.
// Clear the automatic side-panel behavior persisted by earlier installations.
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: false}).catch(console.error)
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({windowId: tab.windowId}).catch(console.error)
})

// Study reminders. Alarms wake this worker: the daily reminder at the learner's time, an hourly
// badge refresh (revisions due today), and a new-day re-plan just after midnight.
const DAILY = 'codepilot-daily', BADGE = 'codepilot-badge', NEW_DAY = 'codepilot-new-day'
const NOTICE = 'codepilot-today'

async function schedule() {
  const {on, time} = await reminderSettings()
  await chrome.alarms.clear(DAILY)
  if (on) await chrome.alarms.create(DAILY, {when: nextAt(time)})
  await chrome.alarms.create(BADGE, {delayInMinutes: 1, periodInMinutes: 60})
  await chrome.alarms.create(NEW_DAY, {when: nextAt('00:05')})
}
async function badge() {
  const {due} = await todayCounts()
  await chrome.action.setBadgeBackgroundColor({color: '#21694d'})
  await chrome.action.setBadgeText({text: due ? String(Math.min(due, 99)) : ''})
}
const refresh = () => schedule().then(badge).catch(error => console.error('CodePilot reminders:', error))

chrome.runtime.onInstalled.addListener(() => void refresh())
chrome.runtime.onStartup.addListener(() => void refresh())
chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'codepilot.reminder') void refresh()
})
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === DAILY) {
    void todayCounts().then(async counts => {
      const text = reminderMessage(counts)
      if (text) await chrome.notifications.create(NOTICE, {type: 'basic', iconUrl: 'icons/icon-128.png', title: text.title, message: text.message, priority: 0})
    }).then(refresh).catch(error => console.error('CodePilot reminder:', error))
  }
  if (alarm.name === BADGE) void badge().catch(console.error)
  if (alarm.name === NEW_DAY) void replanIfNeeded().then(refresh).catch(error => console.error('CodePilot re-plan:', error))
})
chrome.notifications.onClicked.addListener(id => {
  if (id !== NOTICE) return
  void chrome.tabs.create({url: chrome.runtime.getURL('planner.html#/today')})
  void chrome.notifications.clear(id)
})
