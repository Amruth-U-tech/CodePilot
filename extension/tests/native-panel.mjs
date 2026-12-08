// Playwright's tab list omits Chrome-owned side-panel WebContents. Attach to
// the specific target already identified by runtime.getContexts(SIDE_PANEL).
export async function inspectPanel({ browser, panel }) {
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId: panel.targetId })
  let sequence = 0
  async function send(method, params = {}) {
    const id = ++sequence
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timer)
        browser.off('Target.receivedMessageFromTarget', receive)
      }
      function receive(event) {
        if (event.sessionId !== sessionId) return
        const message = JSON.parse(event.message)
        if (message.id !== id) return
        finish()
        if (message.error) reject(Error(message.error.message))
        else resolve(message.result)
      }
      const timer = setTimeout(() => { finish(); reject(Error(method + ' timed out')) }, 15000)
      browser.on('Target.receivedMessageFromTarget', receive)
      browser.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) })
        .catch(error => { finish(); reject(error) })
    })
  }
  async function read(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  async function click(label, scope = 'body') {
    const point = await read(`(() => {
      const el = [...document.querySelector(${JSON.stringify(scope)}).querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled)
      if (!el) throw Error('Button unavailable')
      el.scrollIntoView({block:'nearest'})
      const r = el.getBoundingClientRect()
      return {x:r.x+r.width/2, y:r.y+r.height/2}
    })()`)
    for (const type of ['mousePressed','mouseReleased']) {
      await send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point})
    }
  }
  async function fill(selector, text) {
    await read(`document.querySelector(${JSON.stringify(selector)}).focus()`)
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',modifiers:2,commands:['SelectAll']})
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',modifiers:2})
    await send('Input.insertText',{text})
  }
  async function screenshot() {
    const image = await send('Page.captureScreenshot',{format:'png'})
    return Buffer.from(image.data,'base64')
  }
  return {read,click,fill,screenshot}
}
