import {test,expect} from 'vitest'
import {validEvent} from '../src/protocol'
import samples from '../../contracts/examples.json'
test('shared protocol rejects invalid bodies', () => {
  expect(validEvent(samples.valid)).toBe(true)
  expect(validEvent(samples.invalid)).toBe(false)
})
