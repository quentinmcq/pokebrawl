/** What `public/sprites.json` describes: where each Pokémon sits in the sheet, and the sheet itself. */
export interface SpriteSheetData {
  frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>
  meta: { image: string; size: { w: number; h: number } }
}

/**
 * A Pokémon sprite as an HTML element, cut out of the sprite sheet the arena draws from too. Its size comes from the CSS
 * `--size` of its context, so that one element works in a card, a team chip or a strip.
 */
export function createSpriteFactory({ frames, meta }: SpriteSheetData) {
  const sheetSize = meta.size
  const imageUrl = `${import.meta.env.BASE_URL}${meta.image}`

  return (speciesId: number) => {
    const element = document.createElement('span')
    element.className = 'sprite'
    const { frame } = frames[String(speciesId)]!
    const properties = {
      '--x': frame.x,
      '--y': frame.y,
      '--w': frame.w,
      '--h': frame.h,
      '--extent': Math.max(frame.w, frame.h),
      '--sheet-w': sheetSize.w,
      '--sheet-h': sheetSize.h,
    }
    for (const [name, value] of Object.entries(properties)) element.style.setProperty(name, String(value))
    element.style.backgroundImage = `url(${imageUrl})`
    return element
  }
}
