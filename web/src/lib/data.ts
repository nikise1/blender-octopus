import raw from '../../../data/data.json'

export type Lang = 'en' | 'es'
export type Text = string | Record<Lang, string>
export type ItemType = 'men' | 'vid' | 'web' | 'tex' | 'ima'

export interface MenuItem {
  id: string
  type: ItemType
  title: Text
  desc?: Text
  imgs?: number
  url?: Text
  launch?: Text
  pop?: string
  menu?: MenuItem[]
}

interface Data {
  menu: MenuItem[]
  other: Record<string, Text>
}

export const data = raw as unknown as Data
export const LANGS: readonly Lang[] = ['en', 'es']
export const isLang = (value: string | undefined): value is Lang => LANGS.includes(value as Lang)

export function t(value: Text | undefined, lang: Lang): string {
  if (value === undefined) return ''
  return typeof value === 'string' ? value : value[lang] ?? value.en
}

const SITE = 'https://www.nikart.co.uk/'
const VIDEO = 'https://static.nikart.co.uk/'

export const thumbUrl = (id: string) => `${SITE}content/img/${id}.jpg`

export const galleryUrls = (item: MenuItem) =>
  Array.from({ length: item.imgs ?? 0 }, (_, i) => `${SITE}content/img/${item.id}_${i + 1}.jpg`)

export const videoSources = (id: string) => ({
  mp4: `${VIDEO}video_h264/${id}.mp4`,
  webm: `${VIDEO}video_webm/${id}.webm`,
})

/** Walks the menu tree by id. Returns the chain of items, [] for the root, or null if any id is unknown. */
export function resolvePath(ids: string[]): MenuItem[] | null {
  const chain: MenuItem[] = []
  let level = data.menu
  for (const id of ids) {
    const item = level.find((m) => m.id === id)
    if (!item) return null
    chain.push(item)
    level = item.menu ?? []
  }
  return chain
}

export type Launch =
  | { kind: 'lang'; lang: Lang }
  | { kind: 'self'; href: string }
  | { kind: 'popup'; href: string; features: string }

/** Interprets the old site's url/pop fields: "_self/es" switches language, "_self/../x" leaves this page. */
export function launchTarget(item: MenuItem, lang: Lang): Launch | null {
  const url = t(item.url, lang)
  if (!url) return null
  if (url.startsWith('_self/')) {
    const rest = url.slice('_self/'.length)
    if (isLang(rest)) return { kind: 'lang', lang: rest }
    return { kind: 'self', href: new URL(rest.replace(/^\.\.\//, ''), SITE).href }
  }
  const href = new URL(url, SITE).href
  const [width, height] = (item.pop ?? '').split(',').map((part) => part.replace(/'/g, '').trim())
  const features = width && height ? `popup,width=${width},height=${height}` : ''
  return { kind: 'popup', href, features }
}
