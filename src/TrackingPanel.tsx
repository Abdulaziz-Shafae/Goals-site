import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { fileUrl, request, uploadFile } from './api'
import { Modal, type Translate } from './forms'
import { moneyMinor, type Board, type Goal, type Preferences } from './model'
import { activityStatuses, annualFinancials, durationLabel, elapsed, expenseCategories, itemProgress, label, orderFinancials, pieceKey, riyadhDay, twoStage, weekly, weekOf, type Timer, type TrackingRecord, type Tracker } from './tracking'

type Kind = TrackingRecord['kind']
type Order = Extract<TrackingRecord, { kind: 'order' }>
type Session = Extract<TrackingRecord, { kind: 'session' }>
type Editor = { kind: Kind; id: string; parent?: string; entry?: TrackingRecord }
type Options = { goal: Goal; t: Translate; preferences: Preferences; files: boolean; timer?: Timer | null; stopped: boolean; busy: boolean; mutate: (action: () => Promise<Board>) => Promise<void> }
export const localizedTitle = (goal: Goal, lang: Preferences['lang']) => lang === 'ar' ? goal.titleAr || goal.title : goal.title

export function TrackingSummary({ goal, related, preferences, t }: { goal: Goal; related?: Goal; preferences: Preferences; t: Translate }) {
  const config = goal.tracker
  const records = goal.records ?? []
  const format = new Intl.NumberFormat(preferences.lang, { maximumFractionDigits: 2 }).format
  const count = (value: number, end: number) => format(value) + ' / ' + format(end)
  if (config?.kind === 'two-stage') {
    const result = twoStage(config, records, goal.period)
    return <div className="tracking-summary"><span className="metadata"><span>{label(config.first, preferences.lang)}</span><bdi>{count(result.orders.length, config.target)}</bdi></span>
      <span className="metadata"><span>{label(config.last, preferences.lang)}</span><bdi>{count(result.completed.length, config.target)}</bdi></span>
      <progress value={result.percent} max="100" aria-label={t('Overall progress')} /><small>{format(result.percent)}%</small></div>
  }
  if (config?.kind === 'items') {
    const result = itemProgress(config, records)
    return <div className="tracking-summary">
      {config.stages?.some(stage => stage.items) && <span className="metadata"><span>{label(config.stages?.find(stage => stage.items)?.label ?? 'Items', preferences.lang)}</span><bdi>{count(result.sections, config.groups.length)} {t('sections')}</bdi></span>}
      {result.total > 0 && <span className="metadata"><span>{t('Remaining items')}</span><bdi>{format(result.total - result.pieces)}</bdi></span>}
      <span className="metadata"><span>{t('Overall progress')}</span><bdi>{format(result.overall)}%</bdi></span>
      <progress value={result.overall} max="100" aria-label={t('Overall progress')} /></div>
  }
  const weeklyGoal = config?.kind === 'weekly' ? goal : related
  const target = weeklyGoal?.tracker?.kind === 'weekly' ? weeklyGoal.tracker.target : undefined
  return <div className="tracking-summary">{goal.salaryMinor !== undefined && <span className="metadata"><span>{t('Monthly salary target')}</span><bdi>{new Intl.NumberFormat(preferences.lang, { style: 'currency', currency: 'SAR', maximumFractionDigits: 0 }).format(goal.salaryMinor / 100)}+</bdi></span>}
    {target !== undefined && weeklyGoal && <span className="metadata"><span>{related ? localizedTitle(weeklyGoal, preferences.lang) : t('This week')}</span><bdi>{count(weekly(weeklyGoal.records ?? [], weeklyGoal.period, preferences.weekStart ?? 0, riyadhDay()).count, target)}</bdi></span>}
    {!config && <small>{t(goal.status === 'completed' ? 'Completed' : 'Not completed')}</small>}</div>
}

export function TrackingPanel({ goal, t, preferences, files, timer, stopped, busy, mutate }: Options) {
  const [editor, setEditor] = useState<Editor>()
  const [selectedWeek, setSelectedWeek] = useState('')
  const [expanded, setExpanded] = useState('')
  const [error, setError] = useState('')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!timer || timer.running === null) return
    const sync = () => setNow(Date.now())
    const interval = window.setInterval(sync, 1000)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [timer])
  const config = goal.tracker
  if (!config) return null
  const all = goal.records ?? []
  const lang = preferences.lang
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format
  const sar = (minor: number | null) => minor === null ? t('Unavailable') : new Intl.NumberFormat(lang, { style: 'currency', currency: 'SAR' }).format(minor / 100)
  const act = async (callback: () => Promise<Board>, conflict = false) => {
    setError('')
    try { await mutate(callback) }
    catch (e) {
      setError(conflict && e instanceof Error && e.message === '409'
        ? 'A timer is already active or changed on another device. Refresh to see its current state.'
        : 'Something went wrong. Please try again.')
      throw e
    }
  }
  const run = (callback: () => Promise<Board>, conflict = false) => { void act(callback, conflict).catch(() => {}) }
  const endpoint = (id: string) => 'goals/' + goal.id + '/tracking/' + encodeURIComponent(id)
  const save = (record: TrackingRecord) => request<Board>(endpoint(record.id), 'PUT', record)
  const edit = (entry: TrackingRecord) => setEditor({ kind: entry.kind, id: entry.id, entry, parent: 'parent' in entry ? entry.parent : undefined })
  const add = (kind: Kind, parent?: string) => setEditor({ kind, id: crypto.randomUUID(), parent })
  const remove = (entry: TrackingRecord) => { if (confirm(t('Delete this item?'))) run(() => request<Board>(endpoint(entry.id), 'DELETE')) }
  const actions = (entry: TrackingRecord) => <div className="filters"><button disabled={busy} onClick={() => edit(entry)}>{t('Edit')}</button><button disabled={busy} onClick={() => remove(entry)}>{t('Delete')}</button></div>
  const media = (entry?: TrackingRecord) => entry && 'attachment' in entry && entry.attachment
    ? <a href={fileUrl(entry.attachment)}>{t('Open attachment')}</a> : null
  const timerAction = (action: 'start' | 'pause' | 'resume' | 'stop', order: Order) => {
    setNow(Date.now())
    run(() => request<Board>('timer', 'POST', { action, goal: goal.id, order: order.id, id: timer?.id, revision: timer?.revision }), true)
  }
  function sessionRow(entry: Session) {
    return <div className="history-row" key={entry.id}><div><bdi>{durationLabel(entry.seconds)}</bdi>
      <p className="metadata"><time>{entry.day}</time><span>{t(entry.source === 'timer' ? 'Timer' : 'Manual')}</span></p>{entry.notes && <p dir="auto">{entry.notes}</p>}</div>{actions(entry)}</div>
  }
  function finances(order: Order) {
    const f = orderFinancials(order, all)
    const own = timer?.order === order.id && timer.goal === goal.id ? timer : undefined
    return <div className="tracking-finances">
      <dl className="tracking-stats">
        {[[t('Agreed value'), sar(order.minor)], [t('Materials'), sar(f.materials)], [t('Additional expenses'), sar(f.costs - f.materials)],
          [t('Direct costs'), sar(f.costs)], [t('Profit after direct costs'), sar(f.profit)], [t('Profit margin'), f.margin === null ? t('Unavailable') : number(f.margin) + '%'],
          [t('Working time'), durationLabel(f.seconds)], [t('Profit per working hour'), sar(f.hourly)]].map(([title, value]) => <div key={title}><dt>{title}</dt><dd><bdi>{value}</bdi></dd></div>)}
      </dl>
      <section><div className="section-title"><h3>{t('Expenses')}</h3><button disabled={busy} onClick={() => add('expense', order.id)}>{t('Add expense')}</button></div>
        {f.expenses.map(entry => <div className="history-row" key={entry.id}><div><bdi>{entry.title}</bdi><p className="metadata"><bdi>{sar(entry.minor)}</bdi><time>{entry.day}</time>{entry.category && <span>{t(entry.category)}</span>}</p>{entry.notes && <p>{entry.notes}</p>}</div>{actions(entry)}</div>)}</section>
      <section><div className="section-title"><h3>{t('Working sessions')}</h3><button disabled={busy} onClick={() => add('session', order.id)}>{t('Add manual session')}</button></div>
        <div className="timer-controls">
          {own ? <><strong dir="ltr">{durationLabel(Math.floor(elapsed(own, Math.max(now, own.running ?? 0)) / 1000))}</strong><span>{t(own.running === null ? 'Timer paused' : 'Timer running')}</span>
            <button disabled={busy} onClick={() => timerAction(own.running === null ? 'resume' : 'pause', order)}>{t(own.running === null ? 'Resume timer' : 'Pause timer')}</button>
            <button disabled={busy} onClick={() => timerAction('stop', order)}>{t('Stop timer')}</button></> :
            <><button disabled={busy || Boolean(timer)} onClick={() => timerAction('start', order)}>{t('Start timer')}</button>{timer && <small>{t('Another order has an active timer.')}</small>}</>}
        </div>
        {f.sessions.map(sessionRow)}</section>
    </div>
  }
  let content: ReactNode
  if (config.kind === 'two-stage') {
    const result = twoStage(config, all, goal.period)
    const finished = new Set(result.completed.map(order => order.id))
    const orders = all.filter((entry): entry is Order => entry.kind === 'order')
    const totals = annualFinancials(result.orders, all)
    const completed = annualFinancials(result.completed, all)
    const ongoing = annualFinancials(result.orders.filter(order => !finished.has(order.id)), all)
    content = <>
      <div className="section-title"><h2>{t('Records')}</h2><button className="primary" disabled={busy} onClick={() => add('order')}>{t('Add record')}</button></div>
      <dl className="tracking-stats">
        {[[t('Ongoing'), number(result.orders.length - result.completed.length)], [t('Remaining'), number(result.remaining)],
          [t('Registered contract value'), sar(totals.value)], ...(config.finance ? [
            [t('Direct costs'), sar(totals.costs)], [t('Profit after direct costs'), sar(totals.profit)], [t('Working time'), durationLabel(totals.seconds)],
            [t('Profit per working hour'), sar(totals.hourly)], [t('Average completed execution time'), completed.averageSeconds === null ? t('Unavailable') : durationLabel(Math.round(completed.averageSeconds))],
            [t('Average profit per completed order'), sar(completed.averageProfit)], [t('Completed orders profit'), sar(completed.profit)], [t('Ongoing orders profit'), sar(ongoing.profit)],
          ] : [])].map(([title, value]) => <div key={title}><dt>{title}</dt><dd><bdi>{value}</bdi></dd></div>)}
      </dl>
      {orders.length === 0 && <p>{t('No records yet.')}</p>}
      {orders.map(order => <article className="tracker-card" key={order.id}>
        <div className="history-row"><div><strong><bdi>{order.title}</bdi></strong>
          <p className="metadata">{order.client && <bdi>{order.client}</bdi>}{order.artwork && <bdi>{order.artwork}</bdi>}<time>{order.agreed}</time><span>{label(order.delivered ? config.last : config.first, lang)}</span>{order.delivered && <time>{order.delivered}</time>}</p>
          {order.notes && <p>{order.notes}</p>}{order.link && <a href={order.link} target="_blank" rel="noreferrer">{t('Link')}</a>}{media(order)}</div>
          <div className="filters">{!order.delivered && <button disabled={busy} onClick={() => edit(order)}>{t('Record delivery')}</button>}{actions(order)}</div></div>
        {config.finance && <details open={expanded === order.id} onToggle={event => {
          if (event.currentTarget.open) setExpanded(order.id)
          else setExpanded(value => value === order.id ? '' : value)
        }}><summary>{t('Costs and working time')}</summary>{finances(order)}</details>}
      </article>)}
    </>
  } else if (config.kind === 'weekly') {
    const weekStart = preferences.weekStart ?? 0
    const result = weekly(all, goal.period, weekStart, riyadhDay())
    const week = selectedWeek || result.current
    content = <><div className="section-title"><h2>{t('Weekly history')}</h2>
      <button className="primary" disabled={busy || stopped} onClick={() => add('activity')}>{t('Add application')}</button></div>
      <p className="metadata"><span>{t('Total applications')}</span><bdi>{number(result.total)}</bdi>{stopped && <span>{t('Recurrence stopped')}</span>}</p>
      <label>{t('Week beginning')}<select value={week} onChange={event => setSelectedWeek(event.target.value)}>
        {result.weeks.map(item => <option key={item.week} value={item.week}>{item.week} ({number(item.count)} / {number(config.target)})</option>)}</select></label>
      {all.filter((entry): entry is Extract<TrackingRecord, { kind: 'activity' }> => entry.kind === 'activity' && weekOf(entry.day, weekStart) === week).map(entry =>
        <div className="history-row" key={entry.id}><div><strong><bdi>{entry.title}</bdi></strong><p className="metadata"><bdi>{entry.company}</bdi><time>{entry.day}</time><span>{t(entry.status)}</span></p>
          {entry.notes && <p>{entry.notes}</p>}{entry.link && <a href={entry.link} target="_blank" rel="noreferrer">{t('Link')}</a>}</div>{actions(entry)}</div>)}
    </>
  } else {
    const result = itemProgress(config, all)
    const pieces = new Map(all.flatMap(entry => entry.kind === 'piece' ? [[entry.id, entry] as const] : []))
    const distinctRows = result.groups.flatMap(group => group.rows).filter(row => row.label)
    const byRow = Array.from(new Set(distinctRows.map(row => row.id))).map(id => {
      const rows = distinctRows.filter(row => row.id === id)
      return { id, label: rows[0].label!, done: rows.reduce((sum, row) => sum + row.done, 0), total: rows.reduce((sum, row) => sum + row.count, 0) }
    })
    content = <>
      {result.stages.length > 0 && <><h2>{t(config.groups.length ? 'Build stages' : 'Milestones')}</h2><div className="stage-grid">{result.stages.map(stage => {
        const record = all.find(entry => entry.kind === 'stage' && entry.id === stage.id)
        return <article className="tracker-card" key={stage.id}><strong>{label(stage.label, lang)}</strong><p>{number(stage.percent)}%</p>
          <progress value={stage.percent} max="100" aria-label={label(stage.label, lang)} />
          {record?.kind === 'stage' && <p>{record.day} {record.notes}</p>}{media(record)}
          <button disabled={busy} onClick={() => setEditor({ kind: 'stage', id: stage.id, entry: record })}>{t('Edit stage')}</button></article>
      })}</div></>}
      {config.groups.length > 0 && <>
      <h2>{t('Numbered items')}</h2>
      <div className="tracking-summary">{result.stages.length > 0 && <span className="metadata"><span>{t('Section progress')}</span><bdi>{number(result.printing)}%</bdi></span>}
        <span className="metadata"><span>{t('Items completed')}</span><bdi>{number(result.pieces)} / {number(result.total)}</bdi></span>
        <span className="metadata"><span>{t('Remaining items')}</span><bdi>{number(result.total - result.pieces)}</bdi></span>
        {byRow.map(row => <span className="metadata" key={row.id}><span>{label(row.label, lang)}</span><bdi>{number(row.done)} / {number(row.total)}</bdi></span>)}</div>
      {result.groups.filter(group => !group.historical).map(group => <article className="tracker-card piece-group" key={group.id}>
        <div className="section-title"><h3>{label(group.label, lang)}</h3><span>{number(group.done)} / {number(group.size)}</span></div>
        {group.rows.map(row => <div key={row.id} className="piece-block">
          {row.label && <strong className="metadata"><span>{label(row.label, lang)}</span><bdi>{number(row.done)} / {number(row.count)}</bdi></strong>}
          {Array.from({ length: Math.ceil(row.count / 10) }, (_, line) => <div className="piece-row" dir="ltr" key={line}>
          {Array.from({ length: Math.min(10, row.count - line * 10) }, (_, position) => {
            const index = line * 10 + position
            const id = pieceKey(group.id, row.id, index + 1)
            const entry = pieces.get(id)
            const name = [label(group.label, lang), row.label && label(row.label, lang), t('Item'), number(index + 1)].filter(Boolean).join(' · ')
            return <button type="button" key={id} aria-label={name} aria-pressed={entry?.done ?? false} disabled={busy}
              onClick={() => run(() => save({ kind: 'piece', id, timestamp: '', title: '', color: '', notes: '', attachment: '', ...entry, done: !entry?.done }))}
              onContextMenu={event => { event.preventDefault(); setEditor({ kind: 'piece', id, entry }) }}>{number(index + 1)}</button>
          })}</div>)}
          <details><summary>{t('Item details')}</summary><div className="filters">{Array.from({ length: row.count }, (_, index) => {
            const id = pieceKey(group.id, row.id, index + 1)
            const entry = pieces.get(id)
            return <button key={id} title={entry?.title} onClick={() => setEditor({ kind: 'piece', id, entry })}>{t('Edit')} {number(index + 1)}</button>
          })}</div></details>
        </div>)}
      </article>)}
      {result.groups.some(group => group.historical) && <details><summary>{t('Historical sections')}</summary><ul>{result.groups.filter(group => group.historical).map(group => <li key={group.id}>{label(group.label, lang)}</li>)}</ul></details>}
      </>}
    </>
  }
  return <section className="detail-section tracking-panel">{error && <p role="alert">{t(error)}</p>}{content}
    {editor && <Modal title={t(recordTitle(editor.kind))} t={t} close={() => setEditor(undefined)}>
      <RecordForm key={editor.id} editor={editor} goal={goal} t={t} files={files} submit={async entry => {
        await act(() => save(entry))
        setEditor(undefined)
      }} />
    </Modal>}
  </section>
}
const recordTitle = (kind: Kind) => ({ order: 'Record agreement or delivery', activity: 'Application', expense: 'Expense', session: 'Working session', piece: 'Item details', stage: 'Edit stage' })[kind]

function RecordForm({ editor, goal, t, files, submit }: { editor: Editor; goal: Goal; t: Translate; files: boolean; submit: (entry: TrackingRecord) => Promise<void> }) {
  const e = editor.entry
  const day = goal.period && riyadhDay() < goal.period.from ? goal.period.from : riyadhDay()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const { kind, id, parent } = editor
  const order = e?.kind === 'order' ? e : undefined
  const activity = e?.kind === 'activity' ? e : undefined
  const expense = e?.kind === 'expense' ? e : undefined
  const session = e?.kind === 'session' ? e : undefined
  const piece = e?.kind === 'piece' ? e : undefined
  const stage = e?.kind === 'stage' ? e : undefined
  const valueField = (caption: string, amount?: number | null, required = false) =>
    <label>{t(caption)}<input name="amount" type="number" inputMode="decimal" min="0" max="10000000000" step=".01" required={required} defaultValue={amount == null ? '' : amount / 100} /></label>
  const textField = (name: string, title: string, value?: string, required = false) =>
    <label>{t(title)}<input name={name} maxLength={160} defaultValue={value} required={required} dir="auto" /></label>
  const dateField = (name: string, title: string, value: string, required = false) =>
    <label>{t(title)}<input name={name} type="date" defaultValue={value} required={required} min={kind === 'activity' ? goal.period?.from : undefined} max={kind === 'activity' ? goal.period?.to : undefined} /></label>
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const value = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setError(false)
    try {
      const selection = form.get('file')
      const attachment = selection instanceof File && selection.size ? await uploadFile(selection, false) : form.has('removeFile') ? '' : (e && 'attachment' in e ? e.attachment : '')
      const notes = value('notes')
      const title = value('title')
      const selectedDay = value('day')
      const minor = moneyMinor(Number(value('amount')))
      let record: TrackingRecord
      switch (kind) {
        case 'order': record = { kind, id, title, client: value('client'), artwork: value('artwork'), agreed: value('agreed'), delivered: value('delivered'), minor: value('amount') ? minor : null, notes, attachment, link: value('link') }; break
        case 'activity': record = { kind, id, title, company: value('company'), day: selectedDay, status: value('status') as NonNullable<typeof activity>['status'], notes, link: value('link') }; break
        case 'expense': record = { kind, id, parent: parent!, title, day: selectedDay, category: value('category'), minor, notes }; break
        case 'session': record = { kind, id, parent: parent!, day: selectedDay, started: session?.started ?? null, ended: session?.ended ?? null, source: session?.source ?? 'manual', notes,
          seconds: Number(value('hours')) * 3600 + Number(value('minutes')) * 60 + Number(value('seconds')) }; break
        case 'piece': record = { kind, id, title, color: value('color'), done: form.has('done'), timestamp: piece?.timestamp ?? '', notes, attachment }; break
        case 'stage': record = { kind, id, percent: Number(value('percent')), day: selectedDay, notes, attachment }; break
      }
      await submit(record)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  return <form onSubmit={apply}>
    {kind === 'order' && <>{textField('title', 'Title', order?.title, true)}{textField('client', 'Client or company', order?.client)}
      {goal.tracker?.kind === 'two-stage' && goal.tracker.finance && textField('artwork', 'Artwork type', order?.artwork)}
      {valueField('Agreed value', order?.minor)}
      <div className="form-row">{dateField('agreed', 'Agreement date', order?.agreed ?? day, true)}{dateField('delivered', 'Delivery date', order?.delivered ?? '')}</div></>}
    {kind === 'activity' && <>{textField('company', 'Company', activity?.company, true)}{textField('title', 'Job title', activity?.title, true)}
      {dateField('day', 'Date', activity?.day ?? day, true)}<label>{t('Status')}<select name="status" defaultValue={activity?.status ?? 'applied'}>
      {activityStatuses.map(value => <option key={value} value={value}>{t(value)}</option>)}</select></label></>}
    {(order || kind === 'order' || kind === 'activity') && <label>{t('Link')}<input name="link" type="url" defaultValue={order?.link ?? activity?.link} maxLength={1000}/></label>}
    {kind === 'expense' && <>{textField('title', 'Expense name', expense?.title, true)}{valueField('Amount', expense?.minor, true)}
      <label>{t('Category')}<select name="category" defaultValue={expense?.category ?? ''}><option value="">{t('Optional')}</option>
        {expenseCategories.map(value => <option key={value} value={value}>{t(value)}</option>)}</select></label>
      {dateField('day', 'Date', expense?.day ?? riyadhDay(), true)}</>}
    {kind === 'session' && <><div className="form-row time-fields">
      {['hours', 'minutes', 'seconds'].map((name, index) => <label key={name}>{t(['Hours', 'Minutes', 'Seconds'][index])}
        <input name={name} type="number" inputMode="numeric" min="0" max={index ? 59 : 8760} step="1" defaultValue={[Math.floor((session?.seconds ?? 0) / 3600), Math.floor((session?.seconds ?? 0) / 60) % 60, (session?.seconds ?? 0) % 60][index]} /></label>)}</div>
      {dateField('day', 'Date', session?.day ?? riyadhDay(), true)}</>}
    {kind === 'piece' && <><label className="check"><input type="checkbox" name="done" defaultChecked={piece?.done} />{t('Completed')}</label>
      {piece?.timestamp && <small>{new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(piece.timestamp))}</small>}
      {textField('title', 'Artwork name', piece?.title)}{textField('color', 'Color', piece?.color)}</>}
    {kind === 'stage' && <>
      {goal.tracker?.kind === 'items' && !goal.tracker.stages?.find(item => item.id === id)?.items &&
        <label>{t('Percentage')}<input name="percent" type="number" inputMode="numeric" min="0" max="100" step="1" defaultValue={stage?.percent ?? 0} required /></label>}
      {dateField('day', 'Date', stage?.day ?? '')}</>}
    <label>{t('Notes')}<textarea name="notes" maxLength={2000} dir="auto" defaultValue={e?.notes} /></label>
    {files && ['order', 'piece', 'stage'].includes(kind) && <><label>{t('Attachment')}<input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" /></label>
      {e && 'attachment' in e && e.attachment && <label className="check"><input name="removeFile" type="checkbox" />{t('Remove file')}</label>}</>}
    {error && <p role="alert">{t('Something went wrong. Please try again.')}</p>}
    <button className="primary" disabled={busy}>{t(busy ? 'Loading' : 'Save')}</button>
  </form>
}
