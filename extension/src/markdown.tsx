import React,{memo,useLayoutEffect,useRef,useState} from 'react'
import ReactMarkdown from 'react-markdown'
import type {Components} from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

// Models sometimes write \( … \) and \[ … \]; remark-math expects $ … $ and $$ … $$.
export function normalizeMath(text:string){
  return text.replace(/\\\[([\s\S]+?)\\\]/g,(_,m)=>`$$${m}$$`).replace(/\\\(([\s\S]+?)\\\)/g,(_,m)=>`$${m}$`)
}

let counter=0
// Rendered diagrams by source: a remounted diagram (chat switch, re-render) shows at once
// instead of collapsing to zero height and growing back, which made the panel jump.
const rendered=new Map<string,string>()
/** Renders a Mermaid diagram (strict security: no HTML labels, no scripts). Loaded on first use. */
function Diagram({code}:{code:string}){
  const host=useRef<HTMLDivElement>(null)
  const [failed,setFailed]=useState(false)
  useLayoutEffect(()=>{
    let live=true
    const cached=rendered.get(code)
    if(cached){if(host.current)host.current.innerHTML=cached;return}
    import('mermaid').then(async({default:mermaid})=>{
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',fontFamily:'inherit'})
      const {svg}=await mermaid.render('codepilot-diagram-'+(++counter),code)
      if(rendered.size>100)rendered.clear()
      rendered.set(code,svg)
      if(live&&host.current)host.current.innerHTML=svg
    }).catch(error=>{console.error('CodePilot diagram could not render:',error);if(live)setFailed(true)})
    return ()=>{live=false}
  },[code])
  return failed?<pre className="diagram-source"><code>{code}</code></pre>:<div className="diagram" ref={host} role="img" aria-label="Diagram"/>
}

// Component maps are created once. A map rebuilt on every render gives React new component
// types each time, so every code block and diagram was unmounted and remounted on each
// keystroke in the message box: the cause of the panel shaking while typing.
function components(final:boolean):Components{
  return {
    pre({node,children}){
      const cls=(node?.children?.[0] as {properties?:{className?:unknown}}|undefined)?.properties?.className
      return Array.isArray(cls)&&cls.includes('language-mermaid')?<>{children}</>:<pre>{children}</pre>
    },
    code({className,children}){
      const source=String(children).replace(/\n$/,'')
      if(className?.includes('language-mermaid'))
        return final?<Diagram code={source}/>:<pre className="diagram-source"><code>{source}</code></pre>
      return <code className={className}>{children}</code>
    },
    a({href,children}){return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>},
  }
}
const STREAMING=components(false)
const FINAL=components(true)
const REMARK=[remarkGfm,remarkMath]
const REHYPE=[rehypeKatex]

/**
 * Model text as GitHub Markdown with tables, KaTeX maths and Mermaid diagrams.
 * Raw HTML is never rendered. Diagrams render once the reply is complete.
 * Memoised: an answer re-renders only when its own text changes.
 */
export const Markdown=memo(function Markdown({text,final}:{text:string;final:boolean}){
  return <div className="md"><ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE}
    components={final?FINAL:STREAMING}>{normalizeMath(text)}</ReactMarkdown></div>
})
