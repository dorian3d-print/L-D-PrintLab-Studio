import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

const PANE = 'spar-modus'
const SMALL = 'haiku'
// Ab 100.000 Tokens wird das kleine Modell fünfmal teurer, und der Verlauf
// liegt beim großen meist schon im Cache. Etwas Abstand zur Grenze.
const MAX_CONTEXT = 90_000
const MAX_TEXT = 1_500
// So viele Schritte darf das kleine Modell in einer Antwort machen.
const MAX_SMALL_STEPS = 4
const SMALL_LABEL = 'self_contained_simple_question_or_small_talk'
const LABELS = [
  SMALL_LABEL,
  'real_work_such_as_coding_building_editing_or_analysis',
  'follow_up_or_confirmation_that_needs_earlier_context',
] as const
const LOOKUP_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch'])
const PERSON = new Set(['composer', 'bridge', 'sdk', 'unclassified', 'slack-ping'])

const isOn = atom({ plugin: 'spar-modus', key: 'isOn' } as const, true)
const last = atom({ plugin: 'spar-modus', key: 'last' } as const, null)
const counts = atom({ plugin: 'spar-modus', key: 'counts' } as const, { small: 0, big: 0 })

type Route = { isSmall: boolean; reason: string }

const big = (reason: string): Route => ({ isSmall: false, reason })
const isSmallModel = (model: string) => model.includes('haiku')

/** claude-haiku-5-5 -> Haiku 5.5 */
export const modelName = (id: string): string => {
  const found = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id)
  if (!found) return id
  const [, family = '', major, minor] = found
  const version = minor === undefined ? major : `${major}.${minor}`
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`
}

const decide = async ($: EngineInterface, text: string): Promise<Route> => {
  const trimmed = text.trim()
  if (trimmed === '') return big('Fortsetzung laufender Arbeit')
  if (trimmed.startsWith('/')) return big('Befehl')
  if (trimmed.length > MAX_TEXT) return big('langer Auftrag')
  const { context } = await $.session.usage()
  if ((context.tokens ?? 0) > MAX_CONTEXT) {
    return big('langer Verlauf, Wechsel würde mehr kosten')
  }
  const label = await $.model.classify(trimmed, LABELS, { model: SMALL })
  return label === SMALL_LABEL
    ? { isSmall: true, reason: 'einfache Frage' }
    : big('richtige Arbeit')
}

const showStatus = async ($: EngineInterface) => {
  const on = await read($, isOn)
  const answer = await read($, last)
  const mode = `Spar-Modus ${on ? 'an' : 'aus'}`
  $.ui.status(answer ? `Antwort von ${modelName(answer.model)} · ${mode}` : mode)
}

const setOn = async ($: EngineInterface, value: boolean) => {
  await update($, isOn, () => value)
  await showStatus($)
  await $.store.set('isOn', value)
}

export const register: Register = on => {
  // Nur für den laufenden Zug; nach einem Neuladen gilt: großes Modell.
  let pending: string | undefined
  let turn: { id: string; text: string; forced?: string; route?: Route } | undefined

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'spar',
      description: 'Spar-Modus: /spar öffnet das Feld, /spar an und /spar aus schalten um',
    })
    const saved = await $.store.get('isOn')
    if (typeof saved === 'boolean') await update($, isOn, () => saved)
    await showStatus($)
    void $.ui.open({ id: PANE, title: 'Spar-Modus' })
    return started
  })

  on('command.run', { command: 'spar' }, async ($, e) => {
    const wish = e.args.trim().toLowerCase()
    if (wish === 'an' || wish === 'aus') {
      await setOn($, wish === 'an')
      return { text: `Spar-Modus ist ${wish}.` }
    }
    await $.ui.open({ id: PANE, title: 'Spar-Modus' })
    return { text: 'Feld „Spar-Modus“ geöffnet.' }
  })

  on('prompt.submit', ($, e, next) => {
    const forced = e.command
      ? 'Befehl'
      : e.attachments?.length
        ? 'Nachricht mit Anhang'
        : PERSON.has(e.origin.kind)
          ? undefined
          : 'automatische Nachricht'
    if (e.turnId === undefined) pending = forced
    else if (turn?.id === e.turnId) turn.route = big('neue Nachricht während der Arbeit')
    return next(e)
  })

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      turn = { id: e.turnId, text: e.text, forced: pending }
      pending = undefined
    }
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) return yield* next(e)

    const mine = turn?.id === e.turnId ? turn : undefined
    let route: Route
    if (!(await read($, isOn))) {
      route = big('Spar-Modus ist aus')
    } else if (!mine) {
      route = big('Fortsetzung laufender Arbeit')
    } else {
      if (!mine.route) {
        mine.route = mine.forced
          ? big(mine.forced)
          : await decide($, mine.text).catch(() => big('Einstufung nicht möglich'))
      }
      if (mine.route.isSmall && e.index >= MAX_SMALL_STEPS) {
        mine.route = big('wurde doch umfangreicher')
      }
      route = mine.route
    }

    const response = yield* next(route.isSmall ? { ...e, model: SMALL } : e)

    if (mine?.route?.isSmall && response.toolUses.some(use => !LOOKUP_TOOLS.has(use.name))) {
      mine.route = big('wurde doch umfangreicher')
    }
    const model = response.usage?.model
    if (model !== undefined) {
      await update($, last, () => ({ model, reason: route.reason }))
      // Gezählt wird die fertige Antwort, nicht jeder Zwischenschritt.
      if (response.toolUses.length === 0) {
        const key = isSmallModel(model) ? 'small' : 'big'
        await update($, counts, now => ({ ...now, [key]: now[key] + 1 }))
      }
      await showStatus($)
    }
    return response
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const active = await read($, isOn)
    const answer = await read($, last)
    const sum = await read($, counts)

    return (
      <Box flexDirection="column" gap={1}>
        <Box gap={1} justifyContent="space-between">
          <Text bold>Spar-Modus ist {active ? 'an' : 'aus'}</Text>
          <Button
            key="toggle"
            label={active ? 'Ausschalten' : 'Einschalten'}
            variant={active ? 'secondary' : 'primary'}
            onPress={() => setOn($, !active)}
          />
        </Box>
        <Box flexDirection="column">
          <Text dimColor>Zuletzt geantwortet</Text>
          <Text bold>{answer ? modelName(answer.model) : 'Noch keine Antwort'}</Text>
          {answer && <Text dimColor>Grund: {answer.reason}</Text>}
        </Box>
        <Text dimColor>
          Antworten: {sum.small} klein, {sum.big} groß
        </Text>
      </Box>
    )
  })
}
