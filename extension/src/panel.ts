import React from 'react'
import {createRoot} from 'react-dom/client'
import {Conversation} from './conversation'
import {loadMemory,loadSettings} from './settings'
import {restore} from './store'
import './styles.css'
const root=document.getElementById('app')!
Promise.all([restore(),loadSettings(),loadMemory()])
  .then(([initial,initialSettings,initialMemory])=>createRoot(root).render(React.createElement(Conversation,{initial,initialSettings,initialMemory})))
  .catch(()=>{root.textContent='Unable to open workspace storage.'})
