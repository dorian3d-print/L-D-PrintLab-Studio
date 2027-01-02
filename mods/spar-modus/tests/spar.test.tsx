import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const PANE = {
  plugin: 'spar-modus',
  component: 'Pane',
  requestId: 'spar-modus',
  props: {
    title: 'Spar-Modus',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const
const BIG = 'claude-opus-5-6'
const SIMPLE = 'self_contained_simple_question_or_small_talk'

const engine = (on: On, o: { label?: string; tokens?: number; fails?: boolean; tools?: string[]; saved?: boolean } = {}) => {
  const seen = { models: [] as string[], status: [] as (string | undefined)[], asked: 0 }
  mock.store(on, o.saved === undefined ? {} : { isOn: o.saved })
  on('command.register', () => ({ value: { command: 'spar' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', (_, e) => {
    seen.status.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1_000_000, tokens: o.tokens ?? 1000 }, rateLimits: [] },
  }))
  on('model.classify', () => {
    seen.asked += 1
    if (o.fails) throw new Error('kaputt')
    return { value: o.label ?? SIMPLE }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    seen.models.push(e.model)
    const model = e.model === 'haiku' ? 'claude-haiku-5-5' : e.model
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: (e.index === 0 ? (o.tools ?? []) : []).map(name => ({ name, input: {} })),
      stopReason: 'end_turn' as const,
      usage: { model, input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
  })
  return seen
}
const start = { cwd: '/', surface: 'desktop', isInteractive: true } as const
const step = async ($: any, index = 0, more = {}) => {
  for await (const _ of $.turn.step({ turnId: 't', index, model: BIG, messageCount: 1, ...more })) void _
}

test('einfache Frage: kleines Modell, Statuszeile und Feld zeigen es', async ($, on) => {
  const seen = engine(on)
  await $.session.start(start)
  await $.turn.start({ text: 'Wie viele Gramm hat ein Pfund?', turnId: 't' })
  await step($)
  expect(seen.models).toEqual(['haiku'])
  expect(seen.status.at(-1)).toBe('Antwort von Haiku 5.5 · Spar-Modus an')
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /Haiku 5\.5/ })).toBeDefined()
    await ui.unmount()
  }
})

test('Arbeit, langer Verlauf und Fehler gehen ans große Modell', async ($, on) => {
  const seen = engine(on, { label: 'real_work_such_as_coding_building_editing_or_analysis' })
  await $.turn.start({ text: 'Bau eine Seite', turnId: 't' })
  await step($)
  expect(seen.models).toEqual([BIG])
  expect(seen.status.at(-1)).toBe('Antwort von Opus 5.6 · Spar-Modus an')
})

test('langer Verlauf: groß, ohne Einstufung', async ($, on) => {
  const seen = engine(on, { tokens: 150_000 })
  await $.turn.start({ text: 'Hallo', turnId: 't' })
  await step($)
  expect(seen.models).toEqual([BIG])
  expect(seen.asked).toBe(0)
})

test('Einstufung scheitert: groß', async ($, on) => {
  const seen = engine(on, { fails: true })
  await $.turn.start({ text: 'Hallo', turnId: 't' })
  await step($)
  expect(seen.models).toEqual([BIG])
})

test('kleines Modell fängt an zu arbeiten: ab dem nächsten Schritt groß', async ($, on) => {
  const seen = engine(on, { tools: ['Edit'] })
  await $.turn.start({ text: 'Kurze Frage', turnId: 't' })
  await step($, 0)
  await step($, 1)
  expect(seen.models).toEqual(['haiku', BIG])
  expect(seen.asked).toBe(1)
})

test('Unteragenten bleiben unberührt', async ($, on) => {
  const seen = engine(on)
  await $.turn.start({ text: 'Hallo', turnId: 't' })
  await step($, 0, { agentId: 'a1' })
  expect(seen.models).toEqual([BIG])
  expect(seen.status).toEqual([])
})

test('der Knopf schaltet aus, auf jeder Oberfläche', async ($, on) => {
  const seen = engine(on)
  await $.session.start(start)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'toggle' })
    expect(await ui.find({ type: 'Text', text: /ist aus/ })).toBeDefined()
    expect(seen.status.at(-1)).toMatch(/Spar-Modus aus$/)
    await $.turn.start({ text: 'Hallo', turnId: 't' })
    await step($)
    expect(seen.models.at(-1)).toBe(BIG)
    await ui.press({ key: 'toggle' })
    expect(await ui.find({ type: 'Text', text: /ist an/ })).toBeDefined()
    await ui.unmount()
  }
})

test('die gespeicherte Einstellung gilt beim Start', async ($, on) => {
  const seen = engine(on, { saved: false })
  await $.session.start(start)
  expect(seen.status.at(-1)).toBe('Spar-Modus aus')
})
