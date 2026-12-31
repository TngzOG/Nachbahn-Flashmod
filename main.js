export default function (game, mod) {
  const CHANCE = 0.7    // 0 to 1: how often a driver gives way
  const RANGE = 120     // metres ahead that a driver notices the flash
  const LANE = 3.75     // lane width in metres
  const MOVE = 2.2      // seconds one lane change takes
  const PAD = 2         // controller button: 2 is Square on PlayStation, X on Xbox

  const keys = mod.settings({
    flash: { name: 'Flash headlights', key: 'KeyF', about: 'Can be the same key as the game uses for the lights.' }
  })

  let moving = [], wait = 0, note = '', noteFor = 0

  function say(words) {
    note = words
    noteFor = 1.5
    game.screen.text('flashMsg', words, { x: 50, y: 14, size: 18, color: '#ffe27a' })
  }

  // While a car is changing lanes, only this mod may steer it. Anything the game
  // writes to these values is held back, so the two can't pull it back and forth.
  function hold(c, names) {
    const mine = {}, theirs = {}
    for (const n of names) {
      const d = Object.getOwnPropertyDescriptor(c, n)
      if (!d || !('value' in d) || !d.configurable || !d.writable) continue
      mine[n] = theirs[n] = d.value
      Object.defineProperty(c, n, { configurable: true, enumerable: true, get: () => mine[n], set: v => { theirs[n] = v } })
    }
    return {
      set(n, v) { if (n in mine) mine[n] = v; else c[n] = v },
      // done: keep our values. Otherwise the car was reused, so keep the game's.
      release(done) {
        for (const n in mine) Object.defineProperty(c, n, { configurable: true, enumerable: true, writable: true, value: done ? mine[n] : theirs[n] })
      }
    }
  }

  // give every car back to the game
  function drop() {
    for (const m of moving) m.lock.release(true)
    moving = []
  }

  const laneOf = c => c.lane === undefined ? Math.floor(c.u / LANE) : c.lane

  // is there room in that lane beside this car?
  function room(car, lane, cars) {
    const u = LANE * (lane + 0.5)
    return !cars.some(c => c !== car && c.on && Math.abs(c.u - u) < LANE * 0.7 && Math.abs(c.s - car.s) < c.hl + car.hl + 8)
  }

  function flash() {
    if (wait > 0) return
    wait = 1.5
    const bike = game.bike, cars = game.traffic.cars
    // the nearest driver ahead in your lane
    let car = null
    for (const c of cars) {
      const d = c.s - bike.way
      if (!c.on || d < 4 || d > RANGE || Math.abs(c.u - bike.side) > c.hw + 1) continue
      if (moving.some(m => m.car === c)) continue
      if (!car || c.s < car.s) car = c
    }
    if (!car) return say('Flash: nobody ahead')
    if (Math.random() > CHANCE) return say('The driver is ignoring you')

    const lane = laneOf(car), lanes = game.road.lanes(car.s)
    // to the right first, as on the autobahn, then to the left
    const to = [lane + 1, lane - 1].find(l => l >= 0 && l < lanes && room(car, l, cars))
    if (to === undefined) return say('The driver has nowhere to go')

    const lock = hold(car, ['u', 'vu', 'lane', 'next'])
    lock.set('next', to)   // indicator first
    moving.push({ car, to, lock, from: car.u, t: -0.5, s: car.s })
    say('The driver is moving over')
  }

  function tryFlash() {
    try { flash() } catch (e) { say('Flash mod error: ' + e.message) }
  }

  game.on('key', code => { if (code === keys.flash) tryFlash() })

  // the controller is checked all the time, and a held button counts once
  let held = false
  function pad() {
    let down = false
    try { down = [...navigator.getGamepads()].some(p => p?.buttons[PAD]?.pressed) } catch {}
    if (down && !held) tryFlash()
    held = down
  }

  game.on('step', dt => {
    wait -= dt
    pad()
    if (noteFor > 0 && (noteFor -= dt) <= 0) game.screen.text('flashMsg', '')
    moving = moving.filter(m => {
      const c = m.car
      // the car has left the road or the game has reused it
      if (!c.on || Math.abs(c.s - m.s) > 30) {
        m.lock.release(false)
        return false
      }
      m.s = c.s
      m.t += dt
      if (m.t < 0) return true
      const k = Math.min(1, m.t / MOVE)
      const u = m.from + (LANE * (m.to + 0.5) - m.from) * k * k * (3 - 2 * k)
      m.lock.set('vu', k < 1 ? (u - c.u) / Math.max(dt, 0.001) : 0)
      m.lock.set('u', u)
      if (k > 0.5 && c.lane !== undefined) m.lock.set('lane', m.to)
      if (k < 1) return true
      m.lock.set('next', -1)
      m.lock.release(true)
      return false
    })
  })

  mod.onOff(() => {
    drop()
    game.screen.text('flashMsg', '')
  })
}
