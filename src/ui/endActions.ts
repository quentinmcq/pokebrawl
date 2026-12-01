import type { Achievement } from '../achievements'
import { randomNickname } from '../nickname'
import { pokedex } from '../pokedex'
import { battleReport } from '../report'
import { buildTeams, type BattleParams } from '../render/params'
import { teamCost } from '../simulation/cost'
import type { createAchievements } from './achievementsView'
import type { ChallengeResult } from './composer'
import type { Ranked } from '../messages'
import { LOCALE, nameOf, TEXT } from './i18n'
import { isNicknameGenerated, savedNickname, saveNickname, submitScore } from './ranking'
import { canRemind, isReminded, turnReminderOff, turnReminderOn, writeReminderMessage } from './reminder'
import { shareLink } from './share'
import { readStored, STORAGE_KEYS } from './storage'
import { showToast } from './toast'
import { track } from './track'

interface EndActionsHandlers {
  onEdit: () => void
  onRematch: () => void
}

const WIN_EVENTS = {
  daily: 'win-daily',
  training: 'win-training',
  friend: 'win-friend',
} as const

/**
 * What follows a challenge, in HTML over the arena: why the battle went that way, the result, the achievements it
 * earned, the daily score sent to the ranking, and the buttons to improve the team, play again or share.
 */
export function createEndActions(
  panel: HTMLElement,
  achievements: ReturnType<typeof createAchievements>,
  { onEdit, onRematch }: EndActionsHandlers,
) {
  const query = <Element extends HTMLElement>(selector: string) => panel.querySelector<Element>(selector)!
  const shareButton = query<HTMLButtonElement>('[data-action="share"]')
  const editButton = query<HTMLButtonElement>('[data-action="edit"]')
  const resultLine = query('[data-role="result"]')
  const reportList = query('[data-role="report"]')
  const unlockedLine = query('[data-role="unlocked"]')
  const publishForm = query<HTMLFormElement>('[data-role="publish"]')
  const publishError = query('[data-role="publish-error"]')
  const publishSubmit = query<HTMLButtonElement>('.publish [type="submit"]')
  const nicknameInput = query<HTMLInputElement>('input[name="nickname"]')
  const rankedAs = query('[data-role="ranked-as"]')
  const rankedName = query('[data-role="ranked-name"]')
  const reminderLine = query('[data-role="reminder"]')
  const reminderButton = query<HTMLButtonElement>('[data-action="reminder"]')
  let result: ChallengeResult | null = null
  let ranked: Ranked | null = null
  let shownUnlocked: Achievement[] = []

  function showUnlocked(earned: Achievement[]) {
    shownUnlocked = earned
    unlockedLine.hidden = earned.length === 0
    unlockedLine.textContent = TEXT.unlocked(earned.map(({ title }) => title[LOCALE]))
  }

  // Sends today's win to the ranking, and adds the rank to the result line. A player with no nickname yet gets one
  // drawn for them, so that every win shows in the ranking; they can change it right below.
  async function publish(name: string, { generated = false } = {}) {
    const publishable = result?.publishable
    if (!publishable) return
    publishError.hidden = true
    const outcome = await submitScore(publishable.day, name, publishable.team)
    if ('error' in outcome) {
      publishError.textContent = outcome.error ?? ''
      publishError.hidden = false
      publishForm.hidden = false
      nicknameInput.value = name
      return
    }
    saveNickname(name, { generated: generated || (name === savedNickname() && isNicknameGenerated()) })
    track('publish')
    publishForm.hidden = true
    rankedName.textContent = TEXT.rankedAs(name)
    rankedAs.hidden = !isNicknameGenerated()
    const { you, total } = outcome.ranking
    if (you) {
      ranked = { rank: you.rank, total }
      resultLine.textContent = TEXT.rankLine(result?.message ?? '', you.rank, total)
      showUnlocked([...shownUnlocked, ...achievements.recordRank(you.rank)])
    }
  }

  function publishUnderSavedOrNewNickname() {
    const saved = savedNickname()
    if (saved) void publish(saved)
    else void publish(randomNickname(pokedex.pokemon.map(nameOf), Math.random), { generated: true })
  }

  function openRename() {
    rankedAs.hidden = true
    publishForm.hidden = false
    publishSubmit.textContent = TEXT.saveNickname
    nicknameInput.value = savedNickname() ?? ''
    nicknameInput.focus()
    nicknameInput.select()
  }

  // Only the player's own team counts: today's daily horde, a training horde or a friend, never a replayed battle.
  function recordAchievements(params: BattleParams, mode: ChallengeResult['mode']) {
    if (mode === 'replay') return []
    const fighters = buildTeams(params)[0].fighters
    const win = {
      speciesIds: fighters.map(({ species }) => species.id),
      points: teamCost(fighters),
      collection: readStored<number[]>(STORAGE_KEYS.collection, []),
    }
    return mode === 'friend' ? achievements.recordFriendWin(win) : achievements.recordWin(win)
  }

  // Offered after each daily challenge, won or lost: the next one is tomorrow, and nearly every player never came back.
  async function showReminder(won: boolean) {
    reminderLine.hidden = true
    if (!canRemind() || Notification.permission === 'denied') return
    const reminded = await isReminded()
    if (reminded && won) void writeReminderMessage()
    reminderButton.ariaPressed = String(reminded)
    reminderButton.textContent = reminded ? TEXT.stopReminder : TEXT.remindMe
    reminderLine.hidden = false
  }

  async function toggleReminder() {
    reminderButton.disabled = true
    if (reminderButton.ariaPressed === 'true') {
      await turnReminderOff()
      showToast(TEXT.reminderOff)
    } else {
      const outcome = await turnReminderOn()
      showToast(outcome === 'on' ? TEXT.reminderOn : outcome === 'blocked' ? TEXT.reminderBlocked : TEXT.reminderFailed)
    }
    reminderButton.disabled = false
    await showReminder(false)
  }

  async function shareResult() {
    if (!result?.share) return
    const friend = result.mode === 'friend'
    const outcome = await shareLink(result.share.text(ranked), result.share.url)
    if (outcome === 'shared' || outcome === 'copied') track(friend ? 'share-back' : 'share-daily')
    if (outcome === 'copied') showToast(friend ? TEXT.linkCopied : TEXT.resultCopied)
  }

  publishForm.addEventListener('submit', (event) => {
    event.preventDefault()
    void publish(nicknameInput.value)
  })
  query('[data-action="rename"]').addEventListener('click', openRename)
  shareButton.addEventListener('click', () => void shareResult())
  reminderButton.addEventListener('click', () => void toggleReminder())
  editButton.addEventListener('click', onEdit)
  query('[data-action="rematch"]').addEventListener('click', onRematch)

  /** Fills the panel for a challenge just over; showing it is up to the caller. */
  function fill(params: BattleParams, finished: ChallengeResult, won: boolean) {
    result = finished
    ranked = null
    const { mode, message, share, publishable } = finished
    showUnlocked(won ? recordAchievements(params, mode) : [])
    if (won && mode !== 'replay') track(WIN_EVENTS[mode])
    resultLine.textContent = message
    resultLine.hidden = message === null
    publishError.hidden = true
    publishForm.hidden = true
    publishSubmit.textContent = TEXT.page.publish
    rankedAs.hidden = true
    if (publishable) publishUnderSavedOrNewNickname()
    reminderLine.hidden = true
    if (mode === 'daily') void showReminder(won)
    const report = battleReport({ teams: buildTeams(params), seed: params.seed }, LOCALE)
    reportList.replaceChildren(
      ...report.map((line) => Object.assign(document.createElement('li'), { textContent: line })),
    )
    reportList.hidden = report.length === 0
    shareButton.hidden = share === null
    shareButton.textContent = mode === 'friend' ? TEXT.sendBack(params.opponentName ?? TEXT.aFriend) : TEXT.shareResult
    // A win to share comes first and stands out: it is what brings new players. After a lost challenge, improving the
    // team comes first.
    const shareFirst = share !== null && won
    shareButton.classList.toggle('primary', shareFirst)
    shareButton.classList.toggle('secondary', !shareFirst)
    editButton.classList.toggle('primary', !shareFirst)
    editButton.classList.toggle('secondary', shareFirst)
    if (shareFirst) shareButton.parentElement!.prepend(shareButton)
    else shareButton.parentElement!.append(shareButton)
    // Only a training horde gets a new seed: the daily seed and a friend's are fixed, the same team would replay the
    // same battle.
    query('[data-action="rematch"]').hidden = mode !== 'training'
    // After another player's battle, the way back leads home, not to « my team ».
    editButton.textContent = mode === 'replay' ? TEXT.backHome : TEXT.page.editTeam
  }

  return { fill }
}
