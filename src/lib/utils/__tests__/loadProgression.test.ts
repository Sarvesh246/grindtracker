import assert from 'node:assert/strict'
import { it } from 'node:test'
import { getLoadSuggestion, repGoal } from '../loadProgression'

const plan = { id: 'row', name: 'Row', sets_target: 3, reps_target: '8-12', weight_target: 70 }
const sets = [12, 13, 12].map((reps, index) => ({
  set_number: index + 1, reps, weight: 70, is_skipped: false,
}))

it('uses the full list of working reps once all sets hit the range ceiling', () => {
  assert.deepEqual(getLoadSuggestion(plan, [sets[2], sets[0], sets[1]])?.reps, [12, 13, 12])
})

it('skips incomplete work, mixed loads and plans the user already changed', () => {
  assert.equal(getLoadSuggestion(plan, sets.slice(0, 2)), null)
  assert.equal(getLoadSuggestion(plan, [...sets.slice(0, 2), { ...sets[2], is_skipped: true }]), null)
  assert.equal(getLoadSuggestion(plan, [...sets.slice(0, 2), { ...sets[2], reps: 11 }]), null)
  assert.equal(getLoadSuggestion(plan, [...sets.slice(0, 2), { ...sets[2], weight: 75 }]), null)
  assert.equal(getLoadSuggestion({ ...plan, weight_target: 75 }, sets), null)
  assert.equal(getLoadSuggestion({ ...plan, reps_target: '12' }, sets), null)
})

const at = (weights: number[], reps: number[]) =>
  weights.map((weight, index) => ({ set_number: index + 1, weight, reps: reps[index], is_skipped: false }))

it('reads ranges, fixed targets and per-side targets, but not timed holds', () => {
  assert.deepEqual(repGoal('8-10'), [8, 10])
  assert.deepEqual(repGoal('12'), [12, 12])
  assert.deepEqual(repGoal('10 each'), [10, 10])
  assert.equal(repGoal('45-60 sec'), null)
  assert.equal(repGoal('AMRAP'), null)
})

it('treats lighter sets before the top load as a ramp-up', () => {
  const row = { ...plan, sets_target: 3, reps_target: '8-10', weight_target: null }
  assert.equal(getLoadSuggestion(row, at([85, 100, 100], [10, 10, 10]))?.weight, 100)
  assert.deepEqual(getLoadSuggestion(row, at([85, 100, 100], [10, 10, 10]))?.reps, [10, 10])
  // One top set after a ramp is a single heavy single, not the plan done.
  assert.equal(getLoadSuggestion(row, at([85, 85, 100], [10, 10, 10])), null)
  // A drop after the top load means the load wasn't held.
  assert.equal(getLoadSuggestion(row, at([100, 100, 85], [10, 10, 10])), null)
})

it('needs a fixed target hit at one load in two sessions in a row', () => {
  const pushdown = { ...plan, reps_target: '12', weight_target: null }
  const now = at([37.5, 37.5, 37.5], [12, 12, 12])
  assert.equal(getLoadSuggestion(pushdown, now), null)
  assert.equal(getLoadSuggestion(pushdown, now, at([35, 35, 35], [12, 12, 12])), null)
  assert.equal(getLoadSuggestion(pushdown, now, at([37.5, 37.5, 37.5], [12, 12, 10])), null)
  assert.equal(getLoadSuggestion(pushdown, now, at([37.5, 37.5, 37.5], [12, 12, 12]))?.range, '12')
})
