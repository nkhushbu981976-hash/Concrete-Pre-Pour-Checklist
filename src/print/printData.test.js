import test from 'node:test'
import assert from 'node:assert/strict'
import { createBlankTemplateFields, getReportItemAnnotations, hasReportItemAnnotations } from './printData.js'

test('blank template fields are optional, empty by default, and keep typed values outside inspection data', () => {
  const fields = createBlankTemplateFields({ project: 'Bridge project', inspector: 'A. Engineer' })
  assert.equal(fields.project, 'Bridge project')
  assert.equal(fields.inspector, 'A. Engineer')
  assert.equal(fields.location, '')
  assert.equal(fields.date, '')
  assert.equal(fields.projectReference, '')
  assert.equal(fields.reviewer, '')
  assert.equal(fields.approver, '')
  assert.equal(Object.hasOwn(fields, 'items'), false)
})

test('completed report annotations omit empty notes and expose saved note/action text', () => {
  const empty = { status: 'OK', notes: { observations: '', comments: '' }, actions: [] }
  assert.deepEqual(getReportItemAnnotations(empty), { observation: '', comments: '', actions: [], legacyAction: '' })
  assert.equal(hasReportItemAnnotations([empty]), false)

  const recorded = {
    status: 'Not OK',
    notes: { observations: 'Honeycombing at edge', comments: 'Photograph taken' },
    actions: [{ description: 'Repair before release', responsiblePerson: 'Site team', dueDate: '2026-12-16', status: 'Open' }],
  }
  const result = getReportItemAnnotations(recorded)
  assert.equal(result.observation, 'Honeycombing at edge')
  assert.equal(result.comments, 'Photograph taken')
  assert.deepEqual(result.actions, [{ description: 'Repair before release', responsiblePerson: 'Site team', dueDate: '2026-12-16', status: 'Open' }])
  assert.equal(hasReportItemAnnotations([empty, recorded]), true)
  assert.equal(recorded.status, 'Not OK')
})

test('legacy corrective action remains printable when action records are absent', () => {
  assert.equal(getReportItemAnnotations({ correctiveAction: 'Recheck form bracing' }).legacyAction, 'Recheck form bracing')
})
