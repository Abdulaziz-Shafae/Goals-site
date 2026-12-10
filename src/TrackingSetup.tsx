import { useState } from 'react'
import { moneyMinor, type Goal } from './model'
import { label, type ItemGroup, type Tracker } from './tracking'
import type { Translate } from './forms'

const id = () => crypto.randomUUID()
const row = () => ({ id: id(), label: '', count: 1 })
const group = (title: string): ItemGroup => ({ id: id(), label: title, rows: [row()] })
const kinds = ['two-stage', 'weekly', 'items'] as const

export function useTrackingSetup(goal: Goal, t: Translate) {
  const [kind, setKind] = useState<Tracker['kind'] | ''>(goal.tracker?.kind ?? '')
  const config = goal.tracker
  const [groups, setGroups] = useState<ItemGroup[]>(() => config?.kind === 'items' ? config.groups : [group(t('Items'))])
  const [stages, setStages] = useState(() => config?.kind === 'items' ? config.stages ?? [] : [])
  const updateGroup = (at: number, item: ItemGroup) => setGroups(items => items.map((value, index) => index === at ? item : value))
  const first = config?.kind === 'two-stage' ? config.first : t('Agreements')
  const last = config?.kind === 'two-stage' ? config.last : t('Delivered')
  const fields = <details><summary>{t('Advanced tracking')}</summary>
    <div className="form-row"><label>{t('Period start')}<input name="periodStart" type="date" defaultValue={goal.period?.from} /></label>
      <label>{t('Period end')}<input name="periodEnd" type="date" defaultValue={goal.period?.to} /></label></div>
    <label>{t('Arabic title')}<input name="titleAr" dir="rtl" maxLength={160} defaultValue={goal.titleAr} /></label>
    <label>{t('Arabic category')}<input name="categoryAr" dir="rtl" maxLength={64} defaultValue={goal.categoryAr} /></label>
    <label>{t('Arabic description')}<textarea name="descriptionAr" dir="rtl" maxLength={2000} defaultValue={goal.descriptionAr} /></label>
    <label>{t('Monthly salary target')}<input name="salary" type="number" step=".01" min=".01" max="10000000000" defaultValue={goal.salaryMinor === undefined ? '' : goal.salaryMinor / 100} /></label>
    <label>{t('Tracking type')}<select aria-label={t('Tracking type')} value={kind} onChange={event => setKind(event.target.value as typeof kind)}>
      <option value="">{t('Standard measurement')}</option>{kinds.filter(item => item !== 'weekly' || goal.parent).map((item, index) =>
        <option key={item} value={item}>{t(item === 'weekly' ? 'Weekly count' : index === 0 ? 'Two-stage count' : 'Numbered items')}</option>)}
    </select></label>
    {(kind === 'two-stage' || kind === 'weekly') && <label>{t('Tracking target')}<input name="trackerTarget" type="number" min="1" max="10000" defaultValue={config && 'target' in config ? config.target : 1} required /></label>}
    {kind === 'two-stage' && <>
      <div className="form-row"><label>{t('First stage')}<input name="first" defaultValue={label(first, 'en')} maxLength={120} required /></label>
        <label>{t('Final stage')}<input name="last" defaultValue={label(last, 'en')} maxLength={120} required /></label></div>
      <label>{t('First-stage weight (%)')}<input name="firstWeight" type="number" min="1" max="99" defaultValue={config?.kind === 'two-stage' ? config.firstWeight : 50} required /></label>
      <label className="check"><input type="checkbox" name="finance" defaultChecked={config?.kind === 'two-stage' && config.finance}/>{t('Track costs and working time')}</label>
    </>}
    {kind === 'items' && <>
      {groups.map((item, index) => <div key={item.id} className="tracker-card"><label>{t('Group')}<input value={label(item.label, 'en')} maxLength={120} required onChange={event => updateGroup(index, { ...item, label: typeof item.label === 'string' ? event.target.value : { ...item.label, en: event.target.value } })} /></label>
        {item.historical ? <small>{t('Historical sections')}</small> : item.rows.map((part, i) => <div className="form-row" key={part.id}>
          <label>{t('Subgroup')}<input value={part.label ? label(part.label, 'en') : ''} maxLength={120} onChange={event => updateGroup(index, { ...item, rows: item.rows.map((value, j) => j === i ? { ...value, label: typeof value.label === 'object' ? { ...value.label, en: event.target.value } : event.target.value || undefined } : value) })} /></label>
          <label>{t('Item count')}<input type="number" min="1" max="100" value={part.count || ''} required onChange={event => updateGroup(index, { ...item, rows: item.rows.map((value, j) => j === i ? { ...value, count: Number(event.target.value) } : value) })} /></label>
        </div>)}
        {!item.historical && <button type="button" onClick={() => updateGroup(index, { ...item, rows: [...item.rows, row()] })}>{t('Add subgroup')}</button>}
      </div>)}
      <button type="button" onClick={() => setGroups(items => [...items, group(t('Items'))])}>{t('Add group')}</button>
      {stages.map((stage, index) => <div className="form-row" key={stage.id}>
        <label>{t('Stage name')}<input value={label(stage.label, 'en')} required maxLength={120} onChange={event => setStages(items => items.map((value, at) => at === index ? { ...value, label: typeof value.label === 'object' ? { ...value.label, en: event.target.value } : event.target.value } : value))} /></label>
        <label>{t('Stage weight')}<input type="number" min="1" max="1000" required value={stage.weight || ''} onChange={event => setStages(items => items.map((value, at) => at === index ? { ...value, weight: Number(event.target.value) } : value))} /></label>
      </div>)}
      <button type="button" onClick={() => setStages(items => [...items, { id: id(), label: items.length ? t('Stage name') : t('Numbered items'), weight: 1, items: items.length === 0 }])}>{t('Add stage')}</button>
    </>}
  </details>
  function collect(form: FormData): Partial<Goal> {
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const from = text('periodStart')
    const to = text('periodEnd')
    if (Boolean(from) !== Boolean(to) || from > to) throw new Error('period')
    const target = Number(text('trackerTarget'))
    const customized = (value: typeof first, name: string) => typeof value === 'string' ? text(name) : { ...value, en: text(name) }
    let tracker: Tracker | undefined
    if (kind === 'weekly') tracker = { kind, target }
    if (kind === 'two-stage') tracker = { kind, target, first: customized(first, 'first'), last: customized(last, 'last'), firstWeight: Number(text('firstWeight')), finance: form.has('finance') }
    if (kind === 'items') tracker = { kind, groups, stages: stages.length ? stages : undefined }
    return { tracker, period: from ? { from, to } : undefined, salaryMinor: text('salary') ? moneyMinor(Number(text('salary'))) : undefined,
      titleAr: text('titleAr'), categoryAr: text('categoryAr'), descriptionAr: text('descriptionAr') }
  }
  return { fields, collect }
}
