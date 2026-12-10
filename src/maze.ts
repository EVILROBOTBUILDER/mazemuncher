/** Original maze layout: a 19x21 lattice with carved blocks and a central pen.
 *  All geometry is generated in code — no tile sheets or sprite assets. */

export const COLS = 19
export const ROWS = 21
export const TILE = 26
export const WIDTH = COLS * TILE
export const HEIGHT = ROWS * TILE
export const CELLS = COLS * ROWS

export type Tile = '#' | '.' | 'o' | ' ' | '-'
export type Dir = 'up' | 'down' | 'left' | 'right'

export const DIRS: Record<Dir, readonly [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
}
export const DIR_LIST: readonly Dir[] = ['up', 'left', 'down', 'right']
export const OPPOSITE: Record<Dir, Dir> = {
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
}

export interface Maze {
  tiles: Tile[][]
  totalPellets: number
  playerSpawn: { r: number; c: number }
  fruitSpawn: { r: number; c: number }
  penSpawns: Array<{ r: number; c: number }>
}

/** The pen interior is off-limits to the player; only chasers pass the gate. */
function penInterior(r: number, c: number): boolean {
  return r >= 10 && r <= 11 && c >= 8 && c <= 10
}

export function canEnter(tiles: Tile[][], r: number, c: number, ghost: boolean): boolean {
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return false
  const tile = tiles[r][c]
  if (tile === '#') return false
  if (tile === '-') return ghost
  if (!ghost && penInterior(r, c)) return false
  return true
}

export function createMaze(): Maze {
  const tiles: Tile[][] = []
  for (let r = 0; r < ROWS; r++) {
    const row: Tile[] = []
    for (let c = 0; c < COLS; c++) row.push('.')
    tiles.push(row)
  }

  // Border and pillar lattice.
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (r === 0 || r === ROWS - 1 || c === 0 || c === COLS - 1 || (r % 2 === 0 && c % 2 === 0)) {
        tiles[r][c] = '#'
      }
    }
  }

  // Four carved wall blocks give the lattice a maze shape without sealing it.
  const blocks = [
    [3, 5, 4, 6],
    [3, 5, 12, 14],
    [15, 17, 4, 6],
    [15, 17, 12, 14],
  ]
  for (const [r0, r1, c0, c1] of blocks) {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) tiles[r][c] = '#'
  }

  // Central chaser pen with a one-tile gate on its top edge.
  for (let c = 7; c <= 11; c++) tiles[9][c] = '#'
  for (let c = 7; c <= 11; c++) tiles[12][c] = '#'
  for (let r = 9; r <= 12; r++) {
    tiles[r][7] = '#'
    tiles[r][11] = '#'
  }
  for (let r = 10; r <= 11; r++) for (let c = 8; c <= 10; c++) tiles[r][c] = ' '
  tiles[9][9] = '-'

  const energizers = [
    [1, 1],
    [1, 17],
    [19, 1],
    [19, 17],
  ]
  for (const [r, c] of energizers) tiles[r][c] = 'o'

  const playerSpawn = { r: 17, c: 9 }
  const fruitSpawn = { r: 13, c: 9 }
  tiles[playerSpawn.r][playerSpawn.c] = ' '
  tiles[fruitSpawn.r][fruitSpawn.c] = ' '

  const penSpawns = [
    { r: 10, c: 8 },
    { r: 10, c: 10 },
    { r: 11, c: 8 },
    { r: 11, c: 10 },
  ]

  let totalPellets = 0
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const t = tiles[r][c]
      if (t === '.' || t === 'o') totalPellets++
    }
  }
  return { tiles, totalPellets, playerSpawn, fruitSpawn, penSpawns }
}
