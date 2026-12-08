import {expect,Page} from '@playwright/test'
import {test} from './browser'
async function run(page:Page,source:string,stdin=''){
  const editor=page.getByLabel('Source',{exact:true})
  await editor.fill(source)
  await page.getByLabel('Input',{exact:true}).fill(stdin)
  const count = await page.getByLabel('Run history').locator('option').count()
  await page.getByRole('button',{name:'Run',exact:true}).click()
  await expect(page.getByLabel('Run history').locator('option')).toHaveCount(count+1)
  return {status:await page.locator('.resulthead [role=status]').innerText(),stdout:await page.getByLabel('Standard output').innerText(),stderr:await page.getByLabel('Standard error').allTextContents().then(s=>s.join(''))}
}
test('fresh offline Python, stdio, error, capabilities and limits',async({panel,profile})=>{
  test.setTimeout(600000)
  await profile.setOffline(true)
  const first=await run(panel,"import os\nx=2\nopen('scratch','w').close()\nprint(input(), input())",'hello\nworld')
  expect(first,JSON.stringify(first)).toMatchObject({stdout:'hello world\n',status:'completed'})
  expect(await run(panel,"import os\nprint('x' in globals(), os.path.exists('scratch'))")).toMatchObject({stdout:'False False\n'})
  expect(await run(panel,"import js\nprint(hasattr(js,'fetch'),hasattr(js,'chrome'),hasattr(js,'indexedDB'))")).toMatchObject({stdout:'False False False\n'})
  const failure=await run(panel,'1/0')
  expect(failure).toMatchObject({status:'python_error',stderr:expect.stringMatching(/^Traceback \(most recent call last\):\n {2}File "solution\.py", line 1/)})
  expect(failure.stderr).not.toContain('_pyodide')
  expect(await run(panel,"print('a'*70000)")).toMatchObject({status:'output_limit'})
  expect(await run(panel,'while True: pass')).toMatchObject({status:'timed_out'})
  expect(await run(panel,'a=bytearray(300*1024*1024)')).toMatchObject({status:'resource_limit'})
  expect(await run(panel,"print(42)")).toMatchObject({stdout:'42\n'})
})
test('sandbox frame policy blocks a reachable loopback API while online',async({panel})=>{
  await panel.getByLabel('Source',{exact:true}).fill('while True: pass')
  await panel.getByRole('button',{name:'Run',exact:true}).click()
  await expect.poll(()=>panel.frames().some(f=>f.url().endsWith('/sandbox.html'))).toBe(true)
  const frame=panel.frames().find(f=>f.url().endsWith('/sandbox.html'))!
  const policy=await frame.evaluate(async()=>{
    const directive=new Promise<string>(resolve=>document.addEventListener('securitypolicyviolation',e=>resolve(e.effectiveDirective),{once:true}))
    let blocked=false
    try{await fetch('http://127.0.0.1:8765/healthz')}catch{blocked=true}
    return {blocked,directive:await directive,api:typeof globalThis.chrome?.runtime?.getManifest}
  })
  expect(policy).toEqual({blocked:true,directive:'connect-src',api:'undefined'})
  await panel.getByRole('button',{name:'Stop',exact:true}).click()
  await expect(panel.locator('iframe')).toHaveCount(0)
})

