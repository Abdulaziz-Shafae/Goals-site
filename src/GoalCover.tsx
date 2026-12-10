import { useState } from 'react'
import { isBuiltInCover } from './covers'
import { fileUrl } from './api'

export function GoalCover({ id, detail = false, eager = false, wide = false }: {
  id: string; detail?: boolean; eager?: boolean; wide?: boolean
}) {
  const [failed, setFailed] = useState(false)
  const builtIn = isBuiltInCover(id)
  const base = builtIn ? '/covers/' + id.slice('builtin:'.length) : ''
  return <div className={detail ? 'cover-frame detail-cover' : 'cover-frame card-cover'} aria-hidden="true">
    {!failed && <img src={builtIn ? base + '-540.webp' : fileUrl(id)}
      srcSet={builtIn ? base + '-400.webp 400w, ' + base + '-540.webp 540w' : undefined}
      sizes={detail ? '(max-width: 840px) 100vw, 540px' : wide
        ? '(max-width: 560px) 100vw, (max-width: 900px) 100vw, 540px'
        : '(max-width: 560px) 100vw, (max-width: 900px) 50vw, 400px'}
      width={540} height={360} loading={eager || detail ? 'eager' : 'lazy'} decoding="async"
      alt="" onError={() => setFailed(true)} />}
  </div>
}
