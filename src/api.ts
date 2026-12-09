import { demoBoard } from './demo'
import type { Board, Entry, Goal, Preferences } from './model'

const demoQuery = new URLSearchParams(location.search).get('demo')
if (import.meta.env.DEV && demoQuery !== null) {
  if (demoQuery === 'off') sessionStorage.removeItem('67-goals-demo')
  else sessionStorage.setItem('67-goals-demo', '1')
}
export const demo = import.meta.env.DEV && sessionStorage.getItem('67-goals-demo') === '1'
let local: Board | undefined
const storageKey = '67-goals-demo-v1'
function demoState() {
  local ??= JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Board | undefined ?? demoBoard()
  return local
}
function saveLocal(board: Board) {
  localStorage.setItem(storageKey, JSON.stringify(board))
  local = board
  return board
}
export async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const upload = body instanceof File
  const response = await fetch('/api/' + path, {
    method, credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': upload ? body.type : 'application/json' },
    body: body === undefined ? undefined : upload ? body : JSON.stringify(body),
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json() as Promise<T>
}
export const board = () => demo ? Promise.resolve(demoState()) : request<Board & { name: string }>('board')
export async function saveGoal(goal: Goal) {
  const { entries, ...fields } = goal
  if (!demo) return request<Board>('goals/' + goal.id, 'PUT', fields)
  const current = demoState()
  return saveLocal({ ...current, goals: [...current.goals.filter(item => item.id !== goal.id), { ...fields, entries }] })
}
export async function deleteGoal(id: string) {
  if (!demo) return request<Board>('goals/' + id, 'DELETE')
  const current = demoState()
  return saveLocal({ ...current, goals: current.goals.filter(goal => goal.id !== id && goal.parent !== id) })
}
export async function saveEntry(goal: Goal, entry: Entry, remove = false) {
  if (!demo) return request<Board>(`goals/${goal.id}/entries/${entry.id}`, remove ? 'DELETE' : 'PUT', remove ? undefined : entry)
  const entries = goal.entries.filter(item => item.id !== entry.id)
  return saveGoal({ ...goal, entries: remove ? entries : [...entries, entry] })
}
export async function savePreferences(preferences: Preferences) {
  return demo ? saveLocal({ ...demoState(), preferences }) : request<Board>('preferences', 'PUT', preferences)
}
export async function reorder(goals: Goal[]) {
  const ids = goals.map(goal => goal.id)
  if (!demo) return request<Board>('order', 'PUT', ids)
  const current = demoState()
  return saveLocal({ ...current, goals: current.goals.map(goal => ids.includes(goal.id) ? { ...goal, order: ids.indexOf(goal.id) } : goal) })
}
export async function uploadFile(file: File, cover: boolean) {
  if (cover && /^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= 20 * 1024 * 1024) {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const compressed = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .84))
    if (compressed?.type === 'image/webp' && compressed.size < file.size) file = new File([compressed], 'cover.webp', { type: compressed.type })
  }
  return (await request<{ id: string }>('files', 'POST', file)).id
}
export const fileUrl = (id: string) => '/api/files/' + encodeURIComponent(id)
