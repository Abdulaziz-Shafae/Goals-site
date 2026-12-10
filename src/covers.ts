export const covers = [
  { id: 'builtin:vehicle', label: 'Desert drive' },
  { id: 'builtin:freelance', label: 'Developer desk' },
  { id: 'builtin:job', label: 'Engineering studio' },
  { id: 'builtin:rx7', label: 'Automotive workshop' },
  { id: 'builtin:gallery', label: 'Art gallery' },
  { id: 'builtin:wallets', label: 'Painted leather' },
  { id: 'builtin:commissions', label: 'Painting studio' },
  { id: 'builtin:website', label: 'Art storefront' },
] as const

export function isBuiltInCover(id: unknown): id is (typeof covers)[number]['id'] {
  return covers.some(cover => cover.id === id)
}
