import React from 'react'
import {createRoot} from 'react-dom/client'
import {Conversation} from './conversation'
import {restore} from './store'
import './styles.css'
const root=document.getElementById('app')!
restore().then(initial=>createRoot(root).render(React.createElement(Conversation,{initial}))).catch(()=>{root.textContent='Unable to open workspace session storage.'})
