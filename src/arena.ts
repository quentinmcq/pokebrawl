// PixiJS otherwise compiles some of its code with `new Function`, which the Content-Security-Policy forbids.
import 'pixi.js/unsafe-eval'
import { Application, Assets, type Spritesheet } from 'pixi.js'
import { COLORS, type Layout } from './render/layout'
import type { BattleParams } from './render/params'
import { createScene } from './render/scene'

/**
 * The PixiJS canvas where battles are drawn. It loads apart from the home screen, which is plain HTML: a visitor
 * coming from a search sees the daily challenge without first downloading and starting the renderer.
 */
export async function createArena(initialLayout: Layout, softwareRendering: boolean) {
  const spritesheet = await Assets.load<Spritesheet>(`${import.meta.env.BASE_URL}sprites.json`)
  const app = new Application()
  await app.init({
    width: initialLayout.width,
    height: initialLayout.height,
    background: COLORS.background,
    antialias: !softwareRendering,
    resolution: softwareRendering ? 0.5 : 1,
    // The home screen covers the arena: nothing is drawn until a battle or the spectator menu asks for it.
    autoStart: false,
  })

  return {
    canvas: app.canvas,
    resize: (layout: Layout) => app.renderer.resize(layout.width, layout.height),
    showScene(params: BattleParams, layout: Layout, onEvents: Parameters<typeof createScene>[3]) {
      const scene = createScene(params, spritesheet, layout, onEvents)
      app.stage.addChild(scene.view)
      return scene
    },
    start: () => app.ticker.start(),
    stop: () => app.ticker.stop(),
    onTick: (advance: (milliseconds: number) => void) => app.ticker.add((ticker) => advance(ticker.deltaMS)),
  }
}

export type Arena = Awaited<ReturnType<typeof createArena>>
