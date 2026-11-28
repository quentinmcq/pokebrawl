import { analyseHorde, fillAtRandom } from '../advice'
import {
  currentStreak,
  dailyChallenge,
  dailyDayOf,
  dayOf,
  EMPTY_DAILY_RECORD,
  previousDay,
  secondsUntilNextDay,
  recordDailyWin,
  survivorGrid,
  type DailyRecord,
} from '../daily'
import type { Ranked } from '../messages'
import { friendChallengeSearch, type FriendChallenge } from '../friend'
import { checkNickname } from '../nickname'
import { pokedex } from '../pokedex'
import { sharedScoreSearch } from '../sharedScore'
import { randomSeed, type BattleParams } from '../render/params'
import { terrainForSeed } from '../render/terrain'
import { costOf, MAX_COPIES, MAX_TEAM_SIZE, TEAM_BUDGET, teamCost } from '../simulation/cost'
import {
  parseHorde,
  selectorOfCounts,
  selectTeam,
  TEAM_SELECTORS,
  teamTitle,
  toFighterSetup,
} from '../simulation/teams'
import { slideSegmented } from './segmented'
import { showToast } from './toast'
import { createCatalogue, searchNameOf, type CatalogueEntry } from './catalogue'
import { LOCALE, nameOf, TEXT } from './i18n'
import { fetchRanking, renderRanking, savedNickname, saveNickname } from './ranking'
import { shareLink, siteUrl } from './share'
import { track } from './track'
import { readStored, STORAGE_KEYS, writeStored } from './storage'

const LEVELS = [800, 1000, 1250]
type Mode = 'daily' | 'training' | 'friend'
const DEFAULT_CHALLENGE = { mode: 'daily' as Mode, horde: 'gen1', level: 1000 }

interface ComposerHandlers {
  spriteOf: (speciesId: number) => HTMLElement
  onFight: (params: BattleParams) => void
  onSpectate: () => void
}

const hordeSelector = (horde: string, level: number) => `horde:${horde}:${level}`
const today = () => dayOf(new Date())

/** What the end of a challenge says, and what to share after it. */
export interface ChallengeResult {
  /** `replay`: a past day's battle, replayed from the ranking, which counts for nothing. */
  mode: Mode | 'replay'
  message: string | null
  /** What a share sends; a daily win adds its rank once the ranking has it. */
  share: { text: (ranked: Ranked | null) => string; url: string } | null
  /** Today's daily horde beaten: the score can go to the ranking. */
  publishable: { day: string; team: string } | null
}

/** `ids:25*3,6` back into how many of each Pokémon; anything malformed gives an empty team. */
function parseTeam(selector: string | undefined) {
  const team = new Map<number, number>()
  const ids = /^ids:([\d,*]+)$/.exec(selector ?? '')?.[1]
  for (const entry of ids?.split(',') ?? []) {
    const [id, count = 1] = entry.split('*').map(Number)
    if (pokedex.pokemon[id! - 1] && Number.isInteger(count) && count > 0) team.set(id!, (team.get(id!) ?? 0) + count)
  }
  return team
}

/** The home screen of the game: pick a horde to beat, then spend the budget on any Pokémon, as many times as wished. */
export function createComposer(section: HTMLElement, { spriteOf, onFight, onSpectate }: ComposerHandlers) {
  const query = <Element extends HTMLElement>(selector: string) => section.querySelector<Element>(selector)!
  const hordeSelect = query<HTMLSelectElement>('select[name="horde"]')
  const levelButtons = [...section.querySelectorAll<HTMLButtonElement>('[data-level]')]
  const rankingButtons = [...section.querySelectorAll<HTMLButtonElement>('[data-ranking]')]
  let rankingDay: 'today' | 'yesterday' = 'today'
  const fightButton = query<HTMLButtonElement>('[data-action="fight"]')

  const entries: CatalogueEntry[] = pokedex.pokemon.map((species) => ({
    species,
    cost: costOf(toFighterSetup(species, pokedex)),
    searchName: searchNameOf(species),
  }))
  const entryOf = (id: number) => entries[id - 1]!

  let team = parseTeam(readStored<string | undefined>(STORAGE_KEYS.team, undefined))
  let challenge = { ...DEFAULT_CHALLENGE, ...readStored<Partial<typeof DEFAULT_CHALLENGE>>(STORAGE_KEYS.challenge, {}) }
  const wins = new Set(readStored<string[]>(STORAGE_KEYS.wins, []))
  let dailyRecord = readStored<DailyRecord>(STORAGE_KEYS.daily, EMPTY_DAILY_RECORD)
  let friendChallenge = readStored<FriendChallenge | null>(STORAGE_KEYS.friend, null)
  if (challenge.mode === 'friend' && !friendChallenge) challenge = { ...challenge, mode: 'daily' }
  const challengerInput = query<HTMLInputElement>('input[name="challenger"]')
  const challengeStatus = query('[data-role="challenge-status"]')
  const catalogue = createCatalogue(query('.catalog'), {
    entries,
    spriteOf,
    // No edge in battle for the Pokémon caught on PokéDate, which the daily ranking could not check.
    collection: new Set(readStored<number[]>(STORAGE_KEYS.collection, [])),
    onPick(id) {
      if ((team.get(id) ?? 0) >= MAX_COPIES) return
      team.set(id, (team.get(id) ?? 0) + 1)
      saveTeam()
      renderTeam()
    },
  })

  const teamSize = () => [...team.values()].reduce((total, count) => total + count, 0)
  const spent = () => [...team].reduce((total, [id, count]) => total + entryOf(id).cost * count, 0)

  /** The horde and seed to fight: today's challenge, or the chosen training horde with a fresh seed. */
  function opponent(): { horde: string; seed: number; opponentName: string | null } {
    if (challenge.mode === 'training')
      return { horde: hordeSelector(challenge.horde, challenge.level), seed: randomSeed(), opponentName: null }
    if (challenge.mode === 'friend' && friendChallenge)
      return { horde: friendChallenge.team, seed: friendChallenge.seed, opponentName: friendChallenge.name }
    const { horde, seed } = dailyChallenge(today())
    return { horde, seed, opponentName: null }
  }

  function renderFriend() {
    if (!friendChallenge) return
    const { name, size, points } = friendChallenge
    query('[data-role="friend-title"]').textContent = TEXT.friendTeam(name)
    query('[data-role="friend-status"]').textContent = TEXT.friendStatus(size, points)
  }

  function renderDaily() {
    const day = today()
    const { horde } = dailyChallenge(day)
    query('[data-role="daily-horde"]').replaceChildren(
      ...selectTeam(pokedex, horde).fighters.map(({ species }) => spriteOf(species.id)),
    )
    const best = dailyRecord.bestByDay[day]
    const streak = currentStreak(dailyRecord, day)
    // The date first, which brings players back every day; the opponent comes second.
    query('[data-role="daily-title"]').textContent = TEXT.dailyEyebrow(day)
    query('[data-role="daily-versus"]').textContent = TEXT.dailyVersus(
      teamTitle(horde, LOCALE),
      selectTeam(pokedex, horde).fighters.length,
    )
    renderCountdown()
    // The rule is told until the player has played a daily challenge; then only their record and streak remain.
    const hasPlayedDaily = Object.keys(dailyRecord.bestByDay).length > 0
    const goal = best !== undefined ? TEXT.dailyBest(best) : hasPlayedDaily ? '' : TEXT.dailyGoal
    const status = [goal, streak > 0 ? `🔥 ${TEXT.days(streak)}` : ''].filter(Boolean).join(' · ')
    const statusLine = query('[data-role="daily-status"]')
    statusLine.textContent = status
    statusLine.hidden = status === ''
    void renderRankingOf(rankingDay === 'today' ? day : previousDay(day))
  }

  // Answers may arrive out of order when the tabs are switched quickly: only the last request is drawn.
  let rankingRequest = 0
  async function renderRankingOf(day: string) {
    for (const button of rankingButtons) button.ariaPressed = String(button.dataset.ranking === rankingDay)
    slideSegmented(rankingButtons[0]!.parentElement!)
    const request = ++rankingRequest
    query('[data-role="ranking-summary"]').textContent = TEXT.page.loadingShort
    const ranking = await fetchRanking(day)
    if (request !== rankingRequest) return
    const { horde, seed } = dailyChallenge(day)
    renderRanking(
      query('[data-role="ranking-list"]'),
      query('[data-role="ranking-summary"]'),
      ranking,
      day === today(),
      (replayedTeam) =>
        onFight({
          teams: [replayedTeam, horde],
          seed,
          terrain: terrainForSeed(seed),
          sameSize: false,
          opponentName: null,
        }),
    )
  }

  // Time left before the next challenge, ticking each minute; at midnight the lobby moves to the new one.
  let shownDay = today()
  function renderCountdown() {
    query('[data-role="countdown"]').textContent = TEXT.nextChallenge(secondsUntilNextDay(new Date()))
  }
  setInterval(() => {
    if (section.hidden || section.dataset.screen !== 'lobby') return
    if (today() !== shownDay) {
      shownDay = today()
      renderLobby()
    } else renderCountdown()
  }, 30_000)

  /** The lobby: today's challenge, and a friend's when a link brought one. */
  function renderLobby() {
    renderDaily()
    query('[data-role="friend"]').hidden = !friendChallenge
    renderFriend()
  }

  /** The opponent of the team being built, in the builder's first step. */
  function renderChallenge() {
    query('[data-role="training"]').hidden = challenge.mode !== 'training'
    // The label says which mode, the title who the opponent is.
    const [mode, name] =
      challenge.mode === 'training'
        ? [TEXT.page.training, teamTitle(challenge.horde, LOCALE)]
        : challenge.mode === 'friend' && friendChallenge
          ? [TEXT.page.friendMode, TEXT.friendTeam(friendChallenge.name)]
          : [TEXT.page.daily, teamTitle(dailyChallenge(today()).horde, LOCALE)]
    query('[data-role="opponent-mode"]').textContent = mode
    query('[data-role="opponent-name"]').textContent = name
    // In training the opponent's menu already names it: no title repeats it.
    query('[data-role="opponent-name"]').hidden = challenge.mode === 'training'
    hordeSelect.replaceChildren(
      ...TEAM_SELECTORS.map((selector) => {
        const beaten = wins.has(hordeSelector(selector, challenge.level))
        return new Option(`${teamTitle(selector, LOCALE)}${beaten ? ' ✓' : ''}`, selector)
      }),
    )
    hordeSelect.value = challenge.horde
    for (const button of levelButtons) button.ariaPressed = String(Number(button.dataset.level) === challenge.level)
    slideSegmented(levelButtons[0]!.parentElement!)
    const horde = selectTeam(pokedex, opponent().horde).fighters
    const beaten = challenge.mode === 'training' && wins.has(hordeSelector(challenge.horde, challenge.level))
    query('[data-role="horde-summary"]').textContent = TEXT.hordeSummary(horde.length, teamCost(horde), beaten)
    query('[data-role="horde"]').replaceChildren(...horde.map(({ species }) => spriteOf(species.id)))
    // The horde's own types show in its sprites: only what beats it is suggested, as filters of the catalogue.
    catalogue.setSuggestedTypes(analyseHorde(horde).targets)
  }

  // A big team folds into one row, to keep the catalogue within reach: its last place says how many more there are,
  // and a tap shows them all.
  const teamElement = query('[data-role="team"]')
  const teamToggle = Object.assign(document.createElement('button'), { type: 'button', className: 'chip team-more' })
  let isTeamExpanded = false
  function renderTeamToggle() {
    teamToggle.remove()
    const chips = [...teamElement.querySelectorAll<HTMLElement>('.chip')]
    for (const chip of chips) chip.hidden = false
    const firstRowTop = chips[0]?.offsetTop
    const wrapsAt = chips.findIndex((chip) => chip.offsetTop > firstRowTop!)
    // A wide screen has room for the whole team: it never folds there.
    if (wrapsAt === -1 || section.closest<HTMLElement>('.stage')?.dataset.orientation === 'landscape') return
    if (isTeamExpanded) {
      teamToggle.textContent = '−'
      teamToggle.ariaLabel = TEXT.showLessTeam
    } else {
      // The toggle takes the last place of the first row.
      const hidden = chips.slice(wrapsAt - 1)
      for (const chip of hidden) chip.hidden = true
      const hiddenCount = hidden.reduce((total, chip) => total + (team.get(Number(chip.dataset.id)) ?? 0), 0)
      teamToggle.textContent = `+${hiddenCount}`
      teamToggle.ariaLabel = TEXT.showWholeTeam(teamSize())
    }
    teamElement.append(teamToggle)
  }
  window.addEventListener('resize', () => renderTeamToggle())
  teamToggle.addEventListener('click', (event) => {
    event.stopPropagation()
    isTeamExpanded = !isTeamExpanded
    renderTeamToggle()
  })

  function renderTeam() {
    const used = spent()
    const size = teamSize()
    query<HTMLElement>('.budget-fill').style.width = `${Math.min(100, (100 * used) / TEAM_BUDGET)}%`
    // A team saved before the prices changed can cost more than the budget: it cannot fight until trimmed.
    const overBudget = used > TEAM_BUDGET
    // A team saved before the three-copies rule may hold more: it cannot fight until trimmed either.
    const tooManyCopies = Math.max(0, ...team.values()) > MAX_COPIES
    query('[data-role="budget-summary"]').textContent = overBudget
      ? TEXT.overBudget(used)
      : tooManyCopies
        ? TEXT.tooManyCopies
        : TEXT.budgetSummary(used, size, size >= MAX_TEAM_SIZE)
    query('[data-role="budget-summary"]').classList.toggle('over-budget', overBudget || tooManyCopies)
    query('[data-role="team"]').replaceChildren(
      ...[...team]
        .toSorted(([a], [b]) => a - b)
        .map(([id, count]) => {
          const chip = document.createElement('button')
          chip.type = 'button'
          chip.className = 'chip'
          chip.dataset.id = String(id)
          chip.title = TEXT.remove(nameOf(entryOf(id).species))
          chip.append(spriteOf(id))
          if (count > 1)
            chip.append(
              Object.assign(document.createElement('span'), { className: 'chip-count', textContent: `×${count}` }),
            )
          return chip
        }),
    )
    query('[data-role="team-hint"]').hidden = size > 0
    renderTeamToggle()
    fightButton.disabled = size === 0 || overBudget || tooManyCopies
    catalogue.setLimits(TEAM_BUDGET - used, size >= MAX_TEAM_SIZE)
    catalogue.setPicked(team)
  }

  function saveTeam() {
    writeStored(STORAGE_KEYS.team, team.size > 0 ? selectorOfCounts(team) : undefined)
  }

  query('[data-role="team"]').addEventListener('click', (event) => {
    const chip = (event.target as Element).closest<HTMLButtonElement>('.chip')
    if (!chip) return
    const id = Number(chip.dataset.id)
    const count = (team.get(id) ?? 0) - 1
    if (count > 0) team.set(id, count)
    else team.delete(id)
    saveTeam()
    renderTeam()
  })
  query('[data-action="fill"]').addEventListener('click', () => {
    const prices = entries.map(({ species, cost }) => ({ id: species.id, cost }))
    team = fillAtRandom(team, prices, TEAM_BUDGET - spent(), MAX_TEAM_SIZE - teamSize(), Math.random)
    saveTeam()
    renderTeam()
  })
  query('[data-action="clear"]').addEventListener('click', () => {
    team = new Map()
    saveTeam()
    renderTeam()
  })

  function setChallenge(next: typeof challenge) {
    challenge = next
    writeStored(STORAGE_KEYS.challenge, challenge)
    renderChallenge()
  }
  hordeSelect.addEventListener('change', () => setChallenge({ ...challenge, horde: hordeSelect.value }))
  for (const button of levelButtons)
    button.addEventListener('click', () => setChallenge({ ...challenge, level: Number(button.dataset.level) }))
  for (const button of rankingButtons)
    button.addEventListener('click', () => {
      rankingDay = button.dataset.ranking as typeof rankingDay
      renderDaily()
    })
  // The lobby leads to the builder: its big buttons pick the opponent, the arrow goes back.
  function showScreen(screen: 'lobby' | 'builder') {
    section.dataset.screen = screen
    section.scrollTop = 0
    if (screen === 'lobby') renderLobby()
    else renderTeamToggle()
  }
  for (const button of section.querySelectorAll<HTMLButtonElement>('[data-open]'))
    button.addEventListener('click', () => {
      setChallenge({ ...challenge, mode: button.dataset.open as Mode })
      showScreen('builder')
    })
  query('[data-action="lobby"]').addEventListener('click', () => showScreen('lobby'))
  // From the lobby, « Challenge a friend » leads to the builder and points at its button.
  query('[data-action="challenge-how"]').addEventListener('click', () => {
    showScreen('builder')
    const button = query('[data-action="challenge"]')
    button.classList.remove('is-pointed')
    void button.offsetWidth
    button.classList.add('is-pointed')
  })

  fightButton.addEventListener('click', () => {
    if (team.size === 0) return
    const { horde, seed, opponentName } = opponent()
    onFight({
      teams: [selectorOfCounts(team), horde],
      seed,
      terrain: terrainForSeed(seed),
      sameSize: false,
      opponentName,
    })
  })

  /** A link to send: the team as it stands, under the player's nickname, with a fresh seed for both players. */
  function challengeOf(name: string) {
    const url = siteUrl(friendChallengeSearch({ team: selectorOfCounts(team), name, seed: randomSeed() }))
    return { text: TEXT.challengeText(name, teamSize(), spent()), url }
  }

  function showChallengeStatus(message: string) {
    challengeStatus.textContent = message
    challengeStatus.hidden = false
  }

  // The nickname field only shows when there is none yet, or to correct a refused one.
  challengerInput.value = savedNickname() ?? ''
  async function challengeFriend() {
    if (team.size === 0) return showToast(TEXT.composeFirst)
    const typed = !challengerInput.hidden
    const nickname = checkNickname(typed ? challengerInput.value : savedNickname())
    if (!nickname.ok) {
      challengerInput.hidden = false
      challengerInput.focus()
      if (typed) showChallengeStatus(TEXT.nicknameErrors[nickname.error])
      return
    }
    saveNickname(nickname.nickname)
    const { text, url } = challengeOf(nickname.nickname)
    const outcome = await shareLink(text, url)
    if (outcome === 'cancelled') return
    if (outcome !== 'failed') track('share-challenge')
    challengeStatus.hidden = true
    showToast(
      outcome === 'copied' ? TEXT.challengeCopied : outcome === 'shared' ? TEXT.challengeSent : TEXT.shareFailed,
    )
  }
  query('[data-action="challenge"]').addEventListener('click', () => void challengeFriend())
  challengerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') void challengeFriend()
  })
  query('[data-action="spectate"]').addEventListener('click', onSpectate)

  // The way to the PokéDate Pokédex only shows until its Pokémon have arrived.
  function renderCollectionImport(caught: number) {
    query('[data-role="collection-import"]').hidden = caught > 0
  }
  renderCollectionImport(readStored<number[]>(STORAGE_KEYS.collection, []).length)

  /** One of each of these Pokémon, the cheapest first, as far as the budget and the team size go; says how many. */
  function addOneOfEach(ids: number[]) {
    let added = 0
    for (const id of [...ids].toSorted((a, b) => entryOf(a).cost - entryOf(b).cost || a - b)) {
      const full = teamSize() >= MAX_TEAM_SIZE || (team.get(id) ?? 0) >= MAX_COPIES
      if (spent() + entryOf(id).cost > TEAM_BUDGET || full) continue
      team.set(id, (team.get(id) ?? 0) + 1)
      added++
    }
    saveTeam()
    renderTeam()
    return added
  }

  return {
    /** Reopens on the battle just fought, or on the last team and horde this browser remembers. */
    /**
     * Back from a challenge, the builder reopens on the team just fought, to improve it; otherwise the lobby shows,
     * or the builder when `screen` asks for it.
     */
    open(current: BattleParams | null, screen?: 'lobby' | 'builder') {
      const horde = parseHorde(current?.teams[1] ?? '')
      if (current?.opponentName && friendChallenge) challenge = { ...challenge, mode: 'friend' }
      else if (horde && dailyDayOf(current!.teams[1])) challenge = { ...challenge, mode: 'daily' }
      else if (horde && TEAM_SELECTORS.includes(horde.pool) && LEVELS.includes(horde.value))
        challenge = { mode: 'training', horde: horde.pool, level: horde.value }
      // Another player's team, replayed from the ranking, never replaces the player's own.
      const fought = parseTeam(current?.teams[0])
      if ((horde || current?.opponentName) && fought.size > 0 && !(current && isReplay(current))) team = fought
      challengeStatus.hidden = true
      query('[data-role="team-notice"]').hidden = true
      renderChallenge()
      catalogue.render()
      renderTeam()
      section.hidden = false
      // Only a shown team can tell whether it overflows its row.
      showScreen(screen ?? (current && isChallenge(current) && !isReplay(current) ? 'builder' : 'lobby'))
    },
    close: () => (section.hidden = true),
    /**
     * Adds the Pokémon of a link from another site (`?equipe=ids:25`, from PokéDate) to the team, as far as the budget
     * goes, and says so: the visitor arrives with their Pokémon already enrolled.
     */
    welcome(selector: string) {
      const added: string[] = []
      for (const [id, count] of parseTeam(selector)) {
        for (let copy = 0; copy < count; copy++) {
          const full = teamSize() >= MAX_TEAM_SIZE || (team.get(id) ?? 0) >= MAX_COPIES
          if (spent() + entryOf(id).cost > TEAM_BUDGET || full) break
          team.set(id, (team.get(id) ?? 0) + 1)
          if (!added.includes(nameOf(entryOf(id).species))) added.push(nameOf(entryOf(id).species))
        }
      }
      if (added.length === 0) return
      saveTeam()
      renderTeam()
      const notice = query('[data-role="team-notice"]')
      notice.textContent = TEXT.welcomed(added)
      notice.hidden = false
    },
    /** Keeps the Pokémon caught on PokéDate, received by link, and says how to find them. */
    importCollection(ids: number[]) {
      writeStored(STORAGE_KEYS.collection, ids)
      renderCollectionImport(ids.length)
      catalogue.setCollection(new Set(ids), { showOnly: true })
      const notice = query('[data-role="team-notice"]')
      notice.replaceChildren(ids.length === 0 ? TEXT.noCollection : TEXT.collection(ids.length))
      if (ids.length > 0) {
        const add = Object.assign(document.createElement('button'), {
          type: 'button',
          className: 'primary',
          textContent: TEXT.addCollection,
        })
        add.addEventListener('click', () => {
          notice.replaceChildren(TEXT.collectionAdded(addOneOfEach(ids)))
          catalogue.showAll()
        })
        notice.append(add)
      }
      notice.hidden = false
      notice.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
    /** Opens on a friend's team, received by link, to beat with the player's own. */
    openFriendChallenge(received: FriendChallenge) {
      friendChallenge = received
      writeStored(STORAGE_KEYS.friend, received)
      setChallenge({ ...challenge, mode: 'friend' })
      this.open(null, 'builder')
    },
    /** Records the end of a challenge: a tick on a beaten training horde, the score and streak of the daily one. */
    /** `survivors`: whether each of the player's Pokémon is still standing, for the daily share. */
    finish(params: BattleParams, won: boolean, survivors: boolean[]): ChallengeResult {
      const nothing = { message: null, share: null, publishable: null }
      if (params.opponentName) {
        // Won or lost, the challenge goes back to the friend with the team just fought.
        const name = savedNickname() ?? TEXT.aFriend
        const url = siteUrl(friendChallengeSearch({ team: params.teams[0], name, seed: randomSeed() }))
        if (won)
          return {
            ...nothing,
            mode: 'friend',
            message: TEXT.friendWon(params.opponentName),
            share: { text: () => TEXT.challengeBackText(name), url },
          }
        const fighters = selectTeam(pokedex, params.teams[0]).fighters
        return {
          ...nothing,
          mode: 'friend',
          message: TEXT.friendLost(params.opponentName),
          share: { text: () => TEXT.challengeText(name, fighters.length, teamCost(fighters)), url },
        }
      }
      const day = dailyDayOf(params.teams[1])
      if (!day) {
        if (won) {
          wins.add(params.teams[1])
          writeStored(STORAGE_KEYS.wins, [...wins])
        }
        return { ...nothing, mode: 'training' }
      }
      // A past day's battle, or today's horde fought with another seed than the challenge's, counts for nothing.
      if (isReplay(params)) return { ...nothing, mode: 'replay' }
      if (!won) return { ...nothing, mode: 'daily', message: TEXT.dailyLost }
      const points = teamCost(selectTeam(pokedex, params.teams[0]).fighters)
      // A team over budget (saved before the prices changed) wins nothing.
      if (points > TEAM_BUDGET) return { ...nothing, mode: 'replay' }
      dailyRecord = recordDailyWin(dailyRecord, day, points)
      writeStored(STORAGE_KEYS.daily, dailyRecord)
      const best = dailyRecord.bestByDay[day]!
      const streak = currentStreak(dailyRecord, day)
      return {
        mode: 'daily',
        message: TEXT.dailyWon(points, best < points ? best : null, streak),
        share: {
          text: (ranked) => TEXT.dailyShare(day, points, survivorGrid(survivors), streak, ranked).join('\n'),
          url: siteUrl(sharedScoreSearch({ day, points })),
        },
        publishable: { day, team: params.teams[0] },
      }
    },
  }
}

/**
 * A daily horde from another day, or today's fought with another seed than the challenge's: a battle replayed from
 * the ranking, which counts for nothing.
 */
export function isReplay({ teams, seed }: BattleParams) {
  const day = dailyDayOf(teams[1])
  return day !== null && (day !== dayOf(new Date()) || seed !== dailyChallenge(day).seed)
}

/** A battle the composer set up: against a horde, or against a friend's team. */
export const isChallenge = (params: BattleParams | null) =>
  params !== null && (params.teams[1].startsWith('horde:') || params.opponentName !== null)
