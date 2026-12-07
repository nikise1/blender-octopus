import { useEffect, useRef, useState } from 'react'
import { data, galleryUrls, launchTarget, t, thumbUrl, videoSources, type Lang, type MenuItem } from '../lib/data'

interface Props {
  chain: MenuItem[]
  lang: Lang
  open: boolean
  onOpen: (ids: string[]) => void
  onBack: () => void
  onLang: (lang: Lang) => void
}

export function ContentPanel({ chain, lang, open, onOpen, onBack, onLang }: Props) {
  const backButton = useRef<HTMLButtonElement>(null)
  const item = chain.at(-1)
  const ids = chain.map((c) => c.id)

  useEffect(() => {
    if (open) backButton.current?.focus({ preventScroll: true })
  }, [open, item])

  return (
    <aside className="panel" data-open={open} aria-hidden={!open} inert={!open} aria-label={item ? t(item.title, lang) : undefined}>
      {item && (
        <>
          <header className="panel-header">
            <button ref={backButton} type="button" className="back" onClick={onBack}>
              ‹ {t(data.other.back, lang)}
            </button>
            <nav className="breadcrumb" aria-label="Breadcrumb">
              {chain.map((c, i) =>
                i < chain.length - 1 ? (
                  <button key={c.id} type="button" onClick={() => onOpen(ids.slice(0, i + 1))}>
                    {t(c.title, lang)}
                  </button>
                ) : (
                  <span key={c.id} aria-current="page">
                    {t(c.title, lang)}
                  </span>
                ),
              )}
            </nav>
          </header>
          <div className="panel-body" key={ids.join('/')}>
            {item.type === 'men' ? (
              <MenuList items={item.menu ?? []} lang={lang} onOpen={(id) => onOpen([...ids, id])} />
            ) : (
              <Detail item={item} lang={lang} onLang={onLang} />
            )}
          </div>
        </>
      )}
    </aside>
  )
}

function MenuList({ items, lang, onOpen }: { items: MenuItem[]; lang: Lang; onOpen: (id: string) => void }) {
  return (
    <ul className="menu-list">
      {items.map((child) => (
        <li key={child.id}>
          <button type="button" onClick={() => onOpen(child.id)}>
            <img src={thumbUrl(child.id)} alt="" loading="lazy" width={96} height={72} />
            <span>{t(child.title, lang)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

function Detail({ item, lang, onLang }: { item: MenuItem; lang: Lang; onLang: (lang: Lang) => void }) {
  const title = t(item.title, lang)
  const launch = launchTarget(item, lang)
  const video = videoSources(item.id)

  const onLaunch = () => {
    if (!launch) return
    if (launch.kind === 'lang') onLang(launch.lang)
    else if (launch.kind === 'self') window.location.assign(launch.href)
    else window.open(launch.href, '_blank', launch.features ? `${launch.features},noopener` : 'noopener')
  }

  return (
    <article className="detail">
      <h1>{title}</h1>
      {item.type === 'vid' && (
        <video controls playsInline preload="metadata" poster={thumbUrl(item.id)}>
          <source src={video.mp4} type="video/mp4" />
          <source src={video.webm} type="video/webm" />
        </video>
      )}
      {item.type !== 'vid' && <Gallery urls={galleryUrls(item)} title={title} />}
      {item.desc && <p className="desc">{t(item.desc, lang)}</p>}
      {launch && (
        <button type="button" className="launch" onClick={onLaunch}>
          {t(item.launch, lang) || 'Open'}
        </button>
      )}
    </article>
  )
}

function Gallery({ urls, title }: { urls: string[]; title: string }) {
  const [index, setIndex] = useState(0)
  if (!urls.length) return null
  return (
    <figure className="gallery">
      <img src={urls[index]} alt={`${title} ${index + 1} / ${urls.length}`} />
      {urls.length > 1 && (
        <div className="thumbs">
          {urls.map((url, i) => (
            <button key={url} type="button" aria-label={`${i + 1}`} aria-pressed={i === index} onClick={() => setIndex(i)}>
              <img src={url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </figure>
  )
}
