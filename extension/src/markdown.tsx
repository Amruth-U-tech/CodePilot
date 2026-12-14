import React,{useEffect,useRef,useState} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'

// Models sometimes write \( … \) and \[ … \]; remark-math expects $ … $ and $$ … $$.
export function normalizeMath(text:string){
  return text.replace(/\\\[([\s\S]+?)\\\]/g,(_,m)=>`$$${m}$$`).replace(/\\\(([\s\S]+?)\\\)/g,(_,m)=>`$${m}$`)
}

let counter=0
/** Renders a Mermaid diagram (strict security: no HTML labels, no scripts). Loaded on first use. */
function Diagram({code}:{code:string}){
  const host=useRef<HTMLDivElement>(null)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let live=true
    import('mermaid').then(async({default:mermaid})=>{
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral',fontFamily:'inherit'})
      const {svg}=await mermaid.render('codepilot-diagram-'+(++counter),code)
      if(live&&host.current)host.current.innerHTML=svg
    }).catch(error=>{console.error('CodePilot diagram could not render:',error);if(live)setFailed(true)})
    return ()=>{live=false}
  },[code])
  return failed?<pre className="diagram-source"><code>{code}</code></pre>:<div className="diagram" ref={host} role="img" aria-label="Diagram"/>
}

/**
 * Model text as GitHub Markdown with tables, KaTeX maths and Mermaid diagrams.
 * Raw HTML is never rendered. Diagrams render once the reply is complete.
 */
export function Markdown({text,final}:{text:string;final:boolean}){
  return <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm,remarkMath]} rehypePlugins={[rehypeKatex]}
    components={{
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
    }}>{normalizeMath(text)}</ReactMarkdown></div>
}
