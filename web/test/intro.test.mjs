import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ARM_DURATION,
  INTRO_END,
  LOWER_BODY_DURATION,
  LOWER_BODY_START,
  UPPER_BODY_DURATION,
  UPPER_BODY_START,
  armStart,
  labelDelay,
  progress,
} from '../src/scene/intro.ts'

test('back tentacles appear one after another once the front tentacles have finished', () => {
  const front = [3, 2, 4, 1, 5]
  const back = [0, 6, 7]
  const frontEnd = Math.max(...front.map((arm) => armStart(arm) + ARM_DURATION))

  assert.ok(LOWER_BODY_START >= frontEnd)
  assert.ok(LOWER_BODY_START < armStart(back[0]))
  assert.ok(armStart(back[0]) > frontEnd)
  assert.ok(armStart(back[0]) < armStart(back[1]))
  assert.ok(armStart(back[1]) < armStart(back[2]))
  // The rear arm is hidden behind the body, so it must not start until the body is solid.
  assert.ok(armStart(7) >= LOWER_BODY_START + LOWER_BODY_DURATION)
  assert.ok(armStart(7) >= UPPER_BODY_START + UPPER_BODY_DURATION)
  for (const arm of [...front, ...back]) {
    assert.equal(progress(INTRO_END, armStart(arm), ARM_DURATION), 1)
  }
  for (const arm of front.concat(back.slice(0, 2))) {
    assert.ok(labelDelay(arm) > armStart(arm) + ARM_DURATION)
  }
})
