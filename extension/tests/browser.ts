import {test as base,expect,chromium,Page,BrowserContext} from '@playwright/test'
import {resolve} from 'node:path'
export const extensionId='cohjlmpfmghokgmilaoecngndjbalkck'
export const test=base.extend<{profile:BrowserContext,panel:Page}>({
  profile:async({},use)=>{
    const dir=resolve(process.env.CODEPILOT_TEST_DIST||'dist')
    const profile=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:['--disable-extensions-except='+dir,'--load-extension='+dir]})
    try{await use(profile)}finally{await profile.close()}
  },
  panel:async({profile},use)=>{
    // Standalone extension document for editor/runtime component checks.
    // context.spec and native-workspace.spec exercise the real toolbar and side panel.
    const page=await profile.newPage()
    page.on('pageerror',error=>console.error(error.message))
    page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
    await page.goto('chrome-extension://'+extensionId+'/panel.html')
    await use(page)
  }
})

