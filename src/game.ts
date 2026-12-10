import { Sfx } from './audio'
import {
  CELLS,
  COLS,
  DIRS,
  DIR_LIST,
  HEIGHT,
  OPPOSITE,
  ROWS,
  TILE,
  WIDTH,
  canEnter,
  createMaze,
  type Dir,
  type Maze,
  type Tile,
} from './maze'

type Phase = 'title' | 'ready' | 'playing' | 'dying' | 'levelclear' | 'gameover'
type Mode = 'scatter' | 'chase' | 'frightened'
type Personality = 'Hunter' | 'Shadow' | 'Sly' | 'Patrol'

interface Actor {
  r: number
  c: number
  nr: number
  nc: number
  t: number
  px: number
  py: number
  dir: Dir
  moving: boolean
}
interface Player extends Actor {
  want: Dir
}
interface Chaser extends Actor {
  personality: Personality
  color: string
  eye: string
  corner: number
  eaten: boolean
  inPen: boolean
}

const TAU = Math.PI * 2
const CORNERS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [1, ROWS - 2],
  [ROWS - 2, COLS - 2],
  [ROWS - 2, 1],
]
const SCHEDULE: ReadonlyArray<{ mode: Mode; seconds: number }> = [
  { mode: 'scatter', seconds: 7 },
  { mode: 'chase', seconds: 20 },
]
const DIR_ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }
const HUE: Record<Personality, { body: string; eye: string }> = {
  Hunter: { body: '#ff6b6b', eye: '#7a1020' },
  Shadow: { body: '#a78bfa', eye: '#3b1d7a' },
  Sly: { body: '#2dd4bf', eye: '#0a5c55' },
  Patrol: { body: '#fbbf24', eye: '#8a4b06' },
}

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id)
  if (!el) throw new Error(`#${id} missing`)
  return el as T
}

function makeActor(r: number, c: number, dir: Dir = 'left'): Actor {
  return {
    r,
    c,
    nr: r,
    nc: c,
    t: 0,
    px: (c + 0.5) * TILE,
    py: (r + 0.5) * TILE,
    dir,
    moving: false,
  }
}

export class Game {
  private ctx: CanvasRenderingContext2D
  private sfx = new Sfx()
  private maze: Maze
  private pellets = new Uint8Array(CELLS)
  private dist = new Int16Array(CELLS)
  private queue = new Int16Array(CELLS)
  private player: Player = { ...makeActor(17, 9), want: 'left' }
  private chasers: Chaser[] = []

  private phase: Phase = 'title'
  private paused = false
  private mode: Mode = 'chase'
  private savedMode: Mode = 'chase'
  private savedTimer = 20
  private scheduleIndex = 1
  private modeTimer = 20
  private cornerTimer = 0
  private phaseTimer = 0
  private bannerTimer = 0
  private invuln = 0
  private fruitTimer = 0
  private fruitShown = 0
  private eaten = 0
  private chain = 0
  private score = 0
  private best = 0
  private lives = 3
  private level = 1
  private elapsed = 0
  private fps = 60
  private lastHud = { score: -1, best: -1, level: -1, lives: -1 }

  constructor() {
    const canvas = $<HTMLCanvasElement>('game')
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(WIDTH * dpr)
    canvas.height = Math.round(HEIGHT * dpr)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D unavailable')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    this.ctx = ctx

    this.maze = createMaze()
    this.best = Number(localStorage.getItem('mazemuncher-best') ?? 0) || 0
    this.sfx.enabled = localStorage.getItem('mazemuncher-muted') !== '1'
    this.resetBoard()
    $<HTMLElement>('stage').classList.add('menu')
    this.syncButtons()
    this.bindInput()
    this.fitStage()
    window.addEventListener('resize', () => this.fitStage())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && (this.phase === 'playing' || this.phase === 'ready')) this.setPaused(true)
    })
    this.exposeDebug()
  }

  /* ---------------- setup ---------------- */

  private resetBoard(): void {
    const tiles = this.maze.tiles
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t = tiles[r][c]
        this.pellets[r * COLS + c] = t === '.' ? 1 : t === 'o' ? 2 : 0
      }
    }
    this.resetActors()
    this.eaten = 0
    this.chain = 0
    this.fruitTimer = 0
    this.fruitShown = 0
    this.mode = 'chase'
    this.savedMode = 'chase'
    this.savedTimer = 20
    this.scheduleIndex = 1
    this.modeTimer = 20
    this.cornerTimer = 0
    this.invuln = 1.6
    this.updateHud()
  }

  private resetActors(): void {
    const spawn = this.maze.playerSpawn
    this.player = { ...makeActor(spawn.r, spawn.c), want: 'left' }
    this.chasers = this.maze.penSpawns.map((p, i) => {
      const personality = (['Hunter', 'Shadow', 'Sly', 'Patrol'] as Personality[])[i]
      return {
        ...makeActor(p.r, p.c, 'up'),
        personality,
        color: HUE[personality].body,
        eye: HUE[personality].eye,
        corner: i,
        eaten: false,
        inPen: true,
      }
    })
  }

  private fitStage(): void {
    const stage = $<HTMLElement>('stage')
    const scale = Math.min(1.1, (window.innerWidth - 20) / WIDTH, (window.innerHeight - 20) / (HEIGHT + 64))
    stage.style.transform = `scale(${Math.max(0.35, scale)})`
  }

  /* ---------------- flow ---------------- */

  private startGame(): void {
    this.sfx.unlock()
    this.sfx.click()
    this.score = 0
    this.lives = 3
    this.level = 1
    this.paused = false
    $<HTMLElement>('stage').classList.remove('menu')
    this.setScreen('screen-title', false)
    this.setScreen('screen-over', false)
    this.setScreen('screen-pause', false)
    this.resetBoard()
    this.phase = 'ready'
    this.phaseTimer = 1.4
    this.setBanner('READY!', 'Clear every pellet', 1.4)
    this.updateHud()
  }

  private levelClear(): void {
    if (this.phase !== 'playing') return
    const bonus = 200 * this.level
    this.score += bonus
    this.sfx.levelClear()
    this.phase = 'levelclear'
    this.phaseTimer = 2.4
    this.setBanner(`LEVEL ${this.level} CLEAR`, `Bonus +${bonus}`, 2.4)
    this.updateHud()
  }

  private nextLevel(): void {
    this.level++
    this.resetBoard()
    this.phase = 'ready'
    this.phaseTimer = 1.3
    this.setBanner(`LEVEL ${this.level}`, 'Chasers are faster now', 1.3)
  }

  private die(): void {
    if (this.phase !== 'playing') return
    this.lives--
    this.sfx.death()
    if (typeof navigator.vibrate === 'function') navigator.vibrate(140)
    this.phase = 'dying'
    this.phaseTimer = 1.25
    this.updateHud()
  }

  private afterDeath(): void {
    if (this.lives <= 0) {
      this.gameOver()
      return
    }
    this.resetActors()
    this.mode = 'chase'
    this.scheduleIndex = 1
    this.modeTimer = 20
    this.chain = 0
    this.invuln = 2
    this.phase = 'ready'
    this.phaseTimer = 1.1
    this.setBanner('READY!', `${this.lives} ${this.lives === 1 ? 'life' : 'lives'} left`, 1.1)
  }

  private gameOver(): void {
    this.phase = 'gameover'
    this.setBanner('', '', 0)
    if (this.score > this.best) {
      this.best = this.score
      localStorage.setItem('mazemuncher-best', String(this.best))
    }
    this.updateHud()
    $('final-score').textContent = String(this.score)
    $('final-level').textContent = String(this.level)
    $('final-best').textContent = String(this.best)
    this.setScreen('screen-over', true)
  }

  private addScore(points: number): void {
    this.score += points
    if (this.score > this.best) this.best = this.score
    this.updateHud()
  }

  /* ---------------- state machine ---------------- */

  private updateMode(dt: number): void {
    this.cornerTimer += dt
    if (this.cornerTimer >= 4) {
      this.cornerTimer -= 4
      for (const ch of this.chasers) ch.corner = (ch.corner + 1) % CORNERS.length
    }
    if (this.mode === 'frightened') {
      this.modeTimer -= dt
      if (this.modeTimer <= 0) {
        this.mode = this.savedMode
        this.modeTimer = this.savedTimer
        this.chain = 0
      }
      return
    }
    this.modeTimer -= dt
    if (this.modeTimer <= 0) {
      this.scheduleIndex = (this.scheduleIndex + 1) % SCHEDULE.length
      this.mode = SCHEDULE[this.scheduleIndex].mode
      this.modeTimer = SCHEDULE[this.scheduleIndex].seconds
    }
  }

  private frighten(): void {
    this.sfx.power()
    if (this.mode === 'frightened') {
      this.modeTimer = Math.max(this.modeTimer, 5)
      return
    }
    this.savedMode = this.mode
    this.savedTimer = this.modeTimer
    this.mode = 'frightened'
    this.modeTimer = Math.max(3, 7 - (this.level - 1) * 0.4)
    this.chain = 0
  }

  /* ---------------- movement ---------------- */

  private advance(
    a: Actor,
    dt: number,
    speed: number,
    ghost: boolean,
    choose: (a: Actor) => void,
    arrive: (a: Actor) => void,
  ): void {
    if (!a.moving) {
      choose(a)
      const [dr, dc] = DIRS[a.dir]
      if (canEnter(this.maze.tiles, a.r + dr, a.c + dc, ghost)) {
        a.nr = a.r + dr
        a.nc = a.c + dc
        a.moving = true
        a.t = 0
      }
    }
    if (a.moving) {
      a.t += speed * dt
      while (a.t >= 1) {
        a.t -= 1
        a.r = a.nr
        a.c = a.nc
        arrive(a)
        choose(a)
        const [dr, dc] = DIRS[a.dir]
        if (canEnter(this.maze.tiles, a.r + dr, a.c + dc, ghost)) {
          a.nr = a.r + dr
          a.nc = a.c + dc
        } else {
          a.moving = false
          a.t = 0
        }
      }
    }
    if (a.moving) {
      a.px = (a.c + (a.nc - a.c) * a.t + 0.5) * TILE
      a.py = (a.r + (a.nr - a.r) * a.t + 0.5) * TILE
    } else {
      a.px = (a.c + 0.5) * TILE
      a.py = (a.r + 0.5) * TILE
    }
  }

  private choosePlayer(a: Actor): void {
    const player = a as Player
    if (this.phase === 'title' && Math.random() < 0.18) {
      const opts = DIR_LIST.filter((d) => {
        const [dr, dc] = DIRS[d]
        return canEnter(this.maze.tiles, a.r + dr, a.c + dc, false)
      })
      if (opts.length) player.want = opts[Math.floor(Math.random() * opts.length)]
    }
    const [wr, wc] = DIRS[player.want]
    if (canEnter(this.maze.tiles, a.r + wr, a.c + wc, false)) {
      a.dir = player.want
      return
    }
    const [dr, dc] = DIRS[a.dir]
    if (!canEnter(this.maze.tiles, a.r + dr, a.c + dc, false)) a.dir = player.want
  }

  private onPlayerArrive(a: Actor): void {
    if (this.phase === 'title') return
    const i = a.r * COLS + a.c
    const p = this.pellets[i]
    if (p !== 0) {
      this.pellets[i] = 0
      this.eaten++
      this.addScore(p === 2 ? 50 : 10)
      if (p === 2) this.frighten()
      else this.sfx.pellet(this.eaten % 4 === 0)
      this.checkFruit()
    }
    const f = this.maze.fruitSpawn
    if (this.fruitTimer > 0 && a.r === f.r && a.c === f.c) {
      this.fruitTimer = 0
      const points = 100 * this.level
      this.addScore(points)
      this.sfx.fruit()
      this.setBanner(`FRUIT +${points}`, '', 0.9)
    }
    if (this.eaten >= this.maze.totalPellets) this.levelClear()
  }

  private checkFruit(): void {
    const thresholds = [40, 100]
    if (this.fruitShown < thresholds.length && this.eaten >= thresholds[this.fruitShown]) {
      this.fruitShown++
      this.fruitTimer = 9
    }
  }

  private targetFor(ch: Chaser): readonly [number, number] {
    if (this.mode === 'scatter' || ch.personality === 'Patrol') return CORNERS[ch.corner]
    const pr = this.player.r
    const pc = this.player.c
    if (ch.personality === 'Hunter') return [pr, pc]
    if (ch.personality === 'Sly') {
      const dist = Math.abs(pr - ch.r) + Math.abs(pc - ch.c)
      return dist <= 6 ? CORNERS[(ch.corner + 2) % CORNERS.length] : [pr, pc]
    }
    // Shadow aims four tiles ahead of the player's current heading.
    let r = pr
    let c = pc
    const [dr, dc] = DIRS[this.player.dir]
    for (let i = 0; i < 4; i++) {
      const nr = r + dr
      const nc = c + dc
      if (!canEnter(this.maze.tiles, nr, nc, false)) break
      r = nr
      c = nc
    }
    return [r, c]
  }

  private computeDist(tr: number, tc: number): void {
    this.dist.fill(-1)
    if (tr < 0 || tr >= ROWS || tc < 0 || tc >= COLS) return
    let head = 0
    let tail = 0
    const start = tr * COLS + tc
    this.dist[start] = 0
    this.queue[tail++] = start
    while (head < tail) {
      const i = this.queue[head++]
      const r = (i / COLS) | 0
      const c = i - r * COLS
      const nd = this.dist[i] + 1
      for (const d of DIR_LIST) {
        const [dr, dc] = DIRS[d]
        const nr = r + dr
        const nc = c + dc
        if (!canEnter(this.maze.tiles, nr, nc, true)) continue
        const j = nr * COLS + nc
        if (this.dist[j] === -1) {
          this.dist[j] = nd
          this.queue[tail++] = j
        }
      }
    }
  }

  private chooseChaser(ch: Chaser): void {
    if (this.mode === 'frightened' && !ch.inPen && !ch.eaten) {
      const opts: Dir[] = []
      for (const d of DIR_LIST) {
        const [dr, dc] = DIRS[d]
        if (d === OPPOSITE[ch.dir]) continue
        if (canEnter(this.maze.tiles, ch.r + dr, ch.c + dc, true)) opts.push(d)
      }
      if (opts.length) ch.dir = opts[Math.floor(Math.random() * opts.length)]
      return
    }

    let tr: number
    let tc: number
    if (ch.inPen) {
      if (ch.r === 9 && ch.c === 9) {
        tr = 8
        tc = 9
      } else {
        tr = 9
        tc = 9
      }
    } else if (ch.eaten) {
      if (ch.r === 9 && ch.c === 9) {
        tr = 10
        tc = 9
      } else {
        tr = 9
        tc = 9
      }
    } else {
      const target = this.targetFor(ch)
      tr = target[0]
      tc = target[1]
    }
    this.computeDist(tr, tc)
    let best: Dir | null = null
    let bestCost = Number.POSITIVE_INFINITY
    for (const d of DIR_LIST) {
      const [dr, dc] = DIRS[d]
      if (!canEnter(this.maze.tiles, ch.r + dr, ch.c + dc, true)) continue
      const distance = this.dist[(ch.r + dr) * COLS + ch.c + dc]
      if (distance < 0) continue
      let cost = distance + Math.random() * 0.3
      if (d === OPPOSITE[ch.dir]) cost += 5
      if (cost < bestCost) {
        bestCost = cost
        best = d
      }
    }
    if (best) ch.dir = best
  }

  private onChaserArrive(ch: Chaser): void {
    if (ch.inPen && ch.r < 9) ch.inPen = false
    if (ch.eaten && ch.r === 10 && ch.c === 9) {
      ch.eaten = false
      ch.inPen = true
    }
  }

  private chaserSpeed(): number {
    const base = 6 + Math.min(6, this.level - 1) * 0.32
    return this.mode === 'frightened' ? base * 0.62 : base
  }

  private checkCollisions(): void {
    if (this.invuln > 0) return
    const reach = TILE * 0.78
    const reachSq = reach * reach
    for (const ch of this.chasers) {
      if (ch.inPen) continue
      const dx = this.player.px - ch.px
      const dy = this.player.py - ch.py
      if (dx * dx + dy * dy > reachSq) continue
      if (this.mode === 'frightened' && !ch.eaten) {
        this.chain++
        const points = Math.min(1600, 200 * 2 ** (this.chain - 1))
        this.addScore(points)
        this.sfx.ghost()
        this.setBanner(`+${points}`, 'CHASER CAUGHT', 1)
        ch.eaten = true
        return
      }
      if (!ch.eaten) {
        this.die()
        return
      }
    }
  }

  /* ---------------- loop ---------------- */

  update(dt: number): void {
    this.elapsed += dt
    this.fps += (1 / Math.max(dt, 0.001) - this.fps) * 0.08
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt
      if (this.bannerTimer <= 0) this.setBanner('', '', 0)
    }
    if (this.paused) return
    if (this.phase === 'gameover') return

    this.updateMode(dt)
    if (this.invuln > 0) this.invuln -= dt
    if (this.fruitTimer > 0) this.fruitTimer -= dt

    if (this.phase === 'ready') {
      this.phaseTimer -= dt
      if (this.phaseTimer <= 0) {
        this.phase = 'playing'
        this.sfx.ready()
      }
      return
    }
    if (this.phase === 'dying') {
      this.phaseTimer -= dt
      if (this.phaseTimer <= 0) this.afterDeath()
      return
    }
    if (this.phase === 'levelclear') {
      this.phaseTimer -= dt
      if (this.phaseTimer <= 0) this.nextLevel()
      return
    }
    if (this.phase === 'title') {
      this.advance(this.player as Actor, dt, 6.2, false, (a) => this.choosePlayer(a), () => {})
      for (const ch of this.chasers) {
        this.advance(ch, dt, this.chaserSpeed(), true, (a) => this.chooseChaser(a as Chaser), (a) => this.onChaserArrive(a as Chaser))
      }
      return
    }

    this.advance(this.player as Actor, dt, 8.2, false, (a) => this.choosePlayer(a), (a) => this.onPlayerArrive(a))
    for (const ch of this.chasers) {
      this.advance(ch, dt, this.chaserSpeed(), true, (a) => this.chooseChaser(a as Chaser), (a) => this.onChaserArrive(a as Chaser))
    }
    this.checkCollisions()
  }

  render(): void {
    const ctx = this.ctx
    ctx.fillStyle = '#05091d'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    this.drawMaze(ctx)
    this.drawPellets(ctx)
    this.drawFruit(ctx)
    for (const ch of this.chasers) this.drawChaser(ctx, ch)
    this.drawPlayer(ctx)
  }

  run(): void {
    let last = performance.now()
    const loop = (now: number): void => {
      requestAnimationFrame(loop)
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      this.update(dt)
      this.render()
    }
    requestAnimationFrame(loop)
  }

  /* ---------------- rendering ---------------- */

  private openNeighbour(r: number, c: number): boolean {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return true
    return this.maze.tiles[r][c] !== '#'
  }

  private drawMaze(ctx: CanvasRenderingContext2D): void {
    const tiles = this.maze.tiles
    ctx.save()
    ctx.fillStyle = '#0e1946'
    ctx.strokeStyle = '#547fff'
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.shadowColor = '#315cff'
    ctx.shadowBlur = 7
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const t: Tile = tiles[r][c]
        if (t === '#') {
          const x = c * TILE
          const y = r * TILE
          ctx.fillRect(x, y, TILE, TILE)
          ctx.beginPath()
          if (this.openNeighbour(r - 1, c)) {
            ctx.moveTo(x + 2, y + 2)
            ctx.lineTo(x + TILE - 2, y + 2)
          }
          if (this.openNeighbour(r + 1, c)) {
            ctx.moveTo(x + 2, y + TILE - 2)
            ctx.lineTo(x + TILE - 2, y + TILE - 2)
          }
          if (this.openNeighbour(r, c - 1)) {
            ctx.moveTo(x + 2, y + 2)
            ctx.lineTo(x + 2, y + TILE - 2)
          }
          if (this.openNeighbour(r, c + 1)) {
            ctx.moveTo(x + TILE - 2, y + 2)
            ctx.lineTo(x + TILE - 2, y + TILE - 2)
          }
          ctx.stroke()
        } else if (t === '-') {
          const x = c * TILE
          const y = r * TILE
          ctx.shadowBlur = 0
          ctx.fillStyle = '#ff9ad5'
          ctx.fillRect(x + 2, y + 3, TILE - 4, 4)
          ctx.fillStyle = '#0e1946'
          ctx.shadowBlur = 7
        }
      }
    }
    ctx.restore()
  }

  private drawPellets(ctx: CanvasRenderingContext2D): void {
    ctx.save()
    ctx.shadowColor = '#ffe7b0'
    ctx.shadowBlur = 8
    const pulse = 4.5 + Math.sin(this.elapsed * 6) * 1.4
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = this.pellets[r * COLS + c]
        if (p === 0) continue
        ctx.beginPath()
        ctx.arc((c + 0.5) * TILE, (r + 0.5) * TILE, p === 2 ? pulse : 2.5, 0, TAU)
        ctx.fillStyle = p === 2 ? '#fff2c4' : '#ffdca5'
        ctx.fill()
      }
    }
    ctx.restore()
  }

  private drawFruit(ctx: CanvasRenderingContext2D): void {
    if (this.fruitTimer <= 0) return
    const f = this.maze.fruitSpawn
    const x = (f.c + 0.5) * TILE
    const y = (f.r + 0.5) * TILE + Math.sin(this.elapsed * 4) * 1.5
    ctx.save()
    ctx.translate(x, y)
    ctx.shadowColor = '#ff9ad5'
    ctx.shadowBlur = 12
    ctx.fillStyle = '#ff6fae'
    ctx.beginPath()
    ctx.moveTo(0, -8)
    ctx.lineTo(8, 0)
    ctx.lineTo(0, 8)
    ctx.lineTo(-8, 0)
    ctx.closePath()
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = '#7ef9d4'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = '#f7fbff'
    ctx.beginPath()
    ctx.arc(0, 0, 2, 0, TAU)
    ctx.fill()
    ctx.restore()
  }

  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const p = this.player
    let radius = TILE * 0.46
    let spin = 0
    let mouth = p.moving ? 0.18 + 0.35 * Math.abs(Math.sin(this.elapsed * 15)) : 0.12
    if (this.phase === 'dying') {
      const k = 1 - Math.max(0, this.phaseTimer) / 1.25
      radius *= Math.max(0.05, 1 - k * 0.9)
      mouth = 0.1 + k * 1.3
      spin = k * TAU
    }
    const blink = this.invuln > 0 && Math.floor(this.elapsed * 12) % 2 === 0
    ctx.save()
    ctx.globalAlpha = blink ? 0.55 : 1
    ctx.translate(p.px, p.py)
    ctx.rotate(spin + DIR_ANGLE[p.dir])
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, radius, mouth, TAU - mouth)
    ctx.closePath()
    ctx.fillStyle = '#ffd748'
    ctx.shadowColor = '#ffae00'
    ctx.shadowBlur = 12
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.lineWidth = 1.5
    ctx.strokeStyle = '#fff0a8'
    ctx.stroke()
    if (radius > TILE * 0.14) {
      ctx.fillStyle = '#17213c'
      ctx.beginPath()
      ctx.arc(0, -radius * 0.48, Math.max(1.5, radius * 0.1), 0, TAU)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawChaser(ctx: CanvasRenderingContext2D, ch: Chaser): void {
    const r = TILE * 0.44
    const frightened = this.mode === 'frightened' && !ch.eaten && !ch.inPen
    const flash = frightened && this.modeTimer < 2 && Math.floor(this.elapsed * 8) % 2 === 0
    const color = ch.eaten ? 'transparent' : frightened ? (flash ? '#eaf2ff' : '#335cff') : ch.color
    ctx.save()
    ctx.translate(ch.px, ch.py)
    if (ch.eaten) {
      this.drawEyes(ctx, r, ch, true)
      ctx.restore()
      return
    }
    ctx.shadowColor = frightened ? '#4b7bff' : ch.color
    ctx.shadowBlur = 10
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(0, 0, r, Math.PI, 0)
    ctx.lineTo(r, r * 0.68)
    ctx.lineTo(-r, r * 0.68)
    ctx.closePath()
    ctx.fill()
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.arc(-r + (i + 0.5) * ((2 * r) / 3), r * 0.68, r / 3, 0, TAU)
      ctx.fill()
    }
    ctx.shadowBlur = 0
    ctx.lineWidth = 1.6
    ctx.strokeStyle = '#08122e'
    ctx.stroke()
    if (frightened) {
      ctx.strokeStyle = '#f8fbff'
      ctx.lineWidth = 2
      ctx.beginPath()
      const w = r * 0.62
      ctx.moveTo(-w, r * 0.2)
      ctx.lineTo(-w * 0.5, r * 0.4)
      ctx.lineTo(0, r * 0.2)
      ctx.lineTo(w * 0.5, r * 0.4)
      ctx.lineTo(w, r * 0.2)
      ctx.stroke()
      ctx.fillStyle = '#f8fbff'
      ctx.beginPath()
      ctx.arc(-r * 0.35, -r * 0.16, r * 0.12, 0, TAU)
      ctx.arc(r * 0.35, -r * 0.16, r * 0.12, 0, TAU)
      ctx.fill()
    } else {
      this.drawEyes(ctx, r, ch, false)
      this.drawMark(ctx, r, ch)
    }
    ctx.restore()
  }

  private drawEyes(ctx: CanvasRenderingContext2D, r: number, ch: Chaser, eyesOnly: boolean): void {
    const [dr, dc] = DIRS[ch.dir]
    const er = r * (eyesOnly ? 0.34 : 0.3)
    ctx.fillStyle = '#f7fbff'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(side * r * 0.38, -r * 0.1, er, er * 1.18, 0, 0, TAU)
      ctx.fill()
      ctx.fillStyle = eyesOnly ? '#2dd4bf' : ch.eye
      ctx.beginPath()
      ctx.arc(side * r * 0.38 + dc * r * 0.12, -r * 0.1 + dr * r * 0.12, er * 0.48, 0, TAU)
      ctx.fill()
      ctx.fillStyle = '#f7fbff'
    }
  }

  private drawMark(ctx: CanvasRenderingContext2D, r: number, ch: Chaser): void {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    switch (ch.personality) {
      case 'Hunter':
        ctx.moveTo(-r * 0.22, -r * 0.68)
        ctx.lineTo(0, -r * 0.92)
        ctx.lineTo(r * 0.22, -r * 0.68)
        ctx.stroke()
        break
      case 'Shadow':
        ctx.arc(0, -r * 0.72, r * 0.2, 0, Math.PI)
        ctx.stroke()
        break
      case 'Sly':
        ctx.moveTo(-r * 0.9, r * 0.2)
        ctx.lineTo(-r * 1.08, -r * 0.2)
        ctx.lineTo(-r * 0.82, -r * 0.38)
        ctx.fill()
        break
      case 'Patrol':
        ctx.moveTo(0, -r)
        ctx.lineTo(0, -r * 1.25)
        ctx.stroke()
        ctx.beginPath()
        ctx.arc(0, -r * 1.32, r * 0.13, 0, TAU)
        ctx.fill()
        break
    }
  }

  /* ---------------- UI / input ---------------- */

  private setScreen(id: string, visible: boolean): void {
    $(id).classList.toggle('hidden', !visible)
  }

  private setBanner(title: string, sub: string, seconds: number): void {
    $('banner-title').textContent = title
    $('banner-sub').textContent = sub
    this.bannerTimer = seconds
    this.setScreen('banner', seconds > 0)
  }

  private updateHud(): void {
    const h = this.lastHud
    if (h.score !== this.score) $('hud-score').textContent = String(this.score)
    if (h.best !== this.best) $('hud-best').textContent = String(this.best)
    if (h.level !== this.level) $('hud-level').textContent = String(this.level)
    if (h.lives !== this.lives) {
      const box = $('hud-lives')
      box.textContent = ''
      for (let i = 0; i < Math.max(0, this.lives); i++) {
        const dot = document.createElement('span')
        dot.className = 'life-dot'
        box.appendChild(dot)
      }
    }
    h.score = this.score
    h.best = this.best
    h.level = this.level
    h.lives = this.lives
  }

  private syncButtons(): void {
    $('btn-sound').setAttribute('aria-pressed', String(this.sfx.enabled))
    $('btn-sound').classList.toggle('muted', !this.sfx.enabled)
    $('sound-glyph').textContent = this.sfx.enabled ? '♪' : '×'
    $('btn-pause').setAttribute('aria-pressed', String(this.paused))
    $('pause-glyph').textContent = this.paused ? '▶' : 'Ⅱ'
  }

  private toggleMute(): void {
    this.sfx.unlock()
    this.sfx.setEnabled(!this.sfx.enabled)
    localStorage.setItem('mazemuncher-muted', this.sfx.enabled ? '0' : '1')
    this.syncButtons()
  }

  private setPaused(value: boolean): void {
    if (value && this.phase !== 'playing' && this.phase !== 'ready' && this.phase !== 'dying') return
    this.paused = value
    this.setScreen('screen-pause', value)
    this.syncButtons()
  }

  private queueDir(dir: Dir): void {
    this.sfx.unlock()
    if (this.paused || this.phase === 'gameover' || this.phase === 'levelclear' || this.phase === 'dying') return
    this.player.want = dir
  }

  private primaryAction(): void {
    if (this.phase === 'title' || this.phase === 'gameover') this.startGame()
    else if (this.paused) this.setPaused(false)
  }

  private bindInput(): void {
    const keymap: Record<string, Dir> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      w: 'up',
      a: 'left',
      s: 'down',
      d: 'right',
    }
    window.addEventListener('keydown', (event) => {
      const key = event.key
      const dir = keymap[key] ?? keymap[key.toLowerCase()]
      if (key.startsWith('Arrow') || key === ' ' || dir) event.preventDefault()
      if (key === 'Enter' || key === ' ') {
        this.sfx.unlock()
        this.primaryAction()
      } else if (key.toLowerCase() === 'm') {
        this.toggleMute()
      } else if (key.toLowerCase() === 'p') {
        this.setPaused(!this.paused)
      } else if (dir) {
        this.queueDir(dir)
      }
    })

    $('btn-play').addEventListener('click', () => this.primaryAction())
    $('btn-restart').addEventListener('click', () => this.primaryAction())
    $('btn-resume').addEventListener('click', () => this.setPaused(false))
    $('btn-sound').addEventListener('click', () => this.toggleMute())
    $('btn-pause').addEventListener('click', () => this.setPaused(!this.paused))
    $('btn-how').addEventListener('click', () => {
      this.sfx.click()
      this.setScreen('screen-title', false)
      this.setScreen('screen-how', true)
    })
    $('btn-how-back').addEventListener('click', () => {
      this.sfx.click()
      this.setScreen('screen-how', false)
      this.setScreen('screen-title', true)
      $('btn-play').focus()
    })

    let sx = 0
    let sy = 0
    let active = false
    const app = $('app')
    app.addEventListener('pointerdown', (event) => {
      sx = event.clientX
      sy = event.clientY
      active = true
    })
    app.addEventListener('pointerup', (event) => {
      if (!active) return
      active = false
      const dx = event.clientX - sx
      const dy = event.clientY - sy
      if (Math.hypot(dx, dy) < 26) return
      this.queueDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up')
    })
    app.addEventListener('pointercancel', () => {
      active = false
    })
  }

  /* ---------------- smoke-test handle ---------------- */

  private exposeDebug(): void {
    const api = {
      state: () => ({
        phase: this.phase,
        paused: this.paused,
        score: this.score,
        best: this.best,
        lives: this.lives,
        level: this.level,
        mode: this.mode,
        eaten: this.eaten,
        total: this.maze.totalPellets,
        player: { r: this.player.r, c: this.player.c, dir: this.player.dir },
        chasers: this.chasers.map((ch) => ({
          personality: ch.personality,
          r: ch.r,
          c: ch.c,
          inPen: ch.inPen,
          eaten: ch.eaten,
        })),
        fps: Math.round(this.fps),
      }),
      start: () => this.startGame(),
      frighten: (seconds = 8) => {
        if (this.phase === 'title') this.startGame()
        this.frighten()
        this.modeTimer = seconds
      },
      dir: (d: Dir) => this.queueDir(d),
      pause: (v: boolean) => this.setPaused(v),
      mute: (v: boolean) => {
        if (this.sfx.enabled !== v) this.toggleMute()
      },
      place: (who: 'player' | number, r: number, c: number) => {
        const actor = who === 'player' ? this.player : this.chasers[who]
        if (!actor) return
        actor.r = r
        actor.c = c
        actor.nr = r
        actor.nc = c
        actor.t = 0
        actor.moving = false
        actor.px = (c + 0.5) * TILE
        actor.py = (r + 0.5) * TILE
        if (who !== 'player') {
          const ch = actor as Chaser
          ch.inPen = false
          ch.eaten = false
        }
      },
      win: () => {
        this.pellets.fill(0)
        this.eaten = this.maze.totalPellets
        this.levelClear()
      },
    }
    ;(window as unknown as { __mazemuncher: typeof api }).__mazemuncher = api
  }
}
