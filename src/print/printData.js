export const BLANK_TEMPLATE_FIELDS = Object.freeze([
  { key: 'project', label: 'Project Name' },
  { key: 'location', label: 'Project location / address' },
  { key: 'projectReference', label: 'Project reference number' },
  { key: 'drawing', label: 'Drawing Number' },
  { key: 'revision', label: 'Drawing Revision' },
  { key: 'date', label: 'Inspection Date', type: 'date' },
  { key: 'inspector', label: 'Inspector' },
  { key: 'inspectorDesignation', label: 'Inspector designation' },
  { key: 'engineer', label: 'Engineer' },
  { key: 'contractor', label: 'Contractor / Representative' },
  { key: 'reviewer', label: 'Reviewed By' },
  { key: 'approver', label: 'Approved By' },
  { key: 'client', label: 'Client / Owner' },
  { key: 'consultant', label: 'Consultant' },
  { key: 'mainContractor', label: 'Main Contractor / Subcontractor' },
  { key: 'workPackage', label: 'Work Package / Level / Grid' },
  { key: 'floorLevel', label: 'Floor / Level' },
])

export function createBlankTemplateFields(values = {}) {
  return Object.fromEntries(BLANK_TEMPLATE_FIELDS.map(({ key }) => [key, String(values[key] ?? '')]))
}

export function getReportItemAnnotations(item) {
  const observation = String(item?.notes?.observations || item?.remarks || '').trim()
  const comments = String(item?.notes?.comments || '').trim()
  const actions = (Array.isArray(item?.actions) ? item.actions : []).map(action => ({
    description: String(action?.description || '').trim(),
    responsiblePerson: String(action?.responsiblePerson || '').trim(),
    dueDate: String(action?.dueDate || '').trim(),
    status: String(action?.status || '').trim(),
  })).filter(action => action.description || action.responsiblePerson || action.dueDate)
  const legacyAction = actions.length ? '' : String(item?.correctiveAction || '').trim()
  return { observation, comments, actions, legacyAction }
}

export function hasReportItemAnnotations(items) {
  return items.some(item => {
    const annotations = getReportItemAnnotations(item)
    return Boolean(annotations.observation || annotations.comments || annotations.actions.length || annotations.legacyAction)
  })
}
