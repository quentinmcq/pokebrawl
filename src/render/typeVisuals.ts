import type { TypeKey } from '../simulation/types'

export type ProjectileKind = 'orb' | 'beam' | 'bolt' | 'shards' | 'leaves' | 'wave' | 'crescent'
export type ImpactKind = 'burst' | 'ring' | 'star' | 'splash' | 'cloud' | 'slash'

export interface TypeVisual {
  color: number
  light: number
  projectile: ProjectileKind
  impacts: ImpactKind[]
}

// One look per type rather than per move: hundreds of moves share eighteen recognisable families.
export const TYPE_VISUALS: Record<TypeKey, TypeVisual> = {
  normal: { color: 0xd8d2c0, light: 0xffffff, projectile: 'orb', impacts: ['star'] },
  fire: { color: 0xff6a1a, light: 0xffd23f, projectile: 'orb', impacts: ['burst', 'cloud'] },
  water: { color: 0x3d8bff, light: 0xb8e6ff, projectile: 'beam', impacts: ['splash'] },
  electric: { color: 0xffd400, light: 0xfffbe0, projectile: 'bolt', impacts: ['burst'] },
  grass: { color: 0x3fb52e, light: 0xb6f07a, projectile: 'leaves', impacts: ['burst'] },
  ice: { color: 0x6fd8ff, light: 0xffffff, projectile: 'shards', impacts: ['star', 'burst'] },
  fighting: { color: 0xe0582a, light: 0xffc08a, projectile: 'orb', impacts: ['ring', 'star'] },
  poison: { color: 0xa64ad8, light: 0xe0a8ff, projectile: 'orb', impacts: ['cloud', 'burst'] },
  ground: { color: 0xb07c3e, light: 0xe8c890, projectile: 'orb', impacts: ['cloud', 'burst'] },
  flying: { color: 0x9cc2ff, light: 0xffffff, projectile: 'crescent', impacts: ['slash'] },
  psychic: { color: 0xff4f9e, light: 0xffc4e0, projectile: 'wave', impacts: ['ring'] },
  bug: { color: 0x9cbc18, light: 0xe0f080, projectile: 'shards', impacts: ['burst'] },
  rock: { color: 0xa08858, light: 0xe0d0a8, projectile: 'shards', impacts: ['burst', 'cloud'] },
  ghost: { color: 0x6a4ab8, light: 0xc0a8ff, projectile: 'orb', impacts: ['cloud', 'ring'] },
  dragon: { color: 0x6a5cff, light: 0xc0b8ff, projectile: 'beam', impacts: ['burst', 'ring'] },
  dark: { color: 0x3c2e3c, light: 0xd04a6a, projectile: 'wave', impacts: ['slash'] },
  steel: { color: 0xa8b4c4, light: 0xffffff, projectile: 'shards', impacts: ['star', 'burst'] },
  fairy: { color: 0xff8ad0, light: 0xffffff, projectile: 'orb', impacts: ['star', 'burst'] },
}

/** The main colour of a type, also used for type badges outside the arena. */
export const typeColor = (type: TypeKey) => TYPE_VISUALS[type].color
