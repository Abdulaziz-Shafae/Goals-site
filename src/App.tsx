import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Bike, CircleCheck, Flag, House, Languages, LayoutGrid, Moon, Pin, Plus, Settings, Sparkles, Sun, Target, Trophy } from 'lucide-react'
import * as api from './api'
import { canComplete, defaultPreferences, goalDefaults, moneyMinor, progress, statusChange, statuses, today, type Board, type Entry, type Goal, type Preferences } from './model'
import { EntryForm, GoalForm, Modal, methodName, statusNames, type Translate } from './forms'
import { translate } from './i18n'
import { localizedTitle, TrackingPanel, TrackingSummary } from './TrackingPanel'
import { weekly } from './tracking'
import { GoalCover } from './GoalCover'
import { usePageScroll } from './pageScroll'

type Editor = { kind: 'goal'; goal: Goal; editing: boolean } | { kind: 'entry'; goal: Goal; entry?: Entry } | { kind: 'ai'; goal?: Goal }

export function App() {
  const [data, setData] = useState<Board>()
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState('')
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [offline, setOffline] = useState(!navigator.onLine)
  const [editor, setEditor] = useState<Editor>()
  const [filter, setFilter] = useState('all')
  const [year, setYear] = useState('')
  const [achievementYear, setAchievementYear] = useState('')
  const [dragging, setDragging] = useState('')
  const [layout, setLayout] = useState(false)
  const [busy, setBusy] = useState(false)
  const preferences = data?.preferences ?? defaultPreferences
  const { lang, theme } = preferences
  const aiAvailable = Boolean(data?.capabilities?.ai)
  const filesAvailable = Boolean(data?.capabilities?.files)
  const t: Translate = key => translate(lang, key)
  const navigate = useNavigate()
  const location = useLocation()
  const page = usePageScroll(Boolean(data) && !offline)
  useEffect(() => {
    let current = true
    const load = () => api.board().then(result => {
      if (current) setData(result)
    }).catch(error => {
      if (current && error.message !== '401') setFailed(true)
      if (current && error.message === '401') setData(undefined)
    }).finally(() => { if (current) setLoading(false) })
    void load()
    const connected = () => { setOffline(false); void load() }
    const disconnected = () => setOffline(true)
    window.addEventListener('online', connected)
    window.addEventListener('offline', disconnected)
    return () => { current = false; window.removeEventListener('online', connected); window.removeEventListener('offline', disconnected) }
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.documentElement.dataset.theme = theme
  }, [lang, theme])
  async function mutate(action: () => Promise<Board>) {
    if (offline || busy) throw new Error('unavailable')
    setBusy(true)
    try { setData(await action()); setFailed(false) }
    finally { setBusy(false) }
  }
  const run = (action: () => Promise<Board>) => void mutate(action).catch(() => setFailed(true))
  const prefs = (patch: Partial<Preferences>) => run(() => api.savePreferences({ ...preferences, ...patch }))
  const root = (data?.goals ?? []).filter(goal => !goal.parent).sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order || a.id.localeCompare(b.id))
  const all = data?.goals ?? []
  const completed = root.filter(goal => goal.status === 'completed').sort((a, b) => b.completed.localeCompare(a.completed))
  const shown = root.filter(goal => (filter === 'all' || goal.status === filter) && (!year || (goal.period?.to ?? goal.due).startsWith(year)))
  const n = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-SA' : 'en-SA', { maximumFractionDigits: 2 }).format(value)
  const sar = (value: number) => new Intl.NumberFormat(lang === 'ar' ? 'ar-SA' : 'en-SA', { style: 'currency', currency: 'SAR', maximumFractionDigits: 2 }).format(value)
  const date = (value: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-SA' : 'en-SA', { dateStyle: 'medium', timeZone: 'Asia/Riyadh', calendar: 'gregory' }).format(new Date(value + 'T09:00:00Z'))
  const newGoal = (parent: string | null = null) => setEditor({ kind: 'goal', goal: { ...goalDefaults(), parent }, editing: false })
  const change = (goal: Goal, status: Goal['status']) => run(() => api.saveGoal(statusChange(goal, status)))
  const remove = (action: () => Promise<Board>) => { if (confirm(t('Delete this item?'))) run(action) }
  const statusLabel = (goal: Goal) => t(statusNames[statuses.indexOf(goal.status)])
  const measurement = (goal: Goal, value: number) => goal.method === 'financial' ? sar(value) : goal.method === 'percentage' ? n(value) + '%' : n(value)
  function move(from: string, to: string) {
    if (from === to || !from) return
    const ids = [...root]
    const source = ids.findIndex(goal => goal.id === from)
    const target = ids.findIndex(goal => goal.id === to)
    if (source < 0 || target < 0 || ids[source].pinned !== ids[target].pinned) return
    ids.splice(target, 0, ...ids.splice(source, 1))
    run(() => api.reorder(ids))
  }
  function meter(goal: Goal, large = false) {
    const result = progress(goal, all)
    if (goal.tracker || goal.salaryMinor !== undefined) return <TrackingSummary goal={goal} related={all.find(child => child.parent === goal.id && child.tracker?.kind === 'weekly')} preferences={preferences} t={t} />
    if (goal.method === 'completion') return <strong className="metric binary">{t(result.value ? 'Completed' : 'Not completed')}</strong>
    return <div className={large ? 'meter large' : 'meter'}>
      <div className="metric-line"><strong className="metric">{measurement(goal, result.value)}</strong>
        {result.target !== null && <span> / {goal.method === 'financial' ? n(result.target) : measurement(goal, result.target)}</span>}
        {goal.unit && goal.method !== 'financial' && <span> {goal.unit}</span>}
      </div>
      {result.percent === null ? <small>{t('No target set')}</small> : <><progress max="100" value={result.percent} aria-label={t('Measurement')} /><small>{n(result.percent)}%</small></>}
    </div>
  }
  function card(goal: Goal, index: number, archive = false) {
    const wide = goal.size === 'wide' || goal.size === 'auto' && index % 5 === 0
    const rootIndex = root.findIndex(item => item.id === goal.id)
    const Icon = goal.method === 'financial' ? Bike : goal.method === 'completion' ? Flag : Target
    return <article className={`goal-card ${wide ? 'wide' : ''} ${goal.status === 'completed' ? 'done' : ''}`} key={goal.id}
      draggable={layout && !archive && !offline} onDragStart={() => setDragging(goal.id)} onDragEnd={() => setDragging('')} onDragOver={event => { if (dragging) event.preventDefault() }} onDrop={event => { event.preventDefault(); move(dragging, goal.id); setDragging('') }}>
      {goal.cover && <GoalCover key={goal.cover} id={goal.cover} eager={index === 0} wide={wide} />}
      <div className="card-top">{!goal.cover && <span className="tile-icon"><Icon size={21} /></span>}<span className="status"><i />{statusLabel(goal)}</span></div>
      <div className="card-body"><small dir="auto">{(lang === 'ar' && goal.categoryAr) || goal.category || t(methodName(goal.method))}{goal.pinned && <Pin size={13} />}</small>
        <h3><Link className="card-link" to={`/goals/${goal.id}`}><bdi>{localizedTitle(goal, lang)}</bdi><ArrowUpRight size={18} /></Link></h3>
        {meter(goal)}
        {(archive ? goal.completed : goal.due) && <small>{date(archive ? goal.completed : goal.due)}{!archive && goal.status === 'active' && goal.due < today() && <span>{t('Past due')}</span>}</small>}
      </div>
      {layout && !archive && <div className="layout-row">
        <button className="icon" aria-label={t('Move earlier')} disabled={rootIndex < 1 || root[rootIndex - 1].pinned !== goal.pinned} onClick={() => move(goal.id, root[rootIndex - 1].id)}><ArrowUp size={16} /></button>
        <button className="icon" aria-label={t('Move later')} disabled={rootIndex >= root.length - 1 || root[rootIndex + 1].pinned !== goal.pinned} onClick={() => move(goal.id, root[rootIndex + 1].id)}><ArrowDown size={16} /></button>
        <button className="icon" aria-label={t(goal.pinned ? 'Unpin' : 'Pin')} onClick={() => run(() => api.saveGoal({ ...goal, pinned: !goal.pinned }))}><Pin size={16} fill={goal.pinned ? 'currentColor' : 'none'} /></button>
        <select aria-label={t('Card size')} value={goal.size} onChange={event => run(() => api.saveGoal({ ...goal, size: event.target.value as Goal['size'] }))}>
          <option value="auto">{t('Auto')}</option><option value="compact">{t('Compact')}</option><option value="wide">{t('Wide')}</option>
        </select>
      </div>}
    </article>
  }
  function years(values: string[], value: string, update: (value: string) => void) {
    const choices = [...new Set(values.filter(Boolean).map(item => item.slice(0, 4)))].sort().reverse()
    return choices.length > 0 && <select aria-label={t('All years')} value={value} onChange={event => update(event.target.value)}>
      <option value="">{t('All years')}</option>{choices.map(item => <option key={item} value={item}>{n(Number(item)).replace(/[٬,]/g, '')}</option>)}</select>
  }
  const empty = (action = false) => <div className="empty"><Target /><h3>{t('No goals here yet')}</h3>{action && <><p>{t('Start with a goal that matters to you.')}</p><button className="primary" onClick={() => newGoal()}><Plus size={18} />{t('Add goal')}</button></>}</div>
  const home = <><section className="hero"><div><h1>{t('Make it happen')}</h1></div><div className="hero-actions">
    {preferences.ai && aiAvailable && <button onClick={() => setEditor({ kind: 'ai' })}><Sparkles size={16} />{t('Suggest goals')}</button>}
    <button className="primary" onClick={() => newGoal()}><Plus size={20} />{t('Add goal')}</button>
  </div></section>
    <div className="stats">{[[LayoutGrid, 'Total goals', root.length], [Target, 'In progress', root.filter(goal => goal.status === 'active').length], [Trophy, 'Completed', completed.length]].map(([Icon, label, count]) => {
      const Symbol = Icon as typeof Target
      return <div key={String(label)}><span className="stat-icon"><Symbol size={19} /></span><div><small>{t(String(label))}</small><strong>{n(Number(count))}</strong></div></div>
    })}</div>
    <section className="board"><div className="section-title"><h2>{t('Your goals')}</h2><button className="icon" aria-pressed={layout} aria-label={t('Goal layout')} onClick={() => setLayout(!layout)}><LayoutGrid size={19} /></button></div>
      <div className="filters" data-page-scroll>{['all', ...statuses].map((value, index) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{t(index ? statusNames[index - 1] : 'All')}</button>)}{years(root.map(goal => goal.period?.to ?? goal.due), year, setYear)}</div>
      {shown.length ? <div className="grid">{shown.map((goal, index) => card(goal, index))}</div> : empty(root.length === 0)}
    </section></>
  const achievements = <><section className="hero"><div><h1>{t('Achievements')}</h1></div><div className="achievement-count"><Trophy /><strong>{n(completed.length)}</strong></div></section>
    <div className="filters">{years(completed.map(goal => goal.completed), achievementYear, setAchievementYear)}</div>
    {completed.length ? <div className="grid">{completed.filter(goal => !achievementYear || goal.completed.startsWith(achievementYear)).map((goal, index) => card(goal, index, true))}</div> : empty()}</>
  const settings = <><section className="hero"><h1>{t('Settings')}</h1></section><div className="settings">
    <section><h2>{t('Owner access')}</h2>{api.demo ? <p>{t('Demo board')}</p> : <button onClick={async () => { try { await api.request('logout', 'POST'); setData(undefined); setSignInError(''); navigate('/') } catch { setFailed(true) } }}>{t('Sign out')}</button>}</section>
    <section><h2>{t('Appearance')}</h2><div className="filters">{(['dark', 'light', 'system'] as const).map((item, index) => <button key={item} aria-pressed={theme === item} onClick={() => prefs({ theme: item })}>{t(['Dark', 'Light', 'System'][index])}</button>)}</div>
    <h2>{t('Language')}</h2><div className="filters"><button aria-pressed={lang === 'en'} onClick={() => prefs({ lang: 'en' })}>English</button><button aria-pressed={lang === 'ar'} onClick={() => prefs({ lang: 'ar' })}>العربية</button></div></section>
    <section><h2>{t('Reminders')}</h2><p>{t('Reminder delivery is unavailable.')}</p></section>
    <section><label>{t('Week starts on')}<select value={preferences.weekStart ?? 0} onChange={event => prefs({ weekStart: Number(event.target.value) })}>
      {Array.from({ length: 7 }, (_, i) => <option key={i} value={i}>{new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2027, 0, 3 + i))}</option>)}
    </select></label></section>
    {!api.demo && <section><h2>{t('AI assistant')}</h2>{aiAvailable
      ? <label className="check"><input type="checkbox" checked={preferences.ai} onChange={event => prefs({ ai: event.target.checked })} />{t('Enable AI assistant')}</label>
      : <p>{t('AI is unavailable.')}</p>}</section>}
    <section><bdi dir="ltr">67 goals</bdi> <small>v0.1.0</small></section>
  </div></>
  function detail(goal: Goal): ReactNode {
    const children = all.filter(child => child.parent === goal.id)
    const result = progress(goal, all)
    const contracts = goal.method === 'count' ? goal.entries.filter(entry => entry.method === 'count' && entry.amount !== null) : []
    return <><Link className="back" to={goal.parent ? `/goals/${goal.parent}` : '/'}><ArrowLeft size={18} />{t('Back')}</Link>
      {goal.cover && <GoalCover key={goal.cover} id={goal.cover} detail />}
      <section className="hero detail-hero"><div><span className="status"><i />{statusLabel(goal)}</span><h1 dir="auto">{localizedTitle(goal, lang)}</h1>{goal.period && <p>{date(goal.period.from)} – {date(goal.period.to)}</p>}{goal.due && <p className="metadata"><span>{date(goal.due)}</span>{goal.status === 'active' && goal.due < today() && <span>{t('Past due')}</span>}</p>}</div>
      <div className="hero-actions"><button onClick={() => setEditor({ kind: 'goal', goal, editing: true })}>{t('Edit goal')}</button>
      {!goal.tracker && goal.method !== 'milestones' && <button className="primary" onClick={() => setEditor({ kind: 'entry', goal })}><Plus size={18} />{t('Add progress')}</button>}</div></section>
      <div className="detail-metric">{meter(goal, true)}{!goal.tracker && result.target !== null && !['completion', 'percentage', 'milestones'].includes(goal.method) && <p className="metadata"><span>{t('Remaining')}</span><bdi>{measurement(goal, Math.max(0, result.target - result.value))} {goal.unit}</bdi></p>}
      {contracts.length > 0 && <p className="metadata"><span>{t('Registered contract value')}</span><bdi>{sar(contracts.reduce((sum, entry) => sum + moneyMinor(entry.amount ?? 0), 0) / 100)}</bdi></p>}
      {(goal.description || goal.descriptionAr) && <p dir="auto">{lang === 'ar' ? goal.descriptionAr || goal.description : goal.description}</p>}{goal.motivation && <p dir="auto">{goal.motivation}</p>}
      {!!goal.completionHistory?.length && <p className="metadata"><span>{t('Completion dates')}</span>{goal.completionHistory.map(day => <span key={day}>{date(day)}</span>)}</p>}
      <div className="filters">
        {goal.status !== 'completed' && canComplete(goal) && <button onClick={() => change(goal, 'completed')}><CircleCheck size={17} />{t('Mark complete')}</button>}
        {goal.status !== 'active' && <button onClick={() => change(goal, 'active')}>{t(goal.status === 'paused' ? 'Resume' : 'Reopen')}</button>}
        {goal.status === 'active' && <button onClick={() => change(goal, 'paused')}>{t('Pause')}</button>}
        {goal.status !== 'cancelled' && <button onClick={() => change(goal, 'cancelled')}>{t('Cancel goal')}</button>}
        {preferences.ai && aiAvailable && <button onClick={() => setEditor({ kind: 'ai', goal })}><Sparkles size={16} />{t('Analyze goal')}</button>}
      </div></div>
      {!goal.parent && <details className="detail-section" open><summary>{t('Sub-goals')} <small>{n(children.length)}</small></summary>
        {children.map(child => <div className="history-row" key={child.id}><Link to={`/goals/${child.id}`}><bdi>{localizedTitle(child, lang)}</bdi></Link>
          <span>{child.tracker?.kind === 'weekly' ? n(weekly(child.records ?? [], child.period, preferences.weekStart ?? 0, today()).count) + ' / ' + n(child.tracker.target) : statusLabel(child)}</span></div>)}
        <button onClick={() => newGoal(goal.id)}><Plus size={16} />{t('Add sub-goal')}</button></details>}
      {goal.tracker && <TrackingPanel key={goal.id} goal={goal} preferences={preferences} t={t} files={filesAvailable}
        timer={data?.timer} busy={busy} stopped={all.some(parent => parent.id === goal.parent && parent.status === 'completed') || Boolean(goal.period && today() > goal.period.to)} mutate={mutate} />}
      {(!goal.tracker || goal.entries.length > 0) && <section className="detail-section"><h2>{t('Progress history')}</h2>
        {goal.entries.length ? [...goal.entries].sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created)).map(entry => <article key={entry.id} className="history-row">
          <div><strong dir="auto">{entry.title || t(methodName(entry.method))}</strong><p className="metadata"><span>{date(entry.date)}</span><bdi>{measurement({ ...goal, method: entry.method }, entry.value)}</bdi>{entry.amount !== null && <bdi>{sar(entry.amount)}</bdi>}</p>
          {entry.description && <p dir="auto">{entry.description}</p>}{entry.notes && <p dir="auto">{entry.notes}</p>}
          {entry.link && /^https?:\/\//i.test(entry.link) && <a href={entry.link} target="_blank" rel="noreferrer">{t('Link')}</a>}{entry.attachment && <a href={api.fileUrl(entry.attachment)}>{t('Open attachment')}</a>}</div>
          <div className="filters"><button onClick={() => setEditor({ kind: 'entry', goal, entry })}>{t('Edit')}</button><button onClick={() => remove(() => api.saveEntry(goal, entry, true))}>{t('Delete entry')}</button></div>
        </article>) : <p>{t('No progress recorded yet.')}</p>}
      </section>}
      <button className="danger" onClick={() => remove(async () => { const next = await api.deleteGoal(goal.id); navigate(goal.parent ? `/goals/${goal.parent}` : '/'); return next })}>{t('Delete goal')}</button>
    </>
  }
  const close = () => setEditor(undefined)
  return <>
    <header className="topbar"><div className="top-inner">
      <Link className="brand" to="/" dir="ltr"><span>67</span> goals</Link>
      {data && <><nav className="desktop-nav" aria-label={t('Home')}><NavLink to="/" end>{t('Home')}</NavLink><NavLink to="/achievements">{t('Achievements')}</NavLink></nav>
      <div className="top-actions"><button className="icon" aria-label={t('Language')} disabled={offline || busy} onClick={() => prefs({ lang: lang === 'en' ? 'ar' : 'en' })}><Languages size={19} /></button>
      <button className="icon" aria-label={t('Appearance')} disabled={offline || busy} onClick={() => prefs({ theme: theme === 'light' ? 'dark' : 'light' })}>{theme === 'light' ? <Sun size={19} /> : <Moon size={19} />}</button>
      <Link className="icon" aria-label={t('Settings')} to="/settings"><Settings size={19} /></Link></div></>}
    </div></header>
    <main ref={page}>
      {api.demo && <div className="demo-label"><strong>{t('Demo board')}</strong><span>{t('Demo data stays in this browser.')}</span></div>}
      {offline && <p className="notice" role="status">{t('You’re offline. Reconnect to view or change your goals.')}</p>}
      {failed && <p className="notice" role="alert">{t('Something went wrong. Please try again.')}</p>}
      {loading ? <p role="status">{t('Loading')}</p> : offline ? null : !data ? <section className="login">
        <Target size={36} /><p>{t('Your private goal board')}</p><h1>{t('Make it happen')}</h1>
        <form onSubmit={async event => {
          event.preventDefault()
          if (signingIn) return
          const form = event.currentTarget
          const password = new FormData(form).get('password')
          setSigningIn(true)
          setSignInError('')
          try {
            await api.request('login', 'POST', { password })
            setData(await api.board())
            setFailed(false)
            if (location.pathname === '/login') navigate('/', { replace: true })
          } catch (error) {
            const status = error instanceof Error ? error.message : ''
            setSignInError(status === '401' ? 'Incorrect password.' : status === '429' ? 'Too many attempts. Try again in a few minutes.' : status === '503' ? 'Owner access has not been configured.' : 'Something went wrong. Please try again.')
          } finally {
            form.reset()
            setSigningIn(false)
          }
        }}>
          <label>{t('Owner password')}<input name="password" type="password" dir="ltr" autoComplete="current-password" required maxLength={256} /></label>
          <button className="primary" disabled={signingIn}>{t(signingIn ? 'Loading' : 'Unlock')}</button>
          {signInError && <p role="alert">{t(signInError)}</p>}
        </form>
      </section> :
        <Routes><Route path="/" element={home} /><Route path="/achievements" element={achievements} /><Route path="/settings" element={settings} /><Route path="/login" element={home} /><Route path="/goals/:id" element={<GoalRoute all={all} render={detail} missing={t('Goal not found.')} />} /><Route path="*" element={<p>{t('Goal not found.')}</p>} /></Routes>}
    </main>
    {data && !offline && <nav className="mobile-nav" aria-label={t('Home')}><NavLink to="/" end><House />{t('Home')}</NavLink><button onClick={() => newGoal()}><Plus />{t('Add goal')}</button><NavLink to="/achievements"><Trophy />{t('Achievements')}</NavLink><NavLink to="/settings"><Settings />{t('Settings')}</NavLink></nav>}
    {editor && !offline && <Modal title={editor.kind === 'ai' ? editor.goal ? 'Analyze goal' : 'Suggest goals' : editor.kind === 'entry' ? editor.entry ? 'Edit progress' : 'Add progress' : editor.editing ? 'Edit goal' : editor.goal.parent ? 'Add sub-goal' : 'Add goal'} t={t} close={close}>
      {editor.kind === 'goal' ? <GoalForm goal={editor.goal} editing={editor.editing} t={t} files={filesAvailable} submit={async goal => {
        await mutate(() => api.saveGoal(goal)); close()
        if (goal.parent && !location.pathname.includes(goal.parent)) navigate(`/goals/${goal.parent}`)
      }} /> : editor.kind === 'entry' ? <EntryForm goal={editor.goal} entry={editor.entry} t={t} files={filesAvailable} submit={async entry => { await mutate(() => api.saveEntry(editor.goal, entry)); close() }} /> :
        <AiForm t={t} goal={editor.goal} lang={lang} choose={title => setEditor({ kind: 'goal', goal: { ...goalDefaults(), title }, editing: false })} />}
    </Modal>}
  </>
}
function GoalRoute({ all, render, missing }: { all: Goal[]; render: (goal: Goal) => ReactNode; missing: string }) {
  const { id } = useParams()
  const goal = all.find(item => item.id === id)
  return goal ? render(goal) : <p>{missing}</p>
}

function AiForm({ goal, t, lang, choose }: { goal?: Goal; t: Translate; lang: string; choose: (title: string) => void }) {
  const [items, setItems] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  return <form onSubmit={async event => {
    event.preventDefault()
    if (busy) return
    const prompt = new FormData(event.currentTarget).get('prompt')
    setBusy(true); setError(false); setItems([])
    try { setItems(await api.request<string[]>('ai', 'POST', { prompt, goal: goal?.id, lang })) }
    catch { setError(true) }
    finally { setBusy(false) }
  }}>
    {!goal && <label>{t('What would you like to achieve?')}<textarea name="prompt" required maxLength={800} dir="auto" /></label>}
    <button className="primary" disabled={busy}>{t(busy ? 'Loading' : 'Generate')}</button>
    {error && <p role="alert">{t('Something went wrong. Please try again.')}</p>}
    {items.length > 0 && <ul>{items.map((item, index) => <li key={index}><p dir="auto">{item}</p>{!goal && <button type="button" onClick={() => choose(item)}>{t('Use suggestion')}</button>}</li>)}</ul>}
  </form>
}
