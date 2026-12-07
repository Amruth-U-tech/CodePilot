// Serialized by chrome.scripting.executeScript. Keep dependencies inside this function.
export function excerpt(selectionOnly:boolean){
  const excluded='input,textarea,select,button,script,style,noscript,[contenteditable],[hidden],[aria-hidden="true"]'
  if(selectionOnly && document.activeElement?.closest(excluded)) return ''
  const selected=window.getSelection()
  if(selectionOnly&&!selected?.rangeCount)return ''
  const range=selectionOnly?selected!.getRangeAt(0):undefined
  if(range?.collapsed)return ''
  const root=range?.commonAncestorContainer??document.querySelector('main,article')??document.body
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  const chunks:string[]=[]
  let size=0
  let node:Node|null=root.nodeType===Node.TEXT_NODE?root:walker.nextNode()
  while(node&&size<8192){
    const el=node.parentElement
    if(el&&!el.closest(excluded)&&el.checkVisibility({visibilityProperty:true,opacityProperty:true})&&(!range||range.intersectsNode(node))){
      let value=node.textContent??''
      const start=range?.startContainer===node?range.startOffset:0
      const end=range?.endContainer===node?range.endOffset:value.length
      value=value.slice(start,end)
      if(value.trim()){chunks.push(value);size+=value.length+1}
    }
    node=walker.nextNode()
  }
  const text=chunks.join('\n').trim()
  const encoded=new TextEncoder().encode(text)
  return new TextDecoder().decode(encoded.subarray(0,8192)).replace(/\uFFFD$/,'')
}
export async function capture(selectionOnly:boolean){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true})
  if(!tab?.id)throw Error('Open a lesson tab or paste the excerpt.')
  const [item]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:excerpt,args:[selectionOnly]})
  if(!item?.result)throw Error('No visible text selected. Try page text or paste.')
  return item.result
}
