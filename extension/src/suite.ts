/** Run all cases: one learner gesture runs every test case, each in its own fresh sandbox. */
import {execute} from './sandbox/controller'
import {suiteReport,verdict} from './store'
import type {Case,CaseResult} from './store'

export async function runCases(source:string,cases:Case[],progress:(state:string,stdout:string,stderr:string)=>void){
  const results:CaseResult[]=[]
  let total=0
  for(const [i,k] of cases.entries()){
    const r=await execute(source,k.input,(state,stdout,stderr)=>progress(`Case ${i+1} of ${cases.length} · ${state}`,stdout,stderr))
    total+=r.duration_ms
    results.push({name:k.name,kind:k.kind,input:k.input,expected:k.expected,status:r.status,
      stdout:r.stdout.slice(0,8000),stderr:r.stderr.slice(-4000),passed:verdict(r.status,r.stdout,k.expected)})
    if(r.status==='cancelled')break
  }
  return {...suiteReport(results),duration_ms:total,cases:results}
}
/** Passed, judged (cases with an expected output) and total. */
export function score(cases:CaseResult[]){
  const judged=cases.filter(c=>c.passed!==null).length
  return {passed:cases.filter(c=>c.passed).length,judged,total:cases.length}
}
