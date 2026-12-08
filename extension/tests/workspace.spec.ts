import {expect} from '@playwright/test'
import {test} from './browser'
test('cancel a run, preserve a draft and restore a conversation',async({panel})=>{
  await panel.setViewportSize({width:360,height:800})
  const editor=panel.getByLabel('Source',{exact:true})
  await editor.fill('while True: pass')
  await panel.getByRole('button',{name:'Run',exact:true}).click()
  await panel.getByRole('button',{name:'Stop',exact:true}).click()
  await expect(panel.locator('.resulthead')).toContainText('cancelled')
  await editor.fill("print('draft')")
  await panel.getByRole('button',{name:'New',exact:true}).click()
  await panel.getByLabel('Conversation',{exact:true}).selectOption({index:0})
  await expect(editor).toHaveText("print('draft')")
  await panel.reload()
  await expect(editor).toHaveText("print('draft')")
  expect(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
