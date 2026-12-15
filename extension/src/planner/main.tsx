import React from 'react'
import {createRoot} from 'react-dom/client'
import '@fontsource-variable/inter'
import 'katex/dist/katex.min.css'
import './planner.css'
import {App} from './App'

const root=document.getElementById('planner')!
// Ask the browser to keep the study database even when disk space runs low.
void navigator.storage?.persist?.().catch(()=>false)
createRoot(root).render(<App/>)
