import { defaultPreferences, goalDefaults, today, type Board, type Goal } from './model'

export function demoBoard(): Board {
  const make = (title: string, category: string, order: number, fields: Partial<Goal> = {}): Goal => ({
    ...goalDefaults(), title, category, order, ...fields,
  })
  const contracts = make('Complete 5 freelance contracts', 'Career', 2, { method: 'count', target: 5, unit: 'contracts', start: 2 })
  const run = make('Run a half marathon', 'Fitness', 3, { method: 'custom', strategy: 'latest', target: 21.1, unit: 'km', start: 10 })
  return { preferences: defaultPreferences, goals: [
    make('Buy a motorcycle', 'Personal', 0, { method: 'financial', target: 25000, start: 5000, size: 'wide', pinned: true }),
    contracts, run,
    make('Buy a car', 'Personal', 4),
    make('Get a motorcycle license', 'Personal', 5, { parent: null, status: 'completed', completed: today() }),
  ] }
}
