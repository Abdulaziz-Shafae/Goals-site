import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { methods, today, validValue, type Entry, type Goal } from './model'
import { uploadFile } from './api'
import { useTrackingSetup } from './TrackingSetup'
import { covers, isBuiltInCover } from './covers'

export type Translate = (key: string) => string
export const methodNames = ['Completion', 'Count', 'Financial', 'Percentage', 'Custom unit', 'Milestones']
export const statusNames = ['In progress', 'Completed', 'Paused', 'Cancelled']
export const methodName = (method: Goal['method']) => methodNames[methods.indexOf(method)]

export function Modal({ title, children, close, t }: { title: string; children: ReactNode; close: () => void; t: Translate }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const panel = dialog.current
    if (!panel) return
    panel.showModal()
    panel.querySelector<HTMLElement>('form input, form textarea, form select')?.focus({ preventScroll: true })
    return () => panel.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); close() }}>
    <header><h2 id="modal-title">{t(title)}</h2><button className="icon" type="button" aria-label={t('Cancel')} onClick={close}><X /></button></header>
    {children}
  </dialog>
}

const dataText = (data: FormData, key: string) => String(data.get(key) ?? '').trim()
const number = (data: FormData, key: string) => Number(dataText(data, key))
const numeric = (method: Goal['method']) => ['count', 'financial', 'custom'].includes(method)

function FileField({ t, label, name, accept, existing, available }: { t: Translate; label: string; name: string; accept: string; existing: string; available: boolean }) {
  if (!available) return <small>{t('File storage is unavailable.')}</small>
  return <><label>{t(label)}<input type="file" name={name} accept={accept} /></label>
    {existing && <label className="check"><input type="checkbox" name="removeFile" />{t('Remove file')}</label>}</>
}

export function GoalForm({ goal, submit, t, editing, files }: { goal: Goal; submit: (goal: Goal) => Promise<void>; t: Translate; editing: boolean; files: boolean }) {
  const [method, setMethod] = useState(goal.method)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setup = useTrackingSetup(goal, t)
  return <form onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    if (method !== goal.method && goal.entries.length && !confirm(t('Changing measurement keeps prior records but excludes incompatible records from progress. Continue?'))) return
    const title = dataText(data, 'title')
    const target = numeric(method) && dataText(data, 'target') ? number(data, 'target') : null
    const start = number(data, 'start')
    if (!title || (target !== null && (target <= 0 || !validValue(method, target))) || (start !== 0 && !validValue(method, start))) {
      setError('Enter a valid value.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const file = data.get('cover')
      const choice = dataText(data, 'coverChoice')
      const cover = file instanceof File && file.size ? await uploadFile(file, true) : choice === 'current' ? goal.cover : choice
      await submit({ ...goal, ...setup.collect(data), title, method, target, start, cover,
        strategy: data.get('strategy') === 'latest' ? 'latest' : 'sum',
        priority: data.get('priority') === 'high' ? 'high' : 'normal',
        description: dataText(data, 'description'), motivation: dataText(data, 'motivation'),
        category: dataText(data, 'category'), due: dataText(data, 'due'), unit: dataText(data, 'unit'),
      })
    } catch { setError('Something went wrong. Please try again.') }
    finally { setBusy(false) }
  }}>
    <label>{t('Title')}<input name="title" dir="auto" maxLength={160} required defaultValue={goal.title} /></label>
    <div className="form-row">
      <label>{t('Measurement')}<select value={method} onChange={event => setMethod(event.target.value as Goal['method'])}>{methods.map((item, i) => <option key={item} value={item}>{t(methodNames[i])}</option>)}</select></label>
      <label>{t('Target date')}<input type="date" name="due" defaultValue={goal.due} /></label>
    </div>
    {numeric(method) && <div className="form-row" key={method}>
      <label>{t('Target')}<input type="number" min={method === 'count' ? 1 : .000001} step="any" name="target" defaultValue={method === goal.method ? goal.target ?? '' : ''} /></label>
      {method !== 'financial' && <label>{t('Unit')}<input name="unit" maxLength={32} defaultValue={method === goal.method ? goal.unit : ''} /></label>}
    </div>}
    <details><summary>{t('Add details')}</summary>
      <label>{t('Description')}<textarea name="description" maxLength={2000} dir="auto" defaultValue={goal.description} /></label>
      <label>{t('Motivation')}<textarea name="motivation" maxLength={2000} dir="auto" defaultValue={goal.motivation} /></label>
      <div className="form-row"><label>{t('Category')}<input name="category" maxLength={64} defaultValue={goal.category} /></label>
      <label>{t('Priority')}<select name="priority" defaultValue={goal.priority}><option value="normal">{t('Normal')}</option><option value="high">{t('High')}</option></select></label></div>
      {(numeric(method) || method === 'percentage') && <label key={method}>{t('Starting value')}<input name="start" type="number" step="any" defaultValue={method === goal.method ? goal.start : 0} /></label>}
      {method === 'custom' && <label>{t('Strategy')}<select name="strategy" defaultValue={goal.strategy}><option value="sum">{t('Cumulative')}</option><option value="latest">{t('Latest')}</option></select></label>}
    </details>
    <details><summary>{t('Cover image')}</summary>
      <label>{t('Choose cover')}<select name="coverChoice" defaultValue={isBuiltInCover(goal.cover) ? goal.cover : goal.cover ? 'current' : ''}>
        <option value="">{t('No cover')}</option>
        {goal.cover && !isBuiltInCover(goal.cover) && <option value="current">{t('Keep current cover')}</option>}
        {covers.map(cover => <option value={cover.id} key={cover.id}>{t(cover.label)}</option>)}
      </select></label>
      {files ? <label>{t('Upload cover')}<input type="file" name="cover" accept="image/jpeg,image/png,image/webp" /></label>
        : <small>{t('Private image uploads are unavailable')}</small>}
    </details>
    {setup.fields}
    {error && <p role="alert">{t(error)}</p>}
    <button className="primary" disabled={busy}>{t(busy ? 'Loading' : editing ? 'Save' : goal.parent ? 'Add sub-goal' : 'Add goal')}</button>
  </form>
}

export function EntryForm({ goal, entry, submit, t, files }: { goal: Goal; entry?: Entry; submit: (entry: Entry) => Promise<void>; t: Translate; files: boolean }) {
  const [id] = useState(() => entry?.id ?? crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const method = entry?.method ?? goal.method
  return <form onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const value = method === 'completion' ? 1 : number(data, 'value') * (data.get('direction') === 'withdrawal' ? -1 : 1)
    const amount = method === 'count' && dataText(data, 'amount') ? number(data, 'amount') : null
    if (!validValue(method, value) || (amount !== null && (amount < 0 || (amount !== 0 && !validValue('financial', amount))))) {
      setError('Enter a valid value.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const file = data.get('attachment')
      const attachment = file instanceof File && file.size ? await uploadFile(file, false) : data.has('removeFile') ? '' : entry?.attachment ?? ''
      const now = new Date().toISOString()
      await submit({ id, method, title: dataText(data, 'title'), value, amount, date: dataText(data, 'date'),
        description: dataText(data, 'description'), notes: dataText(data, 'notes'), link: dataText(data, 'link'),
        attachment, created: entry?.created ?? now, updated: now })
    } catch { setError('Something went wrong. Please try again.') }
    finally { setBusy(false) }
  }}>
    <label>{t(method === 'count' ? 'Company or contract name' : 'Title')}<input name="title" maxLength={160} dir="auto" defaultValue={entry?.title} /></label>
    <div className="form-row">
      {method !== 'completion' && <label>{t(method === 'count' ? 'Quantity' : method === 'financial' ? 'Amount' : 'Value')}
        <input name="value" type="number" step={method === 'financial' ? '.01' : method === 'count' ? '1' : 'any'} min={method === 'percentage' || method === 'financial' ? 0 : undefined} max={method === 'percentage' ? 100 : undefined} defaultValue={entry ? method === 'financial' ? Math.abs(entry.value) : entry.value : method === 'count' ? 1 : ''} required />
      </label>}
      <label>{t('Date')}<input name="date" type="date" min={entry ? undefined : goal.period?.from} max={entry ? undefined : goal.period?.to}
        defaultValue={entry?.date ?? (goal.period ? [goal.period.from, goal.period.to, today()].sort()[1] : today())} required /></label>
    </div>
    {method === 'financial' && <label>{t('Measurement')}<select name="direction" defaultValue={entry && entry.value < 0 ? 'withdrawal' : 'deposit'}><option value="deposit">{t('Deposit')}</option><option value="withdrawal">{t('Withdrawal')}</option></select></label>}
    {method === 'count' && <label>{t('Contract value')}<input name="amount" type="number" min="0" step=".01" defaultValue={entry?.amount ?? ''} /></label>}
    <label>{t('Notes')}<textarea name="notes" maxLength={2000} dir="auto" defaultValue={entry?.notes} /></label>
    <details><summary>{t('Add details')}</summary>
      <label>{t('Description')}<textarea name="description" maxLength={2000} dir="auto" defaultValue={entry?.description} /></label>
      <label>{t('Link')}<input type="url" name="link" maxLength={1000} defaultValue={entry?.link} /></label>
      <FileField t={t} label="Attachment" name="attachment" accept="image/jpeg,image/png,image/webp,application/pdf" existing={entry?.attachment ?? ''} available={files} />
    </details>
    {error && <p role="alert">{t(error)}</p>}
    <button className="primary" disabled={busy}>{t(busy ? 'Loading' : entry ? 'Save' : 'Add progress')}</button>
  </form>
}
