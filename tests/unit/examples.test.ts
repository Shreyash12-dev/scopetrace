import { expect, test } from 'vitest'
import request from '../../docs/example-request.json'
import response from '../../docs/example-response.json'

test('example findings reference real quotes or an explicit gap', () => {
  expect(response.baseVersion).toBe(request.baseVersion)
  for (const item of response.findings) {
    const src = item.source
    if (item.status === 'missing') {
      expect(src).toBeNull()
      expect(item.value).toBeNull()
    } else {
      if (!src || !src.quote) throw new Error('Missing source for ' + item.id)
      const message = request.messages.find(m => m.id === src.messageId)
      expect(message?.text).toContain(src.quote)
    }
  }
})

test('example checklist includes only agreed deliverables', () => {
  const tasks = response.findings.filter(f =>
    f.status === 'confirmed' && f.kind === 'deliverable'
  )
  expect(response.checklistIds).toEqual(tasks.map(f => f.id))
})
