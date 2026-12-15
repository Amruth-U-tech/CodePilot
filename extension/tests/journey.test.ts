import {expect,test} from 'vitest'
import {WIDTH,journey} from '../src/planner/journey-layout'

const mod=(id:string,done:boolean[])=>({id,title:'Module '+id,topics:done.map((d,i)=>({id:id+i,title:'Topic '+id+i,done:d}))})

test('modules become alternating stops, topics markers on the road, the car at the next topic',()=>{
  const map=journey([mod('a',[true,true,false]),mod('b',[false,false])])
  expect(map.stops.map(s=>s.side)).toEqual(['left','right'])
  expect(map.markers.map(m=>m.id)).toEqual(['a0','a1','a2','b0','b1'])
  expect(map.carTopic).toBe('a2')
  expect(map.car).toEqual({x:map.markers[2].x,y:map.markers[2].y})
  expect(map.progress).toBeGreaterThan(0.2)
  expect(map.progress).toBeLessThan(0.8)
  expect(map.travelled.startsWith('M ')).toBe(true)
  expect(map.road.match(/C /g)?.length).toBe(3)
  for(const m of map.markers){expect(m.x).toBeGreaterThan(0);expect(m.x).toBeLessThan(WIDTH);expect(m.y).toBeLessThan(map.height)}
  // Markers go down the page in study order.
  expect(map.markers.map(m=>m.y)).toEqual([...map.markers.map(m=>m.y)].sort((a,b)=>a-b))
})

test('all topics done puts the car at the flag; an empty roadmap leaves it at the start',()=>{
  const done=journey([mod('a',[true]),mod('b',[true,true])])
  expect([done.carTopic,done.car,done.progress]).toEqual([null,done.finish,1])
  const empty=journey([])
  expect([empty.car,empty.progress,empty.travelled]).toEqual([empty.start,0,''])
  expect(empty.height).toBeGreaterThan(200)
})

test('more topics done means more road travelled',()=>{
  const steps=[0,1,2,3,4].map(n=>journey([mod('a',[0,1,2].map(i=>i<n)),mod('b',[3,4].map(i=>i<n))]).progress)
  for(let i=1;i<steps.length;i++)expect(steps[i]).toBeGreaterThan(steps[i-1])
})
