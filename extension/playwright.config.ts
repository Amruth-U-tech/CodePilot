import {defineConfig} from '@playwright/test'
import {resolve} from 'node:path'
const python=resolve('../backend',process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python')
const live=process.env.CODEPILOT_LIVE==='1'
export default defineConfig({
  testDir:'tests',testMatch:live?'**/live.spec.ts':'**/*.spec.ts',testIgnore:live?[]:['**/live.spec.ts'],workers:1,timeout:240000,expect:{timeout:70000},reporter:'list',
  webServer:{command:'"'+python+'" -m uvicorn '+(live?'app.main:app':'fixture_api:fixture_app --factory --app-dir tests')+' --host 127.0.0.1 --port 8765 --no-access-log',
    cwd:'../backend',url:'http://127.0.0.1:8765/healthz',timeout:30000,reuseExistingServer:false}
})
