// =============================================================
// 타고 가기: 만들어서 물리로 굴러가고, 달리는 중에 버튼으로 조종하는 놀이
// 1부 물리(화면과 무관, Node에서도 돌아감) / 2부 검사 / 3부 화면
// 수치와 문구는 ride-data.js에서 고친다
// =============================================================
const RIDE_DT = 1 / 120; // 고정 계산 간격: 어느 기기에서나 같은 결과

// ----- 1부. 물리 -----
// 땅: 꺾은선. 가까운 선분을 빨리 찾도록 1칸마다 목록을 만들어 둔다
function rideGround(raw) {
  // 완만한 꺾임은 둥글게 다듬는다(절벽은 그대로): 덜컥거리지 않고 부드럽게 굴러간다
  const points = [raw[0]];
  for (let i = 1; i + 1 < raw.length; i++) {
    const [ax, ay] = raw[i - 1], [x, y] = raw[i], [bx, by] = raw[i + 1], la = Math.hypot(x - ax, y - ay), lb = Math.hypot(bx - x, by - y);
    if (x - ax < 1 || bx - x < 1 || Math.abs((y - ay) / (x - ax) - (by - y) / (bx - x)) > 1.2) { points.push(raw[i]); continue; }
    const cut = Math.min(2, la * 0.45, lb * 0.45), px = x + (ax - x) / la * cut, py = y + (ay - y) / la * cut, qx = x + (bx - x) / lb * cut, qy = y + (by - y) / lb * cut;
    for (let k = 0; k <= 4; k++) { const t = k / 4, u = 1 - t; points.push([u * u * px + 2 * u * t * x + t * t * qx, u * u * py + 2 * u * t * y + t * t * qy]); }
  }
  points.push(raw[raw.length - 1]);
  const x0 = points[0][0], x1 = points[points.length - 1][0], segs = [], cells = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1], L = Math.hypot(bx - ax, by - ay);
    const s = { ax, ay, bx, by, L2: L * L, nx: -(by - ay) / L, ny: (bx - ax) / L };
    segs.push(s);
    for (let c = Math.floor(ax - x0); c <= Math.floor(bx - x0); c++) (cells[c] = cells[c] || []).push(s);
  }
  // 볼록한 꺾임(상자가 모서리에 걸리는 곳)
  const tips = [];
  for (let i = 1; i + 1 < points.length; i++) { const a = segs[i - 1], b = segs[i]; if (a.nx * b.ny - a.ny * b.nx < -0.02) tips.push({ x: points[i][0], y: points[i][1] }); }
  const heightAt = x => {
    const list = cells[Math.floor(clamp(x, x0, x1 - 1e-6) - x0)] || segs;
    for (const s of list) if (x >= s.ax && x <= s.bx) return s.ay + (s.by - s.ay) * (x - s.ax) / (s.bx - s.ax);
    return x < x0 ? points[0][1] : points[points.length - 1][1];
  };
  // 반지름 r 안에서 가장 가까운 땅. 땅속이면 깊이가 더 크다
  const touch = (x, y, r) => {
    const inside = y < heightAt(x), reach = inside ? 3 : r;
    let best = reach * reach, q = null;
    for (let c = Math.max(0, Math.floor(x - reach - x0)); c <= Math.floor(x + reach - x0) && c < cells.length; c++) for (const s of cells[c]) {
      const k = clamp(((x - s.ax) * (s.bx - s.ax) + (y - s.ay) * (s.by - s.ay)) / s.L2, 0, 1);
      const qx = s.ax + (s.bx - s.ax) * k, qy = s.ay + (s.by - s.ay) * k, d = (x - qx) * (x - qx) + (y - qy) * (y - qy);
      if (d < best) { best = d; q = { x: qx, y: qy, s }; }
    }
    if (!q) return null;
    const d = Math.sqrt(best);
    if (d < 1e-6) return { x: q.x, y: q.y, nx: q.s.nx, ny: q.s.ny, depth: r };
    const sign = inside ? -1 : 1;
    return { x: q.x, y: q.y, nx: sign * (x - q.x) / d, ny: sign * (y - q.y) / d, depth: inside ? r + d : r - d };
  };
  return { points, segs, tips, heightAt, touch, x0, x1 };
}

function rideShape(spec, lx, ly) {
  return { round: !!spec.round, w: spec.w, h: spec.round ? spec.w : spec.h, r: spec.round ? spec.w : Math.hypot(spec.w, spec.h), lx, ly, grip: spec.grip, bounce: spec.bounce, x: 0, y: 0, faces: 15 };
}
// 몸: 도형 여러 개가 한 덩어리로 움직인다
function rideBody(kind, shapes, x, y, a) {
  const b = { kind, shapes, x, y, a: a || 0, vx: 0, vy: 0, w: 0, m: 0, I: 0, im: 0, iI: 0, R: 0, asleep: false, calm: 0, cos: 1, sin: 0, wet: 0, touching: 0 };
  return b;
}
function ridePlace(b) {
  const c = b.cos = Math.cos(b.a), s = b.sin = Math.sin(b.a);
  for (const q of b.shapes) { q.x = b.x + q.lx * c - q.ly * s; q.y = b.y + q.lx * s + q.ly * c; }
}
// 무게·무게중심을 다시 계산한다(도형 자리는 화면 위치 그대로)
function rideWeigh(b, massOf) {
  let m = 0, cx = 0, cy = 0;
  for (const q of b.shapes) { const k = massOf(q); m += k; cx += q.lx * k; cy += q.ly * k; }
  cx /= m; cy /= m;
  b.x += cx * b.cos - cy * b.sin; b.y += cx * b.sin + cy * b.cos;
  let I = 0, R = 0;
  for (const q of b.shapes) {
    q.lx -= cx; q.ly -= cy;
    const k = massOf(q), d2 = q.lx * q.lx + q.ly * q.ly;
    I += k * (d2 + (q.round ? q.w * q.w / 2 : (q.w * q.w + q.h * q.h) / 3));
    R = Math.max(R, Math.sqrt(d2) + q.r);
  }
  b.m = m; b.I = I; b.im = 1 / m; b.iI = 1 / I; b.R = R;
  ridePlace(b);
}
const ridePartMass = q => RIDE_PARTS[q.part.key].mass;

// 조립 칸 → 이어진 덩어리들. grid[줄][칸] = 부품 이름(줄 0이 위)
// 처음 놓여 있던 것에 부품을 하나라도 더 붙였나(놀이터는 늘 참). 아니면 아요가 혼자 구르거나 뛰지 못한다
function rideBuilt(stage, grid) { return !!stage.free || PART_ORDER.some(k => k !== 'cockpit' && rideUsed(grid, k) > rideUsed(rideGrid(stage.start), k)); }
function createRide(stage, grid) {
  const G = rideGround(stage.ground);
  const ride = {
    stage, G, grid, sky: Math.max(...stage.ground.slice(2, -2).map(p => p[1])) + RIDE.skyRoom, t: 0, step: 0, parts: [], bodies: [], ayo: null, cockpit: null, events: [], pairs: new Set(),
    on: { bellows: false, wing: false, rotor: false }, onAt: { bellows: 0, wing: 0, rotor: 0 }, gauge: {},
    won: false, wonAt: 0, hopAt: -9, touchAt: -9, stuck: false, still: 0, stillX: 0, stillY: 0, wetTime: 0, box: false, baks: [], lit: 0, far: -99, maxSpeed: 0, lost: 0, broken: false,
    holding: false, built: rideBuilt(stage, grid),
  };
  for (const k of RIDE_KEYS) if (RIDE_PARTS[k].gauge) ride.gauge[k] = rideGauge(stage, k);
  const rows = grid.length, cols = grid[0].length, at = {};
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const key = grid[r][c];
    if (!key) continue;
    const p = { id: ride.parts.length, key, r, c, links: new Set(), body: null, shape: null, roll: 0, spin: 0, alive: true };
    p.shape = rideShape(RIDE_PARTS[key], stage.slot.x + c + 0.5, stage.slot.y + rows - r - 0.5);
    p.shape.part = p;
    ride.parts.push(p); at[r + ',' + c] = p;
    if (key === 'cockpit' && !ride.cockpit) ride.cockpit = p;
  }
  for (const p of ride.parts) for (const [dr, dc] of [[0, 1], [1, 0]]) {
    const q = at[(p.r + dr) + ',' + (p.c + dc)];
    if (q && !(p.key === 'wheel' && q.key === 'wheel')) { p.links.add(q); q.links.add(p); }
  }
  rideSplit(ride, ride.parts, null);
  for (const [key, x, y, wake, a] of ridePropList(stage)) {
    const q = rideShape(RIDE_PROPS[key], 0, 0), b = rideBody('prop', [q], x, y, a || 0);
    b.key = key; b.asleep = true; b.wake = wake || 0; b.cos = Math.cos(b.a); b.sin = Math.sin(b.a);
    rideWeigh(b, () => RIDE_PROPS[key].mass);
    if (RIDE_PROPS[key].crumble) { b.fixed = true; b.im = b.iI = 0; b.m = 1e6; } // 다리 널빤지: 밟기 전까지 안 움직임
    ride.bodies.push(b);
  }
  return ride;
}
// 길에 놓인 물건 + 다리(bridges: [왼쪽, 오른쪽, 높이])를 널빤지로 펼친 것
function ridePropList(stage) {
  const list = (stage.props || []).slice(), w = RIDE_PROPS.plank.w * 2;
  for (const [x0, x1, y] of stage.bridges || []) for (let x = x0 + w / 2; x < x1; x += w) list.push(['plank', x, y - RIDE_PROPS.plank.h]);
  return list;
}
// 그 자리에 부는 바람(없으면 null). winds: [왼쪽, 오른쪽, 아래, 위, 위로 부는 세기, 앞으로 부는 세기]
function rideWind(stage, x, y) {
  for (const w of stage.winds || []) if (x > w[0] && x < w[1] && y > w[2] && y < w[3]) return w;
  return null;
}
function rideGauge(stage, key) { return (stage.gauge && stage.gauge[key]) || RIDE_PARTS[key].gauge; }
// 이어진 부품끼리 묶어 새 몸을 만든다. from = 갈라지기 전의 몸
function rideSplit(ride, parts, from) {
  const seen = new Set(), made = [];
  for (const p of parts) {
    if (seen.has(p) || !p.alive) continue;
    const group = [p];
    seen.add(p);
    for (let i = 0; i < group.length; i++) for (const q of group[i].links) if (!seen.has(q)) { seen.add(q); group.push(q); }
    group.sort((a, b) => a.id - b.id);
    const b = rideBody('craft', group.map(g => g.shape), from ? from.x : 0, from ? from.y : 0, from ? from.a : 0);
    b.cos = Math.cos(b.a); b.sin = Math.sin(b.a);
    const ox = b.x, oy = b.y;
    rideWeigh(b, ridePartMass);
    if (from) { b.vx = from.vx - from.w * (b.y - oy); b.vy = from.vy + from.w * (b.x - ox); b.w = from.w; }
    for (const g of group) {
      g.body = b;
      // 이웃과 붙은 면은 땅 모서리에 걸리지 않게 뺀다(1 오른쪽 2 위 4 왼쪽 8 아래)
      let f = 15;
      for (const n of g.links) { if (n.c > g.c) f &= ~1; else if (n.c < g.c) f &= ~4; else if (n.r < g.r) f &= ~2; else f &= ~8; }
      g.shape.faces = f || 15;
    }
    made.push(b);
  }
  if (from) ride.bodies.splice(ride.bodies.indexOf(from), 1, ...made); else ride.bodies.push(...made);
  return made;
}
function rideSay(ride, type, x, y, v, key) { ride.events.push({ type, x, y, v, key, t: ride.t }); }

// 버튼: 켜고 끈다(풀무는 꾹 누르기 시작·떼기). 그 부품이 없거나 다 쓰면 false
function rideParts(ride, key) { return ride.parts.filter(p => p.key === key && p.alive && (p.body === ride.cockpit.body)); }
function rideToggle(ride, key) {
  if (key === 'hop') return rideHop(ride);
  if (key === 'bellows') { if (ride.holding) { rideRelease(ride); return true; } return ridePuff(ride); }
  if (!ride.cockpit || !rideParts(ride, key).length || (ride.gauge[key] !== undefined && ride.gauge[key] <= 0)) return false;
  ride.on[key] = !ride.on[key]; ride.onAt[key] = ride.t;
  rideSay(ride, 'button', 0, 0, ride.on[key] ? 1 : 0, key);
  return true;
}

// 풀무를 누름: 바로 한 번 뿜는다. 떼지 않으면 puffEvery초마다 이어서 뿜는다
function ridePuff(ride) {
  if (!ride.cockpit || !rideParts(ride, 'bellows').length) return false;
  ride.holding = true;
  if (ride.on.bellows && ride.t - ride.onAt.bellows < RIDE.puffTap) return true; // 너무 빨리 두드리면 뿜던 것을 마저 뿜는다
  if (ride.gauge.bellows <= 0) { ride.holding = false; return false; }
  ride.on.bellows = true; ride.onAt.bellows = ride.t; ride.gauge.bellows = Math.max(0, ride.gauge.bellows - RIDE.puffEvery);
  for (const p of rideParts(ride, 'bellows')) rideSay(ride, 'puff', p.shape.x, p.shape.y, p.body.a, 'bellows');
  return true;
}
function rideRelease(ride) { ride.holding = false; }

// 폴짝: 땅에 닿아 있을 때 한 번 뛴다. 아요 혼자 굴러갈 때는 어느 스테이지에서나 쓸 수 있다
function rideCanHop(ride) { return !!ride.cockpit && ride.built && (!!ride.stage.hop || !!ride.ayo || ride.lost > 0); }
// 부서졌거나 기울어져서 더 못 가는 모양
function rideWreck(ride) { return ride.lost > 0 || Math.cos(ride.cockpit.body.a) < 0.9; }
function rideHop(ride) {
  // 부서져서 거의 멈췄으면 아요가 바로 뛰어내린다
  if (rideCanHop(ride) && !ride.ayo && rideWreck(ride) && ride.still > 0.25) { rideOut(ride, 4.5); ride.hopAt = ride.t; return true; }
  if (!rideCanHop(ride) || (!ride.stage.hop && !ride.ayo) || ride.t - ride.hopAt < RIDE.hopWait || ride.t - ride.touchAt > 0.15) return false;
  const b = rideAyoBody(ride), up = ride.ayo ? RIDE.ayoHop : RIDE.hop;
  b.vy = Math.max(b.vy, 0) + up; b.vx += RIDE.hopPush; b.w *= 0.4;
  ride.hopAt = ride.t; ride.touchAt = -9;
  rideSay(ride, 'hop', b.x, b.y - 0.8, 1);
  return true;
}
// 아요가 있는 곳
function rideAyo(ride) { const s = ride.ayo || (ride.cockpit && ride.cockpit.shape); return s ? { x: s.x, y: s.y } : { x: ride.stage.slot.x, y: ride.stage.slot.y }; }
function rideAyoBody(ride) { return ride.ayo || ride.cockpit.body; }
// 조종석에서 아요가 굴러 나온다
function rideOut(ride, kick) {
  if (ride.ayo || !ride.cockpit) return;
  const s = ride.cockpit.shape, from = ride.cockpit.body, q = rideShape({ w: 0.42, round: true, grip: 0.8, bounce: 0.35 }, 0, 0);
  const b = rideBody('ayo', [q], s.x, s.y + 0.15, 0);
  rideWeigh(b, () => 0.7);
  b.vx = from.vx * 0.95 - from.w * (s.y - from.y); b.vy = Math.max(from.vy, 0) + kick; b.w = -b.vx * 0.6;
  ride.bodies.push(b); ride.ayo = b;
  rideSay(ride, 'out', s.x, s.y, 1);
}

function rideForces(ride, dt) {
  const g = RIDE.gravity, stage = ride.stage, water = stage.water;
  // 버튼으로 켠 부품
  for (const key of RIDE_KEYS) {
    if (!ride.on[key]) continue;
    if (key === 'bellows') {
      const age = ride.t - ride.onAt.bellows;
      if (!rideParts(ride, key).length || (age >= RIDE.puffFor && !ride.holding) || (age >= RIDE.puffEvery && ride.gauge.bellows <= 0)) { ride.on.bellows = ride.holding = false; continue; }
      if (age >= RIDE.puffEvery) ridePuff(ride);
    }
    const list = rideParts(ride, key);
    if (ride.gauge[key] !== undefined && key !== 'bellows') ride.gauge[key] = Math.max(0, ride.gauge[key] - dt);
    if (key !== 'bellows' && (!list.length || ride.gauge[key] === 0)) { ride.on[key] = false; rideSay(ride, 'button', 0, 0, 0, key); continue; }
    const age = ride.t - ride.onAt[key];
    for (const p of list) {
      const b = p.body, s = p.shape, rx = s.x - b.x, ry = s.y - b.y;
      let fx = 0, fy = 0;
      if (key === 'bellows') {
        // 빨라질수록 덜 밀어서 끝없이 빨라지지 않는다
        const k = clamp((RIDE.bellowsTop - (b.vx * b.cos + b.vy * b.sin)) / 6, 0, 1);
        if (age < RIDE.puffFor) { fx = b.cos * RIDE.bellowsPush * k; fy = b.sin * RIDE.bellowsPush * k; }
      } else if (key === 'rotor') {
        const k = Math.min(1, age / RIDE.rotorWarm) * clamp((ride.sky - s.y) / 3, 0, 1); // 너무 높이 올라가 화면 밖으로 나가지 않게
        p.spin += dt * 34 * Math.min(1, age / RIDE.rotorWarm);
        fx = -b.sin * RIDE.rotorLift * k; fy = b.cos * RIDE.rotorLift * k;
      } else {
        // 편 날개: 바람을 받는 판. 떨어지면 받쳐 주고, 앞으로 가면 뜬다
        const wind = rideWind(stage, s.x, s.y), vx = b.vx - b.w * ry - (wind ? wind[5] : 0), vy = b.vy + b.w * rx - (wind ? wind[4] : 0), sp = Math.hypot(vx, vy);
        const vt = vx * b.cos + vy * b.sin, vn = -vx * b.sin + vy * b.cos;
        const lift = clamp(-RIDE.wingGrip * vn * sp + (vt > 0 ? RIDE.wingLift * vt * vt : 0), -RIDE.wingCap * 0.4, RIDE.wingCap), drag = -RIDE.wingDrag * vt * Math.abs(vt);
        fx = -b.sin * lift + b.cos * drag; fy = b.cos * lift + b.sin * drag;
      }
      b.vx += fx * b.im * dt; b.vy += fy * b.im * dt; b.w += (rx * fy - ry * fx) * RIDE.lever * b.iI * dt;
    }
  }
  const main = ride.cockpit && ride.cockpit.body;
  if (main && main.touching < 2 && (ride.on.wing || ride.on.rotor)) {
    // 날개나 회전날개를 켜면 고개를 가는 쪽으로 천천히 맞춘다(어린이가 뒤집히지 않게)
    const want = clamp(Math.atan2(main.vy, Math.max(3, Math.abs(main.vx))) * 0.45, -0.3, ride.on.rotor ? -RIDE.rotorLean : 0.2), off = Math.atan2(Math.sin(main.a - want), Math.cos(main.a - want));
    main.w += (-RIDE.level * off - RIDE.levelDamp * main.w) * dt;
  }
  else if (main && main.touching < 2) {
    // 공중에서는 살짝만 바로잡는다. 연 꼬리를 달면 훨씬 잘 버틴다
    const off = Math.atan2(Math.sin(main.a), Math.cos(main.a));
    main.w += (-RIDE.airLevel * off - RIDE.airDamp * main.w) * dt;
  }
  for (const p of ride.parts) if (p.key === 'tail' && p.alive && p.body === main) {
    const off = Math.atan2(Math.sin(main.a), Math.cos(main.a));
    main.w += (-RIDE.tailLevel * off - RIDE.tailDamp * main.w) * dt;
  }
  // 바람 기둥: 부품마다 조금씩 떠밀린다(편 날개는 위에서 크게 받는다)
  if (stage.winds) for (const b of ride.bodies) if (!b.asleep && !b.fixed && b.kind !== 'prop') for (const q of b.shapes) {
    const w = rideWind(stage, q.x, q.y);
    if (w) { b.vx += (w[5] - b.vx) * RIDE.windPush * b.im * dt; b.vy += Math.max(0, w[4] - b.vy) * RIDE.windPush * b.im * dt; }
  }
  for (const b of ride.bodies) {
    if (b.asleep || b.fixed) continue;
    b.vy -= g * dt;
    let keep = 1 - RIDE.airDrag * Math.min(6, Math.hypot(b.vx, b.vy)) * dt;
    if (water && b.x > water[0] && b.x < water[1]) {
      const sink = clamp((water[2] - b.y) / 0.5 + 0.5, 0, 1);
      if (sink > 0) {
        if (!b.wet) { b.wet = 1; if (b.vy < -2) rideSay(ride, 'splash', b.x, water[2], -b.vy); }
        if (stage.flow) b.vx += (stage.flow - b.vx) * sink * dt; // 물살
        b.vy += g * 1.7 * sink * dt; keep -= 2.4 * sink * dt; b.w *= 1 - 2 * sink * dt;
      } else if (b.y > water[2] + 1) b.wet = 0;
    }
    if (ride.won && b.x > stage.goal - 2) keep -= 2.2 * dt; // 도착하면 천천히 멈춘다
    b.vx *= keep; b.vy *= keep; b.w *= 1 - 0.25 * dt;
    if (b.kind === 'ayo') {
      b.w *= 1 - 0.35 * dt;
      // 혼자 남은 아요는 멈추지 않고 데굴데굴 앞으로 간다
      if (ride.built && ride.t - ride.touchAt < 0.15 && !b.wet && !ride.won && !stage.free && b.vx < RIDE.ayoRoll) { b.vx += RIDE.ayoPush * dt; b.w -= RIDE.ayoPush * 2 * dt; }
    }
  }
}

// 부딪힌 곳: n은 b에서 a 쪽. b가 없으면 땅
function rideHit(list, a, sa, b, sb, x, y, nx, ny, depth) {
  const c = { a, sa, b, sb, x, y, nx, ny, depth, jn: 0, jt: 0, grip: Math.sqrt(sa.grip * (sb ? sb.grip : 0.8)), bounce: Math.max(sa.bounce, sb ? sb.bounce : 0) };
  // 바퀴는 굴러가므로 거의 미끄러지듯 움직인다(보이는 회전은 따로)
  if ((sa.part && sa.part.key === 'wheel') || (sb && sb.part && sb.part.key === 'wheel')) c.grip = RIDE_PARTS.wheel.grip;
  list.push(c);
}
function rideGroundHits(ride, list, b) {
  const G = ride.G, low = b.y - b.R;
  // 땅과 멀면 건너뛴다
  if (low > Math.max(G.heightAt(b.x - b.R), G.heightAt(b.x), G.heightAt(b.x + b.R)) + 3) return;
  const c = b.cos, s = b.sin;
  for (const q of b.shapes) {
    if (q.round) {
      const t = G.touch(q.x, q.y, q.w);
      if (t) rideHit(list, b, q, null, null, t.x, t.y, t.nx, t.ny, t.depth);
      continue;
    }
    for (let i = 0; i < 4; i++) {
      const lx = i & 1 ? q.w : -q.w, ly = i & 2 ? q.h : -q.h, x = q.x + lx * c - ly * s, y = q.y + lx * s + ly * c;
      if (y > G.heightAt(x)) continue;
      const t = G.touch(x, y, 0);
      if (t) rideHit(list, b, q, null, null, x, y, t.nx, t.ny, t.depth);
    }
    for (const p of G.tips) {
      const dx = p.x - q.x, dy = p.y - q.y;
      if (dx * dx + dy * dy > q.r * q.r) continue;
      const lx = dx * c + dy * s, ly = -dx * s + dy * c;
      if (Math.abs(lx) >= q.w || Math.abs(ly) >= q.h) continue;
      let best = 9, nx = 0, ny = 0;
      for (const [bit, d, ax, ay] of [[1, q.w - lx, 1, 0], [2, q.h - ly, 0, 1], [4, q.w + lx, -1, 0], [8, q.h + ly, 0, -1]]) if ((q.faces & bit) && d < best) { best = d; nx = ax; ny = ay; }
      if (best < 9) rideHit(list, b, q, null, null, p.x, p.y, -(nx * c - ny * s), -(nx * s + ny * c), best);
    }
  }
}
function rideShapeHits(list, A, p, B, q) {
  const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
  if (d2 > (p.r + q.r) * (p.r + q.r)) return;
  if (p.round && q.round) {
    const d = Math.sqrt(d2) || 1e-6;
    if (d < p.w + q.w) rideHit(list, A, p, B, q, q.x + dx / d * q.w, q.y + dy / d * q.w, dx / d, dy / d, p.w + q.w - d);
    return;
  }
  if (p.round || q.round) {
    // 동그라미와 상자
    const [C, ci, D, box, flip] = p.round ? [A, p, B, q, 1] : [B, q, A, p, -1];
    const ex = ci.x - box.x, ey = ci.y - box.y, lx = ex * D.cos + ey * D.sin, ly = -ex * D.sin + ey * D.cos;
    let qx = clamp(lx, -box.w, box.w), qy = clamp(ly, -box.h, box.h), nx = lx - qx, ny = ly - qy, d = Math.hypot(nx, ny), depth;
    if (d > ci.w) return;
    if (d > 1e-6) { nx /= d; ny /= d; depth = ci.w - d; }
    else { const px = box.w - Math.abs(lx), py = box.h - Math.abs(ly); if (px < py) { nx = Math.sign(lx) || 1; ny = 0; depth = px + ci.w; } else { nx = 0; ny = Math.sign(ly) || 1; depth = py + ci.w; } }
    const wx = nx * D.cos - ny * D.sin, wy = nx * D.sin + ny * D.cos;
    rideHit(list, A, p, B, q, box.x + qx * D.cos - qy * D.sin, box.y + qx * D.sin + qy * D.cos, wx * flip, wy * flip, depth);
    return;
  }
  // 상자와 상자: 가장 얕게 겹친 축을 찾고, 그 면에서 닿은 점 두 개까지
  let best = 1e9, ref = null, nx = 0, ny = 0;
  for (const [X, box, Y, other] of [[B, q, A, p], [A, p, B, q]]) for (const axis of [0, 1]) {
    const ax = axis ? -X.sin : X.cos, ay = axis ? X.cos : X.sin, half = axis ? box.h : box.w;
    const ext = other.w * Math.abs(ax * Y.cos + ay * Y.sin) + other.h * Math.abs(-ax * Y.sin + ay * Y.cos);
    const gap = (other.x - box.x) * ax + (other.y - box.y) * ay, over = half + ext - Math.abs(gap);
    if (over <= 0) return;
    if (over < best - 0.005) { best = over; const sg = gap < 0 ? -1 : 1; nx = ax * sg; ny = ay * sg; ref = { X, box, Y, other, half }; }
  }
  const { X, box, Y, other, half } = ref, sign = X === B ? 1 : -1, found = [];
  const tx = -ny, ty = nx, side = box.w * Math.abs(tx * X.cos + ty * X.sin) + box.h * Math.abs(-tx * X.sin + ty * X.cos);
  for (let i = 0; i < 4; i++) {
    const lx = i & 1 ? other.w : -other.w, ly = i & 2 ? other.h : -other.h, x = other.x + lx * Y.cos - ly * Y.sin, y = other.y + lx * Y.sin + ly * Y.cos;
    const along = (x - box.x) * nx + (y - box.y) * ny - half, t = (x - box.x) * tx + (y - box.y) * ty;
    found.push({ along, t });
  }
  found.sort((u, v) => u.along - v.along);
  for (const f of found.slice(0, 2)) {
    if (f.along > 0) continue;
    const t = clamp(f.t, -side, side);
    rideHit(list, A, p, B, q, box.x + nx * (half + f.along) + tx * t, box.y + ny * (half + f.along) + ty * t, nx * sign, ny * sign, -f.along);
  }
}

function rideSolve(ride, list, dt) {
  for (const c of list) {
    const { a, b } = c;
    c.rax = c.x - a.x; c.ray = c.y - a.y;
    const an = c.rax * c.ny - c.ray * c.nx, at = c.rax * c.nx + c.ray * c.ny; // 접선 t = (ny, -nx)
    let kn = a.im + an * an * a.iI, kt = a.im + at * at * a.iI;
    if (b) { c.rbx = c.x - b.x; c.rby = c.y - b.y; const bn = c.rbx * c.ny - c.rby * c.nx, bt = c.rbx * c.nx + c.rby * c.ny; kn += b.im + bn * bn * b.iI; kt += b.im + bt * bt * b.iI; }
    c.kn = 1 / kn; c.kt = 1 / kt;
    const v = rideSpeedAt(c);
    c.v0 = v.n; c.slide = v.t;
    c.push = Math.min(4, Math.max(0, c.depth - 0.012) * 0.16 / dt) + (v.n < -1.4 ? -v.n * c.bounce : 0);
  }
  for (let k = 0; k < RIDE.solveTimes; k++) for (const c of list) {
    let v = rideSpeedAt(c);
    let j = (c.push - v.n) * c.kn;
    const old = c.jn;
    c.jn = Math.max(0, old + j); j = c.jn - old;
    rideKick(c, c.nx * j, c.ny * j);
    v = rideSpeedAt(c);
    const max = c.jn * c.grip, was = c.jt;
    c.jt = clamp(was - v.t * c.kt, -max, max);
    j = c.jt - was;
    rideKick(c, c.ny * j, -c.nx * j);
  }
}
const rideV = { n: 0, t: 0 };
function rideSpeedAt(c) {
  let vx = c.a.vx - c.a.w * c.ray, vy = c.a.vy + c.a.w * c.rax;
  if (c.b) { vx -= c.b.vx - c.b.w * c.rby; vy -= c.b.vy + c.b.w * c.rbx; }
  rideV.n = vx * c.nx + vy * c.ny; rideV.t = vx * c.ny - vy * c.nx;
  return rideV;
}
function rideKick(c, jx, jy) {
  const { a, b } = c;
  a.vx += jx * a.im; a.vy += jy * a.im; a.w += (c.rax * jy - c.ray * jx) * a.iI;
  if (b) { b.vx -= jx * b.im; b.vy -= jy * b.im; b.w -= (c.rbx * jy - c.rby * jx) * b.iI; }
}

// 세게 부딪힌 부품을 떼어 낸다
function rideBreak(ride, hits) {
  const off = new Map();
  for (const [p, v] of hits) {
    if (!p.alive) continue;
    if (p === ride.cockpit) { if (v > RIDE.ayoOutHit) rideOut(ride, Math.min(5, v * 0.3)); }
    else if (v > RIDE_PARTS[p.key].hold && p.links.size) off.set(p, v);
    if (p.links.has(ride.cockpit) && v * RIDE.spread > RIDE.ayoOutHit) rideOut(ride, 4);
    for (const q of p.links) if (q !== ride.cockpit && v * RIDE.spread > RIDE_PARTS[q.key].hold && q.links.size) off.set(q, v * RIDE.spread);
  }
  if (!off.size) return;
  const bodies = new Set();
  for (const p of off.keys()) {
    bodies.add(p.body);
    for (const q of p.links) q.links.delete(p);
    p.links.clear();
    ride.lost++; ride.broken = true;
    rideSay(ride, 'part', p.shape.x, p.shape.y, off.get(p), p.key);
  }
  for (const b of bodies) {
    const parts = b.shapes.map(q => q.part), was = { x: b.x, y: b.y };
    for (const nb of rideSplit(ride, parts, b)) {
      const p = nb.shapes[0].part;
      if (nb.shapes.length > 1 || !off.has(p)) continue;
      // 떨어진 부품은 톡 튀어 오른다(순서로 정해서 늘 같음)
      const dx = nb.x - was.x, dy = nb.y - was.y, L = Math.hypot(dx, dy) || 1;
      nb.vx = nb.vx * 0.85 + dx / L * 2.4; nb.vy = nb.vy * 0.5 + 4.2 + (p.id % 3) * 0.9 + dy / L * 1.4; nb.w += (p.id % 2 ? 1 : -1) * (4 + p.id % 3);
    }
  }
  // 조종석만 남으면 아요가 굴러 나온다
  if (ride.cockpit && !ride.cockpit.links.size && ride.parts.length > 1) rideOut(ride, 2.4);
}

// 한 걸음(1/120초)
function stepRide(ride) {
  const dt = RIDE_DT, stage = ride.stage, list = [], bodies = ride.bodies;
  rideForces(ride, dt);
  for (const b of bodies) {
    if (b.wake && ride.far > b.wake) { b.wake = 0; b.asleep = false; b.vx = -1.5; rideSay(ride, 'roll', b.x, b.y, 1, b.key); } // 때가 되면 굴러 내려온다
    if (b.crack && ride.t > b.crack) { b.crack = 0; b.ghost = true; b.fixed = b.asleep = false; const k = RIDE_PROPS[b.key]; b.m = k.mass; b.im = 1 / b.m; b.iI = 3 / (b.m * k.w * k.w); b.w = (b.x > ride.far ? 1 : -1) * 1.2; rideSay(ride, 'fall', b.x, b.y, 1, b.key); }
    if (!b.asleep && !b.ghost) { b.touching = 0; rideGroundHits(ride, list, b); }
  }
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], b = bodies[j];
    if ((a.asleep && b.asleep) || a.ghost || b.ghost) continue;
    if (a.kind !== 'prop' && b.kind !== 'prop') continue; // 내 부품끼리는 서로 걸리지 않는다
    const dx = a.x - b.x, dy = a.y - b.y, R = a.R + b.R;
    if (dx * dx + dy * dy > R * R) continue;
    const from = list.length;
    for (const p of a.shapes) for (const q of b.shapes) rideShapeHits(list, a, p, b, q);
    if (list.length > from) {
      if (!a.fixed) { a.asleep = false; a.calm = 0; }
      if (!b.fixed) { b.asleep = false; b.calm = 0; }
      const deck = a.fixed ? a : b.fixed ? b : null;
      if (deck && !deck.crack && (a.kind !== 'prop' || b.kind !== 'prop')) { deck.crack = ride.t + RIDE_PROPS[deck.key].crumble; rideSay(ride, 'crack', deck.x, deck.y, 1, deck.key); }
    }
  }
  rideSolve(ride, list, dt);
  // 부딪힌 세기: 가벼운 물건에 부딪히면 덜 아프다
  const hits = new Map(), smash = new Set();
  for (const c of list) {
    const { a, b } = c, v = -c.v0;
    // 계속 밀리는 물건은 닳아서 터진다: 길이 막혀 멈추지 않게
    if (b && (a.kind === 'prop') !== (b.kind === 'prop')) { const p = a.kind === 'prop' ? a : b; if (!p.fixed && p.wornAt !== ride.step) { p.wornAt = ride.step; p.worn = (p.worn || 0) + dt; if (p.worn > RIDE.wear) smash.add(p); } }
    a.touching = Math.max(a.touching, !b || b.fixed ? 2 : 1); if (b) b.touching = Math.max(b.touching, a.fixed ? 2 : 1);
    for (const s of [c.sa, c.sb]) if (s && s.part && s.part.key === 'wheel') { s.part.roll += -c.slide * (s === c.sa ? 1 : -1) / RIDE_PARTS.wheel.w * dt; s.part.rolled = ride.step; }
    if (v < 1.5) continue;
    const ka = b ? b.m / (a.m + b.m) : 1, kb = b ? a.m / (a.m + b.m) : 0;
    if (c.sa.part) hits.set(c.sa.part, Math.max(hits.get(c.sa.part) || 0, v * ka));
    if (c.sb && c.sb.part) hits.set(c.sb.part, Math.max(hits.get(c.sb.part) || 0, v * kb));
    for (const [w, k] of [[a, ka], [b, kb]]) if (w && w.kind === 'prop' && RIDE_PROPS[w.key].hold && v * k > RIDE_PROPS[w.key].hold) smash.add(w);
    const id = a === bodies[0] || !b ? 0 : 1;
    if (v > 2.2) rideSay(ride, 'bump', c.x, c.y, v * Math.min(1, b ? Math.min(a.m, b.m) : a.m), (b && b.kind === 'prop' && b.key) || (a.kind === 'prop' && a.key) || (c.sa.part ? c.sa.part.key : a.kind));
  }
  for (let i = bodies.length - 1; i >= 0; i--) if (bodies[i].ghost && bodies[i].y < -8) bodies.splice(i, 1);
  for (const b of bodies) {
    if (b.asleep || b.fixed) continue;
    b.w = clamp(b.w, -22, 22);
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 40) { b.vx *= 40 / sp; b.vy *= 40 / sp; }
    b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
    b.x = clamp(b.x, ride.G.x0 + 0.6, ride.G.x1 - 0.6);
    ridePlace(b);
    if (b.kind === 'prop') { b.calm = sp < 0.12 && Math.abs(b.w) < 0.12 && b.touching ? b.calm + dt : 0; if (b.calm > 0.8) { b.asleep = true; b.vx = b.vy = b.w = 0; } }
  }
  for (const b of smash) { bodies.splice(bodies.indexOf(b), 1); rideSay(ride, 'smash', b.x, b.y, 1, b.key); }
  if (hits.size) rideBreak(ride, hits);
  for (const p of ride.parts) if (p.key === 'wheel' && p.rolled !== ride.step) p.roll -= p.body.vx * 0.25 * dt; // 공중에서도 살짝 돈다

  ride.t += dt; ride.step++;
  if (!ride.cockpit) return;
  const A = rideAyo(ride), body = rideAyoBody(ride);
  if (body.touching) ride.touchAt = ride.t;
  ride.far = Math.max(ride.far, A.x); ride.maxSpeed = Math.max(ride.maxSpeed, Math.hypot(body.vx, body.vy));
  // 별 상자·박·유등: 타고 있는 것이나 아요가 닿으면
  const near = (o, r) => Math.hypot(A.x - o.x, A.y - o.y) < r + 0.5 || body.shapes.some(q => Math.hypot(q.x - o.x, q.y - o.y) < r + q.r * 0.7);
  if (stage.box && !ride.box && near(stage.box, 0.7)) { ride.box = true; rideSay(ride, 'box', stage.box.x, stage.box.y, 1); }
  (stage.baks || []).forEach((o, i) => { if (!ride.baks.includes(i) && near(o, 0.8)) { ride.baks.push(i); rideSay(ride, 'bak', o.x, o.y, i); } });
  const lit = (stage.lanterns || []).filter(x => x <= ride.far).length;
  if (lit > ride.lit) { ride.lit = lit; rideSay(ride, 'lantern', stage.lanterns[lit - 1], 0, lit); }
  // 도착: 아요가 돗자리에 닿으면
  if (!stage.free && !ride.won && A.x > stage.goal - 1.6 && A.y < ride.G.heightAt(A.x) + 3) { ride.won = true; ride.wonAt = ride.t; ride.rolled = !!ride.ayo; rideSay(ride, 'won', A.x, A.y, 1); }
  // 뒤집힌 채 도착하면 아요가 폴짝 나온다
  if (ride.won && !ride.ayo && ride.t > ride.wonAt + 0.7 && Math.cos(body.a) < 0.5) rideOut(ride, 3);
  // 더 못 가면 알려 준다(판을 끝내지는 않는다)
  if (Math.abs(A.x - ride.stillX) + Math.abs(A.y - ride.stillY) > 0.35) { ride.stillX = A.x; ride.stillY = A.y; ride.still = 0; ride.stuck = false; } else ride.still += dt;
  const inWater = stage.water && A.x > stage.water[0] && A.x < stage.water[1] && A.y < stage.water[2] + 0.5;
  ride.wetTime = inWater ? ride.wetTime + dt : 0;
  if (!ride.won && !ride.ayo && !inWater && !stage.free && ride.still > RIDE.brokeSeconds && rideWreck(ride)) { rideOut(ride, 4); ride.still = 0; }
  if (!ride.won && !ride.stuck && (ride.still > RIDE.stuckSeconds || ride.wetTime > RIDE.wetSeconds)) {  ride.stuck = true; if (Math.cos(body.a) < 0.5) rideOut(ride, 3); rideSay(ride, 'stuck', A.x, A.y, inWater ? 1 : 0); }
}
// 별 3개
function rideStars(stage, ride) {
  return stage.stars.map(k => (k === 'goal' ? ride.won : k === 'time' ? ride.won && ride.wonAt <= stage.time : ride.box));
}

// ----- 조립 칸 -----
function rideGrid(rows) { return rows.map(line => [...line].map(ch => (ch === '.' ? null : PART_BY_CODE[ch]))); }
function rideRows(grid) { return grid.map(row => row.map(k => (k ? PARTS[k].code : '.')).join('')); }
function rideUsed(grid, key) { return grid.reduce((n, row) => n + row.filter(k => k === key).length, 0); }

// 정해진 조작으로 끝까지 달린다(검사용). plan = [[초, 버튼], …] 그때 버튼을 누름. auto(ride)는 매 걸음 불림
function simulateRide(stage, grid, plan = [], opt = {}) {
  const ride = createRide(stage, grid), todo = plan.slice().sort((a, b) => a[0] - b[0]);
  const max = opt.seconds || 40;
  while (ride.t < max && !(ride.won && ride.t > ride.wonAt + (opt.after || 0)) && !(ride.stuck && !opt.keep)) {
    while (todo.length && ride.t >= todo[0][0]) rideToggle(ride, todo.shift()[1]);
    if (opt.auto) opt.auto(ride);
    stepRide(ride);
    if (opt.watch) opt.watch(ride);
    ride.events.length = 0;
  }
  return ride;
}

// ----- 2부. 검사: 콘솔에서 runRideTest(), runRideKids() -----
// 아이가 만들 법한 조립: 처음 놓인 것에 부품을 이어 붙이고, 바퀴는 아래쪽에 두 개 넘게 단다
function rideKidBuild(st, rng) {
  const grid = rideGrid(st.start), R = st.rows, C = st.cols, at = (r, c) => (r >= 0 && r < R && c >= 0 && c < C ? grid[r][c] : 'wall'), solid = k => k && k !== 'wall' && k !== 'wheel';
  const pick = list => (list.length ? list[Math.floor(rng() * list.length)] : null);
  const beside = low => { const o = []; for (let r = 0; r < R - low; r++) for (let c = 0; c < C; c++) if (!grid[r][c] && [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([a, b]) => solid(at(r + a, c + b)))) o.push([r, c]); return o; };
  for (const key of PART_ORDER) {
    if (key === 'cockpit' || key === 'wheel') continue;
    const left = (st.parts[key] || 0) - rideUsed(grid, key), chance = st.fresh.includes(key) ? 0.9 : key === 'frame' ? 0.3 : 0.5;
    for (let n = 0; n < left; n++) if (rng() < (n && key !== 'frame' ? 0.6 : chance)) { const p = pick(beside(1)); if (p) grid[p[0]][p[1]] = key; }
  }
  // 바퀴: 칸마다 가장 아래 부품 밑
  const under = []; for (let c = 0; c < C; c++) { let r = R - 1; while (r >= 0 && !grid[r][c]) r--; if (r >= 0 && r < R - 1 && solid(grid[r][c])) under.push([r + 1, c]); }
  const low = Math.max(...under.map(u => u[0])), spots = under.filter(u => u[0] === low), n = Math.min(spots.length, (st.parts.wheel || 0), rng() < 0.35 ? 3 : 2);
  for (let i = 0; i < n; i++) { const j = Math.floor(rng() * spots.length), [r, c] = spots.splice(j, 1)[0]; grid[r][c] = 'wheel'; }
  return grid;
}
// 스테이지마다 도착 비율. 버튼은 RIDE_TESTS의 kid에 적힌 때 사이에 아무 때나 누르고 켜 둔다
function runRideKids(count = 300, only) {
  return RIDE_STAGES.map((st, i) => {
    if (only && only !== st.id) return null;
    const T = RIDE_TESTS[i], rng = createRng(500 + st.id), o = { id: st.id, name: st.name, count, won: 0, stars3: 0, broke: 0, brokeWon: 0, rolled: 0, flip: 0, box: 0, time: 0, seconds: 0, fails: {} };
    for (let k = 0; k < count; k++) {
      const grid = rideKidBuild(st, rng), plan = [];
      for (const key in T.kid) if (key === 'hop') for (let t = 1 + rng() * 2; t < 16; t += 1 + rng() * 3) plan.push([t, 'hop']); else {
        let t = T.kid[key][0] + rng() * (T.kid[key][1] - T.kid[key][0]);
        if (key !== 'bellows' || k % 2) { plan.push([t, key]); continue; } // 풀무는 절반은 꾹, 절반은 톡톡 누른다
        for (let n = 0; n < 24; n++) { plan.push([t, key], [t + 0.08, key]); t += 0.25 + rng() * 0.45; }
      }
      for (let t = 4; t < 30; t += 1.7) if (!st.hop) plan.push([t, 'hop']);
      const r = simulateRide(st, grid, plan, { seconds: 35 }), s = rideStars(st, r);
      if (r.lost || r.ayo) o.broke++;
      if (r.won) { o.won++; o.seconds += r.wonAt; if (r.lost || r.ayo) o.brokeWon++; if (r.rolled) o.rolled++; if (!r.ayo && Math.cos(r.cockpit.body.a) < 0) o.flip++; if (s[1]) o.time++; if (s.every(Boolean)) o.stars3++; }
      else { const x = Math.round(rideAyo(r).x / 4) * 4; o.fails[x] = (o.fails[x] || 0) + 1; }
      if (r.box) o.box++;
    }
    o.seconds /= o.won || 1;
    const p = n => Math.round(n / count * 100) + '%';
    console.log(st.id + ' ' + st.name + ': 도착 ' + p(o.won) + ' (평균 ' + o.seconds.toFixed(1) + '초), 별 3개 ' + p(o.stars3) + ', 상자 ' + p(o.box) + ', 부서짐 ' + p(o.broke) + ' 중 도착 ' + (o.broke ? Math.round(o.brokeWon / o.broke * 100) : 0) + '%, 아요 혼자 도착 ' + p(o.rolled) + ', 뒤집혀 도착 ' + p(o.flip) + ', 멈춘 곳 ' + JSON.stringify(o.fails));
    return o;
  }).filter(Boolean);
}
function runRideTest(count = 300) {
  const problems = [], lines = [], sum = r => [r.won, r.step, rideAyo(r).x, rideAyo(r).y, r.lost, r.box].join('/');
  const bad = r => r.bodies.some(b => ![b.x, b.y, b.a, b.vx, b.vy, b.w].every(Number.isFinite) || Math.abs(b.y) > 200);
  [...RIDE_STAGES, RIDE_PLAY].forEach((st, i) => {
    const T = RIDE_TESTS[i] || { plans: [[]], others: [], startWins: true }, name = st.free ? '놀이터 ' : st.id + '단계 ';
    for (const rows of [st.start, st.recommend, ...T.others.map(o => o[0])]) for (const key of PART_ORDER) if (rideUsed(rideGrid(rows), key) > (st.parts[key] || 0)) problems.push(name + rows.join('/') + ' 부품 수 넘침: ' + key);
    const runs = T.plans.map(p => simulateRide(st, rideGrid(st.recommend), p)), won = runs.filter(r => r.won).length;
    if (st.free) lines.push('놀이터에서 부품을 안 눌러도 간 거리 ' + (rideAyo(runs[0]).x - st.slot.x).toFixed(0) + '칸');
    else lines.push(name + '추천 도착 ' + won + '/' + runs.length + ', 가장 빠름 ' + Math.min(...runs.filter(r => r.won).map(r => r.wonAt)).toFixed(1) + '초');
    if (!st.free && won < runs.length) problems.push(name + '추천이 못 간 조작 ' + (runs.length - won) + '개');
    if (!st.free && !runs.some(r => rideStars(st, r).every(Boolean))) problems.push(name + '별 3개를 받을 수 없음');
    if (sum(simulateRide(st, rideGrid(st.recommend), T.plans[0])) !== sum(runs[0])) problems.push(name + '같은 조작인데 결과가 다름');
    for (const [rows, plan] of T.others) if (!simulateRide(st, rideGrid(rows), plan).won) problems.push(name + '다른 조립이 못 감: ' + rows.join('/'));
    if (!T.startWins && simulateRide(st, rideGrid(st.start), T.plans[0]).won) problems.push(name + '아무것도 안 달아도 도착함');
    // 아무 조립 + 아무 때나 누르기: 멈추거나 숫자가 깨지지 않는지
    const rng = createRng(77 + st.id); let wins = 0, broke = 0, slow = 0;
    for (let k = 0; k < count; k++) {
      const grid = st.start.map(() => Array(st.cols).fill(null)), bag = [];
      for (const key of PART_ORDER) for (let n = 0; n < (st.parts[key] || 0); n++) if (key === 'cockpit' || rng() < 0.75) bag.push(key);
      for (const key of bag) { const r = Math.floor(rng() * st.rows), c = Math.floor(rng() * st.cols); if (!grid[r][c]) grid[r][c] = key; else if (key === 'cockpit') grid[r][c] = key; }
      if (!rideUsed(grid, 'cockpit')) grid[1][1] = 'cockpit';
      const plan = []; for (const key of [...RIDE_KEYS, 'hop']) for (let n = 0; n < 3; n++) plan.push([rng() * 9, key]);
      const t0 = performance.now(), r = simulateRide(st, grid, plan, { seconds: 25 });
      slow = Math.max(slow, (performance.now() - t0) / r.step);
      if (bad(r)) problems.push(name + '숫자 깨짐: ' + rideRows(grid).join('/'));
      if (r.won) wins++; if (r.lost) broke++;
    }
    lines.push(name + '아무 조립 ' + count + '개: 도착 ' + wins + ', 부품 떨어짐 ' + broke + ', 한 걸음 가장 느린 평균 ' + slow.toFixed(3) + 'ms');
  });
  console.log(lines.join('\n')); console.log(problems.length ? problems.join('\n') : '타고 가기 문제 0개');
  return problems;
}

// ----- 별 기록(예전 날리기의 별과 따로 저장) -----
const RIDE_STAR_KEY = 'ayo-bigeo-ride-stars';
let rideMemory = {};
function rideLoadStars() {
  try { const v = JSON.parse(localStorage.getItem(RIDE_STAR_KEY)); if (v && typeof v === 'object') rideMemory = v; } catch (e) { /* 메모리 기록만 사용 */ }
  return rideMemory;
}
function rideSaveStars(id, stars) {
  const all = rideLoadStars(), old = all[id] || [false, false, false], merged = old.map((b, i) => b || !!stars[i]);
  all[id] = merged;
  try { localStorage.setItem(RIDE_STAR_KEY, JSON.stringify(all)); } catch (e) { /* 무시 */ }
  return { merged, fresh: merged.map((b, i) => b && !old[i]) };
}
function rideClearStars() { rideMemory = {}; try { localStorage.removeItem(RIDE_STAR_KEY); } catch (e) { /* 무시 */ } }
function rideOpen(id) { return id === 1 || progress.allStages || !!(rideLoadStars()[id - 1] || [])[0]; }

// ----- 3부. 화면 -----
const RIDE_SCREENS = {}; // game.js가 screens에 합친다
const RIDE_UNIT = 128;   // 미리 그려 두는 그림에서 1칸의 픽셀

// 그림은 한 번만 그려 두고 복사한다(저사양 태블릿용)
const rideArt = {};
function rideSprite(name, w, h, paint) {
  if (rideArt[name]) return rideArt[name];
  const p = rideArt[name] = document.createElement('canvas');
  p.width = Math.ceil(w * RIDE_UNIT); p.height = Math.ceil(h * RIDE_UNIT);
  const c = p.getContext('2d');
  c.translate(p.width / 2, p.height / 2);
  c.lineJoin = 'round';
  paint(c, RIDE_UNIT);
  return p;
}
const ridePartArt = key => rideSprite('part:' + key, 1.3, 1.3, (c, u) => drawPart(c, key, u, { empty: true, spin: 0.5 }));
const rideWingFolded = () => rideSprite('folded', 1.3, 1.3, (c, u) => {
  // 접은 날개: 가운데로 모은 한지와 살대
  const k = u / 100; c.scale(k, k);
  for (const [x, a] of [[-16, -0.12], [0, 0], [16, 0.12]]) { c.save(); c.translate(x, 0); c.rotate(a); roundBox(c, -9, -42, 18, 82, 7); fillStroke(c, C.wing, 5); c.beginPath(); c.moveTo(0, -36); c.lineTo(0, 34); c.strokeStyle = C.woodDark; c.lineWidth = 3; c.stroke(); c.restore(); }
  roundBox(c, -30, -7, 60, 14, 5); fillStroke(c, '#c8553d', 4);
});
const rideWingOpen = () => rideSprite('open', 2.1, 1.3, (c, u) => { c.scale(1.75, 0.95); drawPart(c, 'wing', u); });
const rideAyoTop = () => rideSprite('ayoTop', 1.5, 1.5, (c, u) => {
  if (!images.ayo) { drawAyoShape(c, u * 0.34); return; }
  const img = images.ayo, h = u * 1.36, w = img.width * h / img.height, cut = 0.66;
  c.drawImage(img, 0, 0, img.width, img.height * cut, -w / 2, -h * cut / 2, w, h * cut);
});
const rideAyoAll = () => rideSprite('ayoAll', 1.5, 1.5, (c, u) => drawAyo(c, 0, 0, u * 1.35));
const ridePropArt = key => rideSprite('prop:' + key, 2.6, 1.3, (c, u) => {
  const s = RIDE_PROPS[key], w = s.w * u, h = (s.round ? s.w : s.h) * u;
  if (key === 'straw') {
    roundBox(c, -w, -h, w * 2, h * 2, 14); fillStroke(c, '#efc75e', 6);
    c.strokeStyle = '#c99a33'; c.lineWidth = 4; c.lineCap = 'round';
    c.beginPath(); for (let i = 0; i < 9; i++) { const x = -w + 14 + i * (w * 2 - 28) / 8, y = -h + 16 + (i * 37) % (h * 1.2); c.moveTo(x, y); c.lineTo(x + 9, y + 24); } c.stroke();
    for (const x of [-0.45, 0.45]) { c.fillStyle = '#b5543f'; c.fillRect(x * w - 6, -h + 2, 12, h * 2 - 4); }
  } else if (key === 'sack') {
    // 쌀가마
    roundBox(c, -w, -h, w * 2, h * 2, 26); fillStroke(c, '#e3cf9f', 6);
    c.strokeStyle = '#a8864a'; c.lineWidth = 6; c.beginPath(); for (const x of [-0.5, 0, 0.5]) { c.moveTo(x * w, -h + 4); c.lineTo(x * w, h - 4); } c.stroke();
    c.lineWidth = 3; c.beginPath(); for (let y = -h + 16; y < h - 6; y += 15) { c.moveTo(-w + 12, y); c.lineTo(w - 12, y); } c.stroke();
  } else if (key === 'jar') {
    // 옹기 항아리
    c.beginPath(); c.moveTo(-w * 0.55, -h * 0.82); c.bezierCurveTo(-w * 1.25, -h * 0.4, -w * 1.1, h * 0.7, -w * 0.5, h); c.lineTo(w * 0.5, h); c.bezierCurveTo(w * 1.1, h * 0.7, w * 1.25, -h * 0.4, w * 0.55, -h * 0.82); c.closePath(); fillStroke(c, '#8a4b32', 6);
    roundBox(c, -w * 0.66, -h, w * 1.32, h * 0.24, 7); fillStroke(c, '#a4603f', 5);
    c.strokeStyle = '#c98a5e'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(-w * 0.62, -h * 0.25); c.quadraticCurveTo(-w * 0.75, h * 0.1, -w * 0.58, h * 0.45); c.stroke();
  } else {
    roundBox(c, -w, -h, w * 2, h * 2, 6); fillStroke(c, '#c99560', 6);
    if (key === 'crate') { c.strokeStyle = '#8a5f38'; c.lineWidth = 9; c.beginPath(); c.moveTo(-w + 12, -h + 12); c.lineTo(w - 12, h - 12); c.moveTo(w - 12, -h + 12); c.lineTo(-w + 12, h - 12); c.stroke(); c.lineWidth = 8; c.strokeRect(-w + 9, -h + 9, w * 2 - 18, h * 2 - 18); }
  }
});
// 길가 장식: 소나무, 대나무, 덤불, 돌
const rideDecor = {
  pine: () => rideSprite('pine', 2.6, 3.4, (c, u) => {
    roundBox(c, -10, 0, 20, u * 1.7, 5); fillStroke(c, '#8a5f3c', 5);
    for (const [y, r] of [[0.35, 1.05], [-0.25, 0.86], [-0.85, 0.6]]) { c.beginPath(); c.ellipse(0, y * u, r * u, r * u * 0.42, 0, 0, Math.PI * 2); fillStroke(c, '#5d9a4c', 6); c.fillStyle = '#7cb862'; c.beginPath(); c.ellipse(-r * u * 0.25, y * u - 8, r * u * 0.45, r * u * 0.16, 0, 0, Math.PI * 2); c.fill(); }
  }),
  bamboo: () => rideSprite('bamboo', 1.8, 4.6, (c, u) => {
    for (const [x, top] of [[-0.42, -1.7], [0.05, -2.1], [0.46, -1.35]]) {
      roundBox(c, x * u - 9, top * u, 18, (2.3 - top) * u, 6); fillStroke(c, '#7fb44f', 5);
      c.fillStyle = '#4f7d35'; for (let y = top + 0.5; y < 2.2; y += 0.62) c.fillRect(x * u - 9, y * u, 18, 5);
      for (const [dy, side] of [[0.15, 1], [0.55, -1], [0.95, 1]]) { c.save(); c.translate(x * u, (top + dy) * u); c.rotate(side * 0.5); c.beginPath(); c.ellipse(side * 30, 6, 32, 9, 0.35 * side, 0, Math.PI * 2); fillStroke(c, '#9ccf66', 3.5); c.restore(); }
    }
  }),
  bush: () => rideSprite('bush', 1.8, 1.1, (c, u) => {
    c.beginPath(); for (const [x, y, r] of [[-0.42, 0.14, 0.32], [0, -0.06, 0.42], [0.44, 0.16, 0.3]]) { c.moveTo((x + r) * u, y * u); c.arc(x * u, y * u, r * u, 0, Math.PI * 2); }
    c.strokeStyle = C.ink; c.lineWidth = 9; c.stroke(); c.fillStyle = '#74b256'; c.fill();
    c.fillStyle = '#f6c6d4'; for (const [x, y] of [[-0.3, 0], [0.12, -0.2], [0.4, 0.12]]) { circle(c, x * u, y * u, 9); c.fill(); }
  }),
  rock: () => rideSprite('rock', 1.4, 0.9, (c, u) => { c.beginPath(); c.moveTo(-0.55 * u, 0.35 * u); c.lineTo(-0.42 * u, -0.12 * u); c.lineTo(-0.05 * u, -0.3 * u); c.lineTo(0.4 * u, -0.1 * u); c.lineTo(0.55 * u, 0.35 * u); c.closePath(); fillStroke(c, '#a8a59c', 6); c.fillStyle = '#c3c0b6'; c.beginPath(); c.moveTo(-0.32 * u, -0.06 * u); c.lineTo(-0.04 * u, -0.2 * u); c.lineTo(0.05 * u, 0); c.closePath(); c.fill(); }),
};
// 밤에는 어둡게 물들인 그림을 따로 만들어 쓴다
function rideDecorArt(kind, night) {
  const day = rideDecor[kind]();
  if (!night) return day;
  return rideSprite('night:' + kind, day.width / RIDE_UNIT, day.height / RIDE_UNIT, c => {
    c.drawImage(day, -day.width / 2, -day.height / 2); c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(28,30,84,0.36)'; c.fillRect(-day.width, -day.height, day.width * 2, day.height * 2);
  });
}
const RIDE_LOOK = {
  hill:   { grass: '#8cc859', dark: '#6aa53f', soil: '#cfa06a', pebble: '#b98853', decor: ['pine', 'bush', 'rock', 'bush'] },
  bamboo: { grass: '#7fba58', dark: '#5b933c', soil: '#b9915f', pebble: '#a07a4b', decor: ['bamboo', 'bamboo', 'rock', 'bush'] },
  autumn: { grass: '#d9b04e', dark: '#b1853a', soil: '#b98a5e', pebble: '#9a6f47', decor: ['pine', 'bush', 'rock'], photo: 'story', sky: ['#bfe3f2', '#fbe7c4'] },
  dawn:   { grass: '#9cc46a', dark: '#739a49', soil: '#b48a78', pebble: '#97705f', decor: ['pine', 'rock', 'bush'], photo: 'flight', sky: ['#ffd9c2', '#fff0d8'], tint: ['#ffb9a0', '#ffe2b8'] },
  sky:    { grass: '#86c778', dark: '#5f9f58', soil: '#c4a27d', pebble: '#a68460', decor: ['bush', 'pine', 'rock'], sky: ['#8fd0f2', '#e9f8f4'] },
  dusk:   { grass: '#7aa551', dark: '#577d37', soil: '#a27c5b', pebble: '#87633f', decor: ['bamboo', 'bamboo', 'bush'], stalks: true, sky: ['#ffe0a8', '#fff2cf'], tint: ['#ffd9a0', '#fff0c8'] },
  river:  { grass: '#5a8a62', dark: '#3f6650', soil: '#6d5550', pebble: '#5a4543', decor: ['pine', 'rock', 'bush'] },
};

// 먼 배경: 스테이지마다 한 번 그려 두고 카메라를 따라 천천히 민다
function rideBackdrop(stage) {
  const p = document.createElement('canvas'), k = game.canvasK, bw = 2500;
  p.width = Math.round(bw * k); p.height = canvas.height;
  const c = p.getContext('2d', { alpha: false });
  c.scale(k, k);
  const sky = c.createLinearGradient(0, 0, 0, H), look = RIDE_LOOK[stage.back], top = look.sky || { hill: ['#a9dcf5', '#eaf7e4'], bamboo: ['#c9ecd0', '#f1f7d8'], river: ['#f4d9b8', '#e8b48e'] }[stage.back];
  sky.addColorStop(0, top[0]); sky.addColorStop(1, top[1]);
  c.fillStyle = sky; c.fillRect(0, 0, bw, H);
  const photo = look.photo || (stage.back === 'river' ? 'story' : 'flight'), img = images['bg:' + photo];
  if (stage.back === 'sky') {
    // 겹겹이 멀어지는 산
    for (const [y, hgt, color, gap] of [[620, 210, '#b9dfe6', 430], [760, 190, '#9fd0c4', 350], [910, 170, '#86bf9d', 290]]) {
      c.fillStyle = color; c.beginPath(); c.moveTo(0, H); c.lineTo(0, y);
      for (let i = 0; i * gap < bw + gap; i++) c.quadraticCurveTo(i * gap + gap / 2, y - hgt * (0.7 + (i * 37 % 10) / 10), (i + 1) * gap, y - (i % 2) * 24);
      c.lineTo(bw + gap, H); c.fill();
    }
  } else if (stage.back === 'bamboo' || look.stalks) {
    // 대숲: 뒤로 갈수록 옅은 대나무
    for (const [gap, w, color, node] of [[74, 20, '#bfe0ac', '#a5cf90'], [128, 34, '#a3cf86', '#86b768']]) for (let i = 0; i * gap < bw; i++) {
      const x = i * gap + (i * 47) % (gap * 0.6), lean = ((i * 29) % 11 - 5) * 5;
      c.strokeStyle = color; c.lineWidth = w - (i % 3) * 4; c.beginPath(); c.moveTo(x, H); c.lineTo(x + lean, 0); c.stroke();
      c.strokeStyle = node; c.lineWidth = 6; for (let y = 60 + (i * 83) % 150; y < H; y += 190) { const xx = x + lean * (1 - y / H); c.beginPath(); c.moveTo(xx - w / 2, y); c.lineTo(xx + w / 2, y); c.stroke(); }
    }
    c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(0, 0, bw, H);
  } else if (img) {
    const s = Math.max(bw / img.width, H / img.height) * 1.02;
    c.imageSmoothingQuality = 'high';
    c.drawImage(img, (bw - img.width * s) / 2, photo === 'story' ? H - img.height * s : Math.max(H - img.height * s, -img.height * s * 0.06), img.width * s, img.height * s);
    c.fillStyle = stage.night ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.36)'; c.fillRect(0, 0, bw, H);
  } else { c.fillStyle = '#cfe6b4'; c.beginPath(); c.moveTo(0, H); c.lineTo(0, 700); c.quadraticCurveTo(600, 420, 1250, 680); c.quadraticCurveTo(1900, 440, bw, 720); c.lineTo(bw, H); c.fill(); }
  if (look.tint) { const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, look.tint[0]); g.addColorStop(1, look.tint[1]); c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = g; c.fillRect(0, 0, bw, H); c.restore(); }
  if (stage.night) {
    const g = c.createLinearGradient(0, 0, 0, H), T = NIGHT.tint;
    g.addColorStop(0, T[0]); g.addColorStop(0.5, T[1]); g.addColorStop(0.85, T[2]); g.addColorStop(1, T[3]);
    c.save(); c.globalCompositeOperation = 'multiply'; c.fillStyle = g; c.fillRect(0, 0, bw, H); c.restore();
    c.fillStyle = '#fff6d6'; for (let i = 0; i < NIGHT.stars * 1.6; i++) { circle(c, (i * 397) % bw, 20 + (i * 151) % 420, 2 + i % 3); c.fill(); }
    c.fillStyle = '#ffeeb0'; circle(c, 760, 210, 58); c.fill();
  } else { paperCloud(c, 420, 170, 1.2); paperCloud(c, 1240, 110, 0.9); paperCloud(c, 1980, 220, 1.3); }
  return p;
}

// ----- 소리: 바퀴 구르는 소리와 부딪히는 소리(잡음을 걸러서 만든다) -----
const rideSound = {
  buffer: null, roll: null,
  noise() {
    const A = sfx.ctx;
    if (!A) return null;
    if (!this.buffer) {
      this.buffer = A.createBuffer(1, A.sampleRate, A.sampleRate);
      const d = this.buffer.getChannelData(0); let s = 7;
      for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; }
    }
    return this.buffer;
  },
  burst(seconds, freq, volume, type, slide) {
    if (!settings.sound || !this.noise()) return;
    try {
      const A = sfx.ctx, t = A.currentTime, n = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
      n.buffer = this.buffer; f.type = type || 'lowpass'; f.frequency.setValueAtTime(freq, t); if (slide) f.frequency.exponentialRampToValueAtTime(slide, t + seconds);
      g.gain.setValueAtTime(Math.min(SFX_MAX_GAIN, volume * SFX_VOLUME), t); g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      n.connect(f); f.connect(g); g.connect(A.destination); n.start(t, (t * 7) % 0.5, seconds + 0.02);
    } catch (e) { /* 소리는 없어도 게임은 계속 */ }
  },
  // 굴러가는 소리: 빠를수록 크고 높게
  rolling(speed) {
    if (!settings.sound || !this.noise()) { this.stop(); return; }
    try {
      const A = sfx.ctx;
      if (!this.roll) {
        const n = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain();
        n.buffer = this.buffer; n.loop = true; f.type = 'bandpass'; f.Q.value = 0.8; g.gain.value = 0;
        n.connect(f); f.connect(g); g.connect(A.destination); n.start();
        this.roll = { n, f, g };
      }
      this.roll.g.gain.setTargetAtTime(Math.min(0.22, speed * 0.018) * SFX_VOLUME, A.currentTime, 0.06);
      this.roll.f.frequency.setTargetAtTime(110 + speed * 34, A.currentTime, 0.08);
    } catch (e) { /* 무시 */ }
  },
  stop() { if (this.roll) { try { this.roll.n.stop(); } catch (e) { /* 무시 */ } this.roll = null; } },
  play(name, power) {
    const T = (...a) => sfx.tone(...a), v = clamp(power / 10, 0.15, 1);
    if (name === 'thud') { T(120, 0.14, 'sine', 0.3 * v, 0, 55); this.burst(0.09, 700, 0.3 * v); }
    else if (name === 'straw') this.burst(0.28, 2600, 0.24 * v, 'bandpass', 900);
    else if (name === 'wood') { T(330, 0.06, 'triangle', 0.24 * v); T(210, 0.09, 'triangle', 0.2 * v, 0.04); }
    else if (name === 'jar') { [1900, 2600, 1500, 2200].forEach((f, i) => T(f, 0.09, 'triangle', 0.12, i * 0.045)); this.burst(0.2, 3800, 0.2, 'highpass'); }
    else if (name === 'crate') { [420, 280, 350, 200].forEach((f, i) => T(f, 0.08, 'triangle', 0.22, i * 0.05)); this.burst(0.18, 1100, 0.3); }
    else if (name === 'sack') { T(100, 0.16, 'sine', 0.3, 0, 60); this.burst(0.3, 1800, 0.26, 'bandpass', 700); }
    else if (name === 'hop') { T(300, 0.16, 'sine', 0.26, 0, 760); T(520, 0.1, 'triangle', 0.12, 0.05, 900); }
    else if (name === 'part') { T(640, 0.07, 'triangle', 0.24); T(400, 0.1, 'triangle', 0.22, 0.06); }
    else if (name === 'puff') this.burst(0.3, 900, 0.3, 'lowpass', 260);
    else if (name === 'splash') this.burst(0.5, 1500, 0.4, 'lowpass', 300);
    else if (name === 'flap') this.burst(0.16, 1300, 0.28, 'bandpass', 500);
    else if (name === 'spin') T(150, 0.5, 'triangle', 0.16, 0, 420);
  },
};

// ----- 스테이지 고르기 -----
RIDE_SCREENS.ridePick = {
  enter() {
    setBg('paper');
    game.mode = 'ride';
    const all = rideLoadStars(), row = el('div', 'stage-row ride-row');
    ui.append(el('h2', 'abs stages-title', RIDE_TEXT.pickTitle));
    ui.append(button('story-again', STORY.again, () => { game.storyTold = true; game.storyBack = 'ridePick'; go('story'); }, 'book'));
    for (const st of [...RIDE_STAGES, RIDE_PLAY]) {
      const open = st.free || rideOpen(st.id), card = el('button', 'stage-card ride-card' + (open ? '' : ' locked') + (st.free ? ' play' : ''));
      card.type = 'button'; card.disabled = !open; card.dataset.stage = st.id;
      const pic = el('canvas', 'ride-map');
      pic.width = 520; pic.height = 300;
      this.map(pic.getContext('2d'), st);
      const stars = el('span', 'sp-stars'), got = all[st.id] || [];
      for (let i = 0; i < 3; i++) stars.append(el('span', 'sp-star' + (got[i] ? ' on' : ''), '★'));
      const name = el('span', 'ride-name'); if (!st.free) name.append(el('span', 'sp-num', String(st.id))); name.append(el('span', '', st.name));
      card.append(pic, name); if (!st.free) card.append(stars);
      if (!open) { const lock = el('span', 'stage-lock'); lock.append(icon('lock')); card.append(lock); }
      else card.addEventListener('click', () => { sfx.play('tap'); startRide(st.id); });
      row.append(card);
    }
    ui.append(row);
    ui.append(button('ride-old', RIDE_TEXT.oldFly, () => { game.mode = 'easy'; go('stagePick'); }, 'plane'));
    ui.append(el('div', 'bubble ride-pick-bubble', TEXT.titleHello));
  },
  // 카드의 작은 길 그림: 어떤 길인지 글자 없이도 알 수 있게
  map(c, st) {
    const L = RIDE_LOOK[st.back], x0 = st.ground[1][0], x1 = st.ground[st.ground.length - 2][0], ys = st.ground.slice(1, -1).map(p => p[1]).filter(y => y > 0), lo = Math.min(...ys), hi = Math.max(...ys);
    const X = x => 10 + (x - x0) / (x1 - x0) * 500, Y = y => 250 - (y - lo) / Math.max(6, hi - lo) * 140;
    c.fillStyle = st.night ? '#4b4f8c' : '#d3eefa'; c.fillRect(0, 0, 520, 300);
    if (st.water) { c.fillStyle = '#4fb8b0'; c.fillRect(X(st.water[0]), Y(st.water[2]), X(st.water[1]) - X(st.water[0]), 300); }
    for (const w of st.winds || []) { c.strokeStyle = '#ffffff'; c.lineWidth = 9; c.lineCap = 'round'; for (const k of [0.25, 0.75]) { const x = X(w[0] + (w[1] - w[0]) * k); c.beginPath(); c.moveTo(x, 235); c.lineTo(x, 95); c.moveTo(x - 16, 118); c.lineTo(x, 95); c.lineTo(x + 16, 118); c.stroke(); } }
    for (const b of st.bridges || []) { c.strokeStyle = C.ink; c.lineWidth = 15; c.setLineDash([20, 5]); c.beginPath(); c.moveTo(X(b[0]), Y(b[2])); c.lineTo(X(b[1]), Y(b[2])); c.stroke(); c.strokeStyle = '#c99560'; c.lineWidth = 8; c.stroke(); c.setLineDash([]); }
    c.beginPath(); c.moveTo(0, 300); c.lineTo(0, Y(st.ground[1][1]));
    for (const [x, y] of st.ground.slice(1, -1)) c.lineTo(X(x), Math.min(296, Y(y)));
    c.lineTo(520, Y(st.ground[st.ground.length - 2][1])); c.lineTo(520, 300); c.closePath(); fillStroke(c, L.grass, 6);
    c.save(); c.translate(X(st.slot.x + 2), Y(rideHeight(st, st.slot.x + 2)) - 40); for (const [k, x, y] of [['frame', -22, 0], ['frame', 22, 0], ['cockpit', 0, -40], ['wheel', -22, 26], ['wheel', 22, 26]]) { c.save(); c.translate(x, y); drawPart(c, k, 44); c.restore(); } c.restore();
    if (st.free) { star5(c, 440, 60, 34, '#f0b400'); star5(c, 370, 90, 24, C.orange); return; }
    const gx = X(st.goal), gy = Y(rideHeight(st, st.goal)); c.fillStyle = C.ink; c.fillRect(gx - 3, gy - 78, 6, 78); c.beginPath(); c.moveTo(gx + 3, gy - 78); c.lineTo(gx + 50, gy - 60); c.lineTo(gx + 3, gy - 42); c.closePath(); fillStroke(c, C.orange, 5);
    // 새로 나오는 부품
    st.fresh.forEach((k, i) => { c.save(); c.translate(460 - i * 90, 56); circle(c, 0, 0, 44); fillStroke(c, C.paper, 5); drawPart(c, k, 66, { spin: 0.5 }); c.restore(); });
  },
  draw() { drawBg(); drawHamo(ctx, 'build', 130, 985, 170, 180); },
};
function rideHeight(stage, x) { const g = stage.ground; for (let i = 0; i + 1 < g.length; i++) if (x >= g[i][0] && x <= g[i + 1][0]) return g[i][1] + (g[i + 1][1] - g[i][1]) * (x - g[i][0]) / (g[i + 1][0] - g[i][0]); return g[0][1]; }
function startRide(id) {
  game.mode = 'ride'; game.rideStage = id;
  game.rideGrids = game.rideGrids || {}; game.rideSeen = game.rideSeen || new Set();
  go('ride');
}

// ----- 조립하고 달리는 화면 -----
RIDE_SCREENS.ride = {
  animated: true,
  enter() {
    this.stage = game.rideStage ? RIDE_STAGES[game.rideStage - 1] : RIDE_PLAY;
    this.grid = (game.rideGrids[this.stage.id] || rideGrid(this.stage.start)).map(r => r.slice());
    this.G = rideGround(this.stage.ground);
    this.look = RIDE_LOOK[this.stage.back];
    if (this.backFor !== this.stage.id || this.backK !== game.canvasK) { this.back = rideBackdrop(this.stage); this.backFor = this.stage.id; this.backK = game.canvasK; }
    this.makeDecor();
    this.warm();
    ui.className = 'collecting';
    this.box = el('div'); ui.append(this.box);
    this.ride = null; this.drag = null; this.selected = null; this.tries = 0; this.last = 0; this.shake = 0;
    this.bits = []; this.pops = [];
    this.cam = { x: this.stage.goal, y: this.G.heightAt(this.stage.goal) + 3, z: 60, cy: 600 };
    this.result = null;
    if (this.stage.free || game.rideSeen.has(this.stage.id)) { this.build(); this.snap(); if (this.stage.free) this.say(this.stage.say); }
    else {
      game.rideSeen.add(this.stage.id);
      this.phase = 'look'; this.lookAt = performance.now();
      this.say([RIDE_TEXT.lookHint]);
    }
  },
  leave() { rideSound.stop(); clearTimeout(this.sayTimer); if (this.ghost) { this.ghost.remove(); this.ghost = null; } },
  // 달리다가 끊기지 않게 쓸 그림을 미리 만들어 둔다
  warm() {
    const st = this.stage, spare = document.createElement('canvas').getContext('2d');
    for (const key of Object.keys(st.parts)) ridePartArt(key);
    if (st.parts.wing) { rideWingFolded(); rideWingOpen(); }
    rideAyoTop(); rideAyoAll(); rideSound.noise();
    for (const [key] of ridePropList(st)) ridePropArt(key);
    ridePropArt('plank');
    for (const kind of this.look.decor) rideDecorArt(kind, st.night);
    if (st.baks) for (const open of [0, 1]) drawBak(spare, 62, open, BAK.cheers[0]);
    if (st.lanterns) for (let i = 0; i < 6; i++) lanternImage(i % 3, i > 2);
  },
  makeDecor() {
    const st = this.stage, G = this.G, kinds = this.look.decor;
    this.decor = [];
    for (let x = st.ground[1][0] + 1, i = 0; x < st.ground[st.ground.length - 2][0]; x += 2.1 + (i * 37 % 10) * 0.23, i++) {
      if ((!st.free && Math.abs(x - st.goal) < 3.2) || (st.bridges || []).some(b => x > b[0] - 0.5 && x < b[1] + 0.5) || (x > st.slot.x - 1 && x < st.slot.x + st.cols + 1)) continue;
      const a = G.heightAt(x - 0.6), b = G.heightAt(x + 0.6);
      if (Math.abs(a - b) > 0.8 || a < (st.water ? st.water[2] + 0.5 : 0.5)) continue;
      this.decor.push({ kind: kinds[(i * 7) % kinds.length], x, y: Math.min(a, b), s: 0.8 + (i * 13 % 7) * 0.07 });
    }
  },

  // ----- 하모가 차례로 하는 말 -----
  say(lines, hold) {
    clearTimeout(this.sayTimer);
    if (this.bubble) { this.bubble.remove(); this.bubble = null; }
    this.lines = lines.slice();
    if (!this.lines.length) return;
    const b = this.bubble = el('div', 'bubble ride-bubble'), next = () => {
      this.lines.shift();
      if (!this.lines.length) { if (this.bubble === b) { b.remove(); this.bubble = null; } return; }
      b.textContent = this.lines[0]; wait();
    }, wait = () => { clearTimeout(this.sayTimer); if (!hold) this.sayTimer = setTimeout(() => { if (game.screen === 'ride' && this.bubble === b) next(); }, (BUILD_TALK.baseSeconds + this.lines[0].length * BUILD_TALK.perLetter) * 1000); };
    b.textContent = this.lines[0];
    b.addEventListener('click', () => { if (!hold) next(); });
    ui.append(b); wait();
  },

  // ----- 조립: 지형 위 출발 자리에서 -----
  build() {
    const T = RIDE_TEXT, st = this.stage;
    this.phase = 'build'; this.ride = null; this.result = null; this.bits = []; this.pops = []; this.buttons = null;
    rideSound.rolling(0);
    this.box.replaceChildren();
    const tray = this.tray = el('div', 'part-tray ride-tray' + (Object.keys(st.parts).length > 6 ? ' many' : ''));
    for (const key of PART_ORDER) {
      if (st.parts[key] === undefined) continue;
      const item = el('div', 'tray-item' + (st.fresh.includes(key) && !rideUsed(this.grid, key) ? ' talking' : '')), pic = el('canvas');
      pic.width = pic.height = 136;
      const c = pic.getContext('2d'); c.translate(68, 68); drawPart(c, key, 112, { spin: 0.5 });
      item.dataset.key = key;
      item.append(pic, el('span', 'name', PARTS[key].name), el('span', 'count'));
      tray.append(item);
    }
    this.box.append(tray);
    this.box.append(button('ride-clear', T.clear, () => { this.grid = rideGrid(st.start); this.changed(); }, 'retry'));
    this.box.append(button('ride-rec' + (this.tries >= 2 ? ' pulse' : ''), T.recommend, () => { this.grid = rideGrid(st.recommend); this.selected = null; this.changed(); sfx.play('good'); this.say([T.ready]); }, 'star'));
    this.goBtn = button('primary ride-go', T.go, () => this.start(), 'check');
    this.box.append(this.goBtn);
    this.changed();
  },
  // 길 훑어보기가 끝나거나 건너뛰면 하모가 이야기한다
  endLook() { this.build(); this.say(game.storyTold ? this.stage.say : [STORY.short, ...this.stage.say]); game.storyTold = true; },
  left(key) { return this.stage.parts[key] - rideUsed(this.grid, key); },
  changed() {
    game.rideGrids[this.stage.id] = this.grid.map(r => r.slice());
    if (this.phase !== 'build') return;
    for (const item of this.tray.children) {
      const key = item.dataset.key, n = this.left(key);
      item.classList.toggle('selected', this.selected === key);
      item.classList.toggle('empty', n <= 0);
      if (n < this.stage.parts[key]) item.classList.remove('talking');
      item.querySelector('.count').textContent = String(n);
    }
  },
  cellAt(x, y) {
    const st = this.stage, w = this.world(x, y), c = Math.floor(w.x - st.slot.x), r = st.rows - 1 - Math.floor(w.y - st.slot.y);
    return c >= 0 && c < st.cols && r >= 0 && r < st.rows ? { r, c } : null;
  },
  pointerDown(x, y, e) {
    if (this.phase === 'look') { this.endLook(); return; }
    if (this.phase !== 'build' || this.drag || e.target.closest('.bubble')) return;
    const item = e.target.closest('.tray-item'), cell = item ? null : this.cellAt(x, y);
    const key = item ? item.dataset.key : cell && this.grid[cell.r][cell.c];
    if (!item && !cell) return;
    this.drag = { id: e.pointerId, key, item: !!item, cell, x, y, moved: false };
  },
  onMove(e, p) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) > 16 && d.key && (!d.item || this.left(d.key) > 0)) {
      d.moved = true;
      if (!d.item) { this.grid[d.cell.r][d.cell.c] = null; }
      const g = this.ghost = el('canvas', 'drag-ghost'); g.width = g.height = 168;
      const c = g.getContext('2d'); c.translate(84, 84); drawPart(c, d.key, 150, { spin: 0.5 });
      ui.append(g);
    }
    if (d.moved) { this.ghost.style.left = rem(p.x - 80); this.ghost.style.top = rem(p.y - 80); this.over = this.cellAt(p.x, p.y); }
  },
  onUp(e, p) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.endDrag();
    if (d.moved) {
      const to = this.cellAt(p.x, p.y);
      if (to) {
        const was = this.grid[to.r][to.c];
        this.grid[to.r][to.c] = d.key;
        if (was && !d.item) this.grid[d.cell.r][d.cell.c] = was; // 자리 바꾸기
        this.snapOn(to);
      } else sfx.play('tap');
    } else if (d.item) {
      if (this.left(d.key) <= 0) { sfx.play('empty'); this.say([RIDE_TEXT.usedUp]); }
      else { this.selected = this.selected === d.key ? null : d.key; sfx.play('tap'); if (this.selected && !game.tutSeen.has('part:' + d.key)) { game.tutSeen.add('part:' + d.key); this.say([RIDE_TEXT.intro[d.key]]); } }
    } else if (d.cell) {
      const { r, c } = d.cell;
      if (this.selected && this.selected !== d.key) { this.grid[r][c] = this.selected; this.snapOn(d.cell); if (this.left(this.selected) <= 0) this.selected = null; }
      else if (d.key) { this.grid[r][c] = null; sfx.play('tap'); }
      else { sfx.play('empty'); this.say([RIDE_TEXT.pickFirst]); this.tray.classList.remove('flash'); void this.tray.offsetWidth; this.tray.classList.add('flash'); }
    }
    this.changed();
  },
  snapOn(cell) { rideSound.play('wood', 7); this.stuckOn = { ...cell, at: performance.now() }; },
  onCancel(e) { const d = this.drag; if (!d || d.id !== e.pointerId) return; if (d.moved && !d.item) this.grid[d.cell.r][d.cell.c] = d.key; this.endDrag(); this.changed(); },
  endDrag() { this.drag = null; this.over = null; if (this.ghost) { this.ghost.remove(); this.ghost = null; } },
  onKey(e) {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (document.activeElement) document.activeElement.blur(); if (e.repeat) return; if (this.phase === 'look') this.endLook(); else if (this.phase === 'build') this.start(); return; }
    if (this.phase === 'run' && this.buttons) { if (/^[1-4]$/.test(e.key) && !e.repeat) { const k = [...this.buttons.keys()][e.key - 1]; if (k) this.press(k); } if (e.key === 'r' || e.key === 'R' || e.key === 'ㄱ') this.again(); }
  },

  // ----- 출발과 조종 -----
  start() {
    if (!rideUsed(this.grid, 'cockpit')) { sfx.play('empty'); this.goBtn.classList.remove('shake'); void this.goBtn.offsetWidth; this.goBtn.classList.add('shake'); this.say([RIDE_TEXT.noCockpit]); return; }
    if (this.drag) return;
    this.say([]);
    this.ride = createRide(this.stage, this.grid);
    this.bakAt = new Map(); this.litAt = []; this.strawed = false;
    this.slowUntil = 0; this.slowAt = -9999;
    this.phase = 'run'; this.acc = 0; this.runFrom = performance.now(); this.selected = null; this.shownWon = false; this.ayoLag = { x: 0, y: 0, vx: 0, vy: 0 };
    sfx.play('launch');
    this.box.replaceChildren(button('rebuild-btn ride-again', RIDE_TEXT.rebuild, () => this.again(), 'retry'));
    this.againBtn = this.box.firstChild;
    const row = el('div', 'ride-btns');
    this.buttons = new Map();
    this.btnRow = row;
    if (rideCanHop(this.ride)) this.addButton('hop');
    for (const key of RIDE_KEYS) if (rideParts(this.ride, key).length) this.addButton(key);
    this.box.append(row);
  },
  addButton(key) {
    const b = el('button', 'ride-btn'), pic = el('canvas'); b.type = 'button';
    pic.width = pic.height = 200;
    b.append(pic, el('span', '', RIDE_TEXT.buttons[key]));
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (key === 'bellows') try { b.setPointerCapture(e.pointerId); } catch (err) { /* 못 잡아도 누르기는 된다 */ } this.press(key); });
    if (key === 'bellows') for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(type, () => { if (this.ride) rideRelease(this.ride); });
    this.btnRow.append(b); this.buttons.set(key, b);
    b.pic = pic.getContext('2d'); b.look = ''; this.paintButton(b, key, false, 1);
  },
  paintButton(b, key, on, left) {
    const step = Math.ceil(left * 30), look = on + '/' + step;
    if (b.look === look) return;
    b.look = look;
    const c = b.pic;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 200, 200); c.translate(100, 100);
    circle(c, 0, 0, 95); fillStroke(c, '#d9d3c4', 6);
    if (step > 0) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 91, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * step / 30); c.closePath(); c.fillStyle = on ? '#f28c38' : '#8cc859'; c.fill(); }
    circle(c, 0, 0, 73); c.fillStyle = on ? '#ffc983' : C.paper; c.fill();
    c.translate(0, -16);
    if (key === 'hop') { drawAyo(c, 0, 4, 92); c.strokeStyle = C.orangeDark; c.lineWidth = 8; c.lineCap = 'round'; for (const x of [-50, 50]) { c.beginPath(); c.moveTo(x, 26); c.lineTo(x, -14); c.moveTo(x - 10, -3); c.lineTo(x, -14); c.lineTo(x + 10, -3); c.stroke(); } }
    else drawPart(c, key, 92, { spin: 0.4 });
  },
  press(key) {
    if (this.phase !== 'run' || this.result) return;
    if (!(key === 'bellows' ? ridePuff(this.ride) : rideToggle(this.ride, key))) { sfx.play('empty'); return; }
    if (key === 'hop' || key === 'bellows') return; // 소리는 뛰거나 뿜을 때 난다
    if (this.ride.on[key]) rideSound.play(key === 'wing' ? 'flap' : key === 'rotor' ? 'spin' : 'puff', 8);
    else rideSound.play('flap', 5);
  },
  again() {
    if (this.phase !== 'run') return;
    this.keep(); this.say([]);
    if (!this.ride.won) this.tries++;
    this.build();
    this.quick = performance.now();
  },
  // 결과를 안 보고 돌아가도 얻은 별은 남긴다
  keep() { const s = rideStars(this.stage, this.ride); return s.some(Boolean) ? rideSaveStars(this.stage.id, s) : { merged: rideLoadStars()[this.stage.id] || [false, false, false], fresh: [false, false, false] }; },

  // ----- 도착 -----
  showResult() {
    const T = RIDE_TEXT, st = this.stage, R = this.ride, stars = rideStars(st, R), saved = this.keep();
    this.result = { at: performance.now() };
    this.say([]);
    this.box.replaceChildren();
    const sheet = el('div', 'sheet ride-result'), row = el('div', 'star-row');
    sheet.append(el('h2', '', R.rolled ? T.rolled : T.arrived));
    st.stars.forEach((k, i) => {
      const cell = el('div', 'star-cell' + (stars[i] ? ' on' : '') + (saved.fresh[i] ? ' fresh' : '') + (!stars[i] && saved.merged[i] ? ' before' : ''));
      cell.append(el('span', 'big-star', '★'), el('span', 'star-text', T.star[k].replace('{n}', st.time)));
      row.append(cell);
    });
    sheet.append(row);
    const extra = el('div', 'extra-row' + (st.lanterns ? ' two' : '')), more = [];
    if (st.baks) { const cell = el('div', 'extra-cell'); cell.append(bakRow('extra-pic', st.baks.length, new Set(R.baks)), el('span', '', BAK.result.replace('{n}', R.baks.length).replace('{all}', st.baks.length))); extra.append(cell); if (R.baks.length) more.push(BAK.read.replace('{n}', R.baks.length)); }
    if (st.lanterns) { const cell = el('div', 'extra-cell'); cell.append(lanternRow('extra-pic', st.lanterns.length, R.lit), el('span', '', LANTERN.result.replace('{n}', R.lit).replace('{all}', st.lanterns.length))); extra.append(cell); if (R.lit) more.push(LANTERN.read.replace('{n}', R.lit)); }
    sheet.append(extra);
    this.box.append(sheet);
    const b = el('div', 'bubble ride-fact');
    b.append(el('p', '', st.fact)); if (saved.fresh.some(Boolean)) b.append(el('p', 'cheer', saved.merged.every(Boolean) ? STAGE_MODE_TEXT.allStars : STAGE_MODE_TEXT.newStar));
    if (more.length) b.dataset.more = more.join(' ');
    this.box.append(b);
    this.box.append(button('primary c-retry', T.rebuild, () => this.again(), 'retry'), button('c-quiz', TEXT.toQuiz, () => go('quiz'), 'quiz'));
    if (st.id < RIDE_STAGES.length) this.box.append(button('primary c-other', T.next, () => startRide(st.id + 1), 'next'));
    else this.box.append(button('c-other', T.pick, () => go('ridePick'), 'star'));
    this.box.append(el('p', 'abs result-note ride-note', TEXT.resultNote));
    sfx.play('win');
  },
};

// ----- 카메라와 그리기 -----
Object.assign(RIDE_SCREENS.ride, {
  world(x, y) { const k = this.cam; return { x: k.x + (x - W / 2) / k.z, y: k.y - (y - k.cy) / k.z }; },
  X(x) { return W / 2 + (x - this.cam.x) * this.cam.z; },
  Y(y) { return this.cam.cy - (y - this.cam.y) * this.cam.z; },
  // 지금 보고 싶은 곳
  target(now) {
    const st = this.stage, K = RIDE_CAM, home = { x: st.slot.x + st.cols / 2, y: st.slot.y + st.rows / 2, z: K.build, cy: 500 };
    if (this.phase === 'build') return home;
    if (this.phase === 'look') {
      const t = clamp((now - this.lookAt - 500) / (K.lookSeconds * 1000), 0, 1), k = t * t * (3 - 2 * t), x = st.goal + (home.x - st.goal) * k;
      return { x, y: (this.G.heightAt(x - 4) + this.G.heightAt(x) + this.G.heightAt(x + 4)) / 3 + 3, z: 56 + (K.build - 56) * Math.max(0, k * 3 - 2), cy: 600 };
    }
    const A = rideAyo(this.ride), b = rideAyoBody(this.ride), sp = Math.hypot(b.vx, b.vy), f = clamp(sp / K.fastAt, 0, 1);
    // 높이 날수록 아래쪽(강, 내릴 곳)이 더 보이게
    const w = st.water, over = w && A.x > w[0] && A.x < w[1], floor = over ? w[2] : this.G.heightAt(A.x), up = clamp((A.y - floor - 3) / 9, 0, 1);
    return { x: A.x + clamp(b.vx * K.ahead, -4, 5) + 1.4, y: A.y + clamp(b.vy * 0.16, -2.2, 1), z: (K.slow + (K.fast - K.slow) * f) * (1 - 0.1 * up), cy: 560 - 160 * up, ...(over && st.lanterns && !this.ride.won ? this.riverView(A, b, w) : null) };
  },
  // 물이 화면 아래쪽에 오도록: 유등이 켜지는 것이 보이게
  riverView(A, b, w) {
    const deep = Math.max(3.5, A.y - w[2]), z = clamp(640 / deep, 50, 88), cy = clamp(960 - deep * z, 250, 560);
    return { x: A.x + 0.6, y: A.y, z, cy };
  },
  snap() { Object.assign(this.cam, this.target(performance.now())); },
  moveCam(now, dt) {
    const t = this.target(now), c = this.cam, quick = this.phase === 'build' ? 9 : this.phase === 'look' ? 6 : 5;
    const k = 1 - Math.exp(-quick * dt), kz = 1 - Math.exp(-(this.phase === 'run' ? 2.6 : quick) * dt);
    c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * (1 - Math.exp(-(quick * 0.8) * dt)); c.z += (t.z - c.z) * kz; c.cy += (t.cy - c.cy) * k;
    const G = this.G, half = W / 2 / c.z;
    c.x = clamp(c.x, G.x0 + half, G.x1 - half);
  },

  draw(now) {
    const dt = this.last ? clamp((now - this.last) / 1000, 0, 0.05) : 0;
    this.last = now;
    if (this.phase === 'look' && now - this.lookAt > RIDE_CAM.lookSeconds * 1000 + 900) this.endLook();
    if (this.phase === 'run') this.advance(now, dt);
    this.moveCam(now, dt);
    this.shake *= Math.exp(-9 * dt);
    const sx = Math.sin(now / 17) * this.shake, sy = Math.cos(now / 23) * this.shake;
    // 먼 배경
    const G = this.G, far = clamp((this.cam.x - G.x0) / (G.x1 - G.x0), 0, 1), bx = Math.round(far * (this.back.width - canvas.width));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.back, bx, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    resetTransform(ctx);
    ctx.translate(sx, sy);
    this.drawBackThings(now);
    this.drawGroundShape();
    this.drawWinds(now);
    this.drawTargets(now);
    if (this.phase === 'run') { this.drawProps(this.ride.bodies); this.drawCraft(now); }
    else this.drawStageProps();
    this.drawWater(now);
    if (this.phase === 'build') this.drawSlot(now);
    this.drawBits(dt);
    resetTransform(ctx);
    this.drawPops(now);
    if (this.phase === 'run') this.drawHud(now);
    if (this.bubble) drawHamo(ctx, 'story', 408, 84, 120, 126);
    if (this.result) drawHamo(ctx, 'best', 320, 716, 170, 180);
  },

  // 계산을 앞으로 돌리고, 일어난 일에 소리와 조각을 붙인다
  advance(now, dt) {
    const R = this.ride;
    // 크게 부서지면 잠깐 느려진다(계산 간격은 그대로라 결과는 같다)
    const slow = now < (this.slowUntil || 0) ? RIDE_CAM.slowTo : 1;
    this.acc += dt * slow;
    while (this.acc >= RIDE_DT) { stepRide(R); this.acc -= RIDE_DT; }
    for (const e of R.events) this.happen(e, now);
    R.events.length = 0;
    const b = rideAyoBody(R), rolling = R.parts.some(p => p.key === 'wheel' && p.rolled === R.step - 1 && p.body === b);
    rideSound.rolling(rolling && !this.result ? Math.hypot(b.vx, b.vy) : 0);
    // 풀무·날개 버튼 상태
    if (rideCanHop(R) && !this.result && !this.buttons.has('hop')) this.addButton('hop'); // 아요가 혼자 남으면 폴짝 뛸 수 있다
    for (const [key, el0] of this.buttons || []) {
      if (key === 'hop') { const k = clamp((R.t - R.hopAt) / RIDE.hopWait, 0, 1); this.paintButton(el0, key, false, k); el0.classList.toggle('hint', !!R.ayo && !R.won && !R.stuck); continue; }
      const has = rideParts(R, key).length > 0, g = R.gauge[key];
      el0.classList.toggle('on', R.on[key]);
      el0.classList.toggle('gone', !has || g === 0);
      this.paintButton(el0, key, !!R.on[key], g !== undefined ? g / rideGauge(this.stage, key) : 1);
    }
    if (this.pulsed && !R.stuck) { this.pulsed = false; this.againBtn.classList.remove('pulse'); } // 멈췄다가 다시 움직이면
    // 아요는 조종석 안에서 흔들린다
    const L = this.ayoLag;
    if (!R.ayo) { const ax = dt ? (b.vx - (L.pvx || 0)) : 0, ay = dt ? (b.vy - (L.pvy || 0)) : 0; L.pvx = b.vx; L.pvy = b.vy; L.vx += -ax * 0.35 - L.x * 170 * dt - L.vx * 9 * dt; L.vy += -ay * 0.35 - L.y * 170 * dt - L.vy * 9 * dt; L.x = clamp(L.x + L.vx * dt, -0.14, 0.14); L.y = clamp(L.y + L.vy * dt, -0.12, 0.16); }
    if (R.won && !this.result && R.t - R.wonAt > 1.7) this.showResult();
  },
  happen(e, now) {
    const T = RIDE_TEXT.pops;
    if (e.type === 'bump') {
      if (now - (this.bumpAt || 0) > 70) {
        this.bumpAt = now;
        rideSound.play(e.key === 'straw' ? 'straw' : ['crate', 'frame', 'wing', 'jar', 'plank'].includes(e.key) ? 'wood' : 'thud', e.v * 1.4);
        if (e.v > 4) this.shake = Math.min(16, Math.max(this.shake, (e.v - 3) * 1.7 * RIDE_CAM.shake));
        this.puff(e.x, e.y, e.key === 'straw' ? 'straw' : 'dust', Math.min(6, 1 + e.v * 0.5));
      }
      if (e.key === 'straw' && !this.strawed) { this.strawed = true; this.pop(e.x, e.y + 1.6, T.straw, now); }
    } else if (e.type === 'smash') { rideSound.play(e.key, 8); this.puff(e.x, e.y, e.key, 7); this.shake = Math.max(this.shake, 6); this.pop(e.x, e.y + 1, T[e.key], now); }
    else if (e.type === 'part') { rideSound.play('part', 8); this.puff(e.x, e.y, 'dust', 4); this.shake = Math.max(this.shake, 11); this.pop(e.x, e.y + 0.8, T.part, now); if (now - this.slowAt > 2500 && !this.ride.won) { this.slowAt = now; this.slowUntil = now + RIDE_CAM.slowFor * 1000; } }
    else if (e.type === 'hop') { rideSound.play('hop', 7); this.puff(e.x, e.y, 'dust', 4); }
    else if (e.type === 'crack') { if (now - (this.crackAt || 0) > 90) { this.crackAt = now; rideSound.play('wood', 6); } }
    else if (e.type === 'fall') { if (now - (this.fallAt || 0) > 120) { this.fallAt = now; rideSound.play('crate', 6); } this.puff(e.x, e.y, 'dust', 2); }
    else if (e.type === 'roll') { rideSound.play('thud', 6); this.pop(e.x, e.y + 1, T.roll, now); }
    else if (e.type === 'out') { sfx.play('laugh'); this.pop(e.x, e.y + 1.2, T.out, now); }
    else if (e.type === 'puff') { rideSound.play('puff', 6); for (let i = 0; i < 3; i++) this.bits.push({ x: e.x - Math.cos(e.v) * 0.5, y: e.y - Math.sin(e.v) * 0.5 + (i - 1) * 0.12, vx: -Math.cos(e.v) * (4 + i * 1.5), vy: -Math.sin(e.v) * 4 + (i - 1) * 0.8, g: 0, t: 0, life: 0.45, size: 0.16 + i * 0.04, grow: 0.6, color: '#ffffff', round: true }); }
    else if (e.type === 'box') { sfx.play('good'); this.boxAt = now; this.pop(e.x, e.y + 1, T.box, now); }
    else if (e.type === 'bak') { sfx.play('bak'); this.bakAt.set(e.v, now); speak(BAK.pop + ' ' + BAK.cheers[e.v % 3] + '!'); this.pop(e.x, e.y + 1.4, BAK.pop, now); }
    else if (e.type === 'lantern') { sfx.play('lantern'); this.litAt[e.v - 1] = now; }
    else if (e.type === 'splash') { rideSound.play('splash', 8); this.puff(e.x, e.y, 'water', 8); }
    else if (e.type === 'won') { sfx.play('win'); this.pop(e.x, e.y + 1.8, RIDE_TEXT.arrived, now); this.puff(e.x, e.y + 1, 'party', 12); if (this.bubble) this.say([]); this.againBtn.classList.remove('pulse'); }
    else if (e.type === 'stuck' && this.stage.free) { this.laughAt = now; this.pulsed = true; this.againBtn.classList.add('pulse'); }
    else if (e.type === 'stuck') { sfx.play('laugh'); this.laughAt = now; this.againBtn.classList.add('pulse'); this.say([!this.ride.built ? RIDE_TEXT.needParts : e.v ? RIDE_TEXT.wet + ' ' + this.stage.tip : this.stage.tip], true); }
  },
  pop(x, y, text, at) { this.pops = this.pops.filter(q => q.text !== text); this.pops.push({ x, y, text, at }); if (this.pops.length > 4) this.pops.shift(); },
  // 작은 조각: 먼지, 짚, 옹기 조각, 물방울(개수를 적게)
  puff(x, y, kind, n) {
    const colors = { dust: ['#e6d3a9', '#d9c08c'], sack: ['#fff6dc', '#e3cf9f'], straw: ['#efc75e', '#d9a93c'], jar: ['#8a4b32', '#a4603f'], crate: ['#c99560', '#8a5f38'], water: ['#bfeeea', '#ffffff'], party: BAK_COLORS }[kind];
    for (let i = 0; i < n && this.bits.length < 60; i++) {
      const a = Math.PI * (0.12 + 0.76 * ((i * 5 + 2) % 9) / 9), v = (kind === 'dust' ? 1.6 : 4) + (i % 3) * 1.1;
      this.bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: kind === 'dust' ? 2 : 11, t: 0, life: kind === 'dust' ? 0.5 : 0.9, size: kind === 'dust' ? 0.13 : 0.12 + (i % 3) * 0.05, grow: kind === 'dust' ? 0.35 : 0, color: colors[i % colors.length], round: kind === 'dust' || kind === 'water', a: i, w: i % 2 ? 9 : -9 });
    }
  },
  drawBits(dt) {
    const z = this.cam.z;
    this.bits = this.bits.filter(b => (b.t += dt) < b.life);
    for (const b of this.bits) {
      b.vy -= b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      const s = (b.size + b.grow * b.t) * z;
      ctx.globalAlpha = Math.min(1, (b.life - b.t) / b.life * 1.6);
      ctx.fillStyle = b.color;
      if (b.round) { circle(ctx, this.X(b.x), this.Y(b.y), s); ctx.fill(); }
      else { ctx.save(); ctx.translate(this.X(b.x), this.Y(b.y)); ctx.rotate(b.a + b.w * b.t); ctx.fillRect(-s, -s * 0.5, s * 2, s); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(-s, -s * 0.5, s * 2, s); ctx.restore(); }
    }
    ctx.globalAlpha = 1;
  },
  drawPops(now) {
    this.pops = this.pops.filter(q => now - q.at < 850);
    for (const q of this.pops) {
      const k = clamp((now - q.at) / 850, 0, 1), s = k < 0.15 ? 0.6 + k / 0.15 * 0.5 : 1.1 - Math.min(0.1, (k - 0.15));
      ctx.save(); ctx.globalAlpha = Math.min(1, (1 - k) * 2.5);
      ctx.translate(clamp(this.X(q.x), 160, W - 160), clamp(this.Y(q.y), 210, 900) - k * 50); ctx.scale(s, s); ctx.rotate(-0.06);
      ctx.fillStyle = C.orangeDark; ctx.font = '900 84px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      haloText(ctx, q.text, 0, 0); ctx.restore();
    }
  },
  stamp(img, x, y, scale, a) {
    const k = this.cam.z / RIDE_UNIT * (scale || 1), w = img.width * k, h = img.height * k, sx = this.X(x), sy = this.Y(y);
    if (sx < -w || sx > W + w || sy < -h || sy > H + h) return;
    if (!a) { ctx.drawImage(img, sx - w / 2, sy - h / 2, w, h); return; }
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(-a); ctx.drawImage(img, -w / 2, -h / 2, w, h); ctx.restore();
  },
  // 뒤쪽: 나무·대나무, 도착 자리
  drawBackThings(now) {
    for (const d of this.decor) { const img = rideDecorArt(d.kind, this.stage.night); this.stamp(img, d.x, d.y + (img.height / RIDE_UNIT / 2 - 0.12) * d.s, d.s); }
    this.drawBridgePosts();
    if (this.stage.free) return;
    const st = this.stage, gx = st.goal, gy = this.G.heightAt(gx), z = this.cam.z, X = this.X(gx + 1.5), Y = this.Y(gy);
    if (X < -500 || X > W + 500) return;
    ctx.lineCap = 'round'; ctx.strokeStyle = C.ink; ctx.lineWidth = z * 0.2; ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X, Y - z * 4.6); ctx.stroke();
    ctx.strokeStyle = C.bamboo; ctx.lineWidth = z * 0.11; ctx.stroke(); ctx.lineCap = 'butt';
    const w = Math.sin(now / 260) * z * 0.12;
    ctx.beginPath(); ctx.moveTo(X, Y - z * 4.5); ctx.quadraticCurveTo(X + z * 1.2, Y - z * 4.7 + w, X + z * 2.5, Y - z * 4.4 - w); ctx.lineTo(X + z * 2.5, Y - z * 3.1 - w); ctx.quadraticCurveTo(X + z * 1.2, Y - z * 3.4 + w, X, Y - z * 3.2); ctx.closePath(); fillStroke(ctx, C.orange, 5);
    ctx.fillStyle = '#ffffff'; ctx.font = `900 ${Math.round(z * 0.82)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = z * 0.1; ctx.strokeStyle = C.ink; ctx.strokeText(RIDE_TEXT.goal, X + z * 1.25, Y - z * 3.85); ctx.fillText(RIDE_TEXT.goal, X + z * 1.25, Y - z * 3.85);
    const won = this.ride && this.ride.won, hop = won ? Math.abs(Math.sin(now / 130)) * z * 0.5 : Math.abs(Math.sin(now / 520)) * z * 0.06;
    drawHamo(ctx, 'title', X + z * 2.6, Y - z * 1.2 - hop, z * 2.6, z * 2.6);
  },
  drawGroundShape() {
    const g = this.G.points, L = this.look, z = this.cam.z, x0 = this.world(0, 0).x - 1, x1 = this.world(W, 0).x + 1;
    ctx.beginPath();
    let first = true, i0 = 0;
    while (i0 + 1 < g.length - 1 && g[i0 + 1][0] < x0) i0++;
    let last = 0;
    for (let i = i0; i < g.length; i++) { const X = this.X(g[i][0]), Y = this.Y(g[i][1]); if (first) { ctx.moveTo(X, H + 60); ctx.lineTo(X, Y); first = false; } else ctx.lineTo(X, Y); last = X; if (g[i][0] > x1) break; }
    ctx.lineTo(last, H + 60); ctx.closePath();
    ctx.fillStyle = L.soil; ctx.fill();
    ctx.save(); ctx.clip();
    // 흙 속 돌멩이
    ctx.fillStyle = L.pebble;
    for (let i = Math.floor(x0 / 1.7); i < x1 / 1.7; i++) { const x = i * 1.7 + (i * 31 % 7) * 0.1, d = 1 + ((i * 53 % 9) + 9) % 9 * 0.42; ctx.beginPath(); ctx.ellipse(this.X(x), this.Y(this.G.heightAt(x) - d), z * (0.12 + (((i * 17) % 5) + 5) % 5 * 0.03), z * 0.09, 0, 0, Math.PI * 2); ctx.fill(); }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = L.dark; ctx.lineWidth = z * 0.78;
    this.groundLine(i0, x1); ctx.stroke();
    ctx.strokeStyle = L.grass; ctx.lineWidth = z * 0.56; ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = C.ink; ctx.lineWidth = Math.max(4, z * 0.065); this.groundLine(i0, x1); ctx.stroke();
    // 풀 포기
    ctx.beginPath();
    for (let i = Math.ceil(x0 / 1.3); i < x1 / 1.3; i++) { const x = i * 1.3 + (i * 37 % 5) * 0.12, y = this.G.heightAt(x); if (Math.abs(this.G.heightAt(x + 0.2) - y) > 0.3 || y < 0) continue; const X = this.X(x), Y = this.Y(y); ctx.moveTo(X - z * 0.1, Y - z * 0.17); ctx.lineTo(X, Y); ctx.lineTo(X + z * 0.02, Y - z * 0.24); ctx.moveTo(X, Y); ctx.lineTo(X + z * 0.13, Y - z * 0.15); }
    ctx.strokeStyle = L.dark; ctx.lineWidth = Math.max(3, z * 0.05); ctx.stroke();
    // 도착 돗자리
    const s = this.stage, gx = s.goal, y = this.Y(this.G.heightAt(gx)), X = this.X(gx - 1.6), w = z * 5.6;
    if (!s.free && X < W + 50 && X + w > -50) for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#fff4d6' : '#e0584a'; ctx.fillRect(X + i * w / 8, y - z * 0.1, w / 8 + 1, z * 0.16); }
  },
  groundLine(i0, x1) { const g = this.G.points; ctx.beginPath(); for (let i = i0; i < g.length; i++) { const X = this.X(g[i][0]), Y = this.Y(g[i][1]); if (i === i0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y); if (g[i][0] > x1) break; } },
  // 별 상자·박·유등
  drawTargets(now) {
    const st = this.stage, R = this.ride, z = this.cam.z;
    if (st.box) { ctx.save(); ctx.translate(this.X(st.box.x), this.Y(st.box.y)); ctx.scale(z / 62, z / 62); drawStarBox(ctx, 0, 0, now, !!(R && R.box)); ctx.restore(); }
    (st.baks || []).forEach((b, i) => {
      const at = this.bakAt && this.bakAt.get(i), open = R && at !== undefined ? clamp((now - at) / 350, 0.05, 1) : 0, X = this.X(b.x), Y = this.Y(b.y) + (open ? 0 : Math.sin(now / 380 + i * 2) * 6);
      if (X < -200 || X > W + 200) return;
      ctx.save(); ctx.translate(X, Y); ctx.scale(z / 100, z / 100); drawBak(ctx, 62, open, BAK.cheers[i % 3]); if (open) drawConfetti(ctx, 62, (now - at) / 1000); ctx.restore();
    });
  },
  drawWater(now) {
    const w = this.stage.water;
    if (!w) return;
    const z = this.cam.z, x0 = Math.max(-20, this.X(w[0])), x1 = Math.min(W + 20, this.X(w[1])), y = this.Y(w[2]);
    if (x1 < 0 || x0 > W || y > H + 40) return;
    ctx.globalAlpha = 0.72; ctx.fillStyle = this.stage.night ? '#3d7f9c' : C.river;
    // 강바닥 모양대로 채운다
    ctx.beginPath(); ctx.moveTo(this.X(w[0]), y); ctx.lineTo(this.X(w[1]), y);
    const g = this.G.points; for (let i = g.length - 1; i >= 0; i--) if (g[i][0] >= w[0] - 0.01 && g[i][0] < w[1] && g[i][1] < w[2]) ctx.lineTo(this.X(g[i][0]), this.Y(g[i][1]));
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = '#a9dfe6'; ctx.lineWidth = Math.max(3, z * 0.06); ctx.lineCap = 'round'; ctx.beginPath();
    for (let row = 0; row < 3; row++) for (let i = Math.floor(w[0] / 2.4); i * 2.4 < w[1]; i++) { const wx = i * 2.4 + row * 0.9 + Math.sin(now / 900 + row) * 0.3; if (wx < w[0] + 0.3 || wx > w[1] - 1.2) continue; const X = this.X(wx), Y = y + row * z * 0.5 + 3; if (X < -80 || X > W + 20) continue; ctx.moveTo(X, Y); ctx.quadraticCurveTo(X + z * 0.3, Y - z * 0.12, X + z * 0.6, Y); }
    ctx.stroke(); ctx.lineCap = 'butt';
    (this.stage.lanterns || []).forEach((x, i) => {
      const lit = this.ride && i < this.ride.lit, img = lanternImage(i % 3, !!lit), age = lit ? now - (this.litAt[i] || 0) : 1e9, k = z / 62 * (age < 400 ? 1 + Math.sin(age / 400 * Math.PI) * 0.3 : 1) * 1.1;
      const X = this.X(x), Y = y + Math.sin(now / 600 + i * 1.7) * 4 - z * 0.15;
      if (X > -200 && X < W + 200) ctx.drawImage(img, X - img.width * k / 2, Y - img.height * k / 2, img.width * k, img.height * k);
    });
  },
  // 다리 기둥(뒤쪽)
  drawBridgePosts() {
    const z = this.cam.z;
    for (const [x0, x1, y] of this.stage.bridges || []) for (let x = x0 + 0.4; x < x1; x += 4.4) {
      const X = this.X(x), Y = this.Y(y - 0.25); if (X < -60 || X > W + 60) continue;
      ctx.fillStyle = C.ink; ctx.fillRect(X - z * 0.17, Y, z * 0.34, H); ctx.fillStyle = '#9a6f47'; ctx.fillRect(X - z * 0.12, Y, z * 0.24, H);
    }
  },
  // 바람 기둥: 위로 흐르는 흰 줄과 나뭇잎
  drawWinds(now) {
    const z = this.cam.z;
    ctx.lineCap = 'round';
    for (const [x0, x1, y0, y1, up] of this.stage.winds || []) {
      if (this.X(x1) < 0 || this.X(x0) > W) continue;
      const low = Math.max(y0, this.G.heightAt((x0 + x1) / 2)), tall = y1 - low, n = 9;
      for (let i = 0; i < n; i++) {
        const k = ((now / 1000 * up * 0.75 / tall) + (i * 0.37)) % 1, x = x0 + 0.6 + (x1 - x0 - 1.2) * ((i * 5) % n) / (n - 1), y = low + tall * k, X = this.X(x + Math.sin(k * 7 + i) * 0.35), Y = this.Y(y);
        ctx.globalAlpha = Math.min(1, k * 5, (1 - k) * 4) * 0.8;
        if (i % 3 === 2) { ctx.save(); ctx.translate(X, Y); ctx.rotate(now / 300 + i); ctx.beginPath(); ctx.ellipse(0, 0, z * 0.2, z * 0.09, 0, 0, Math.PI * 2); fillStroke(ctx, '#8cc859', 3); ctx.restore(); continue; }
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = z * 0.1; ctx.beginPath(); ctx.moveTo(X, Y + z * 1.5); ctx.quadraticCurveTo(X + z * 0.2, Y + z * 0.7, X, Y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X - z * 0.2, Y + z * 0.25); ctx.lineTo(X, Y); ctx.lineTo(X + z * 0.2, Y + z * 0.25); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  },
  drawProps(bodies) { for (const b of bodies) if (b.kind === 'prop') this.stamp(ridePropArt(b.key), b.x, b.y, 1, b.a); },
  drawStageProps() { for (const [key, x, y, , a] of ridePropList(this.stage)) this.stamp(ridePropArt(key), x, y, 1, a || 0); },

  // 출발 자리의 조립 칸
  drawSlot(now) {
    const st = this.stage, z = this.cam.z, x = this.X(st.slot.x), y = this.Y(st.slot.y + st.rows), w = st.cols * z, h = st.rows * z;
    ctx.fillStyle = 'rgba(255,252,240,0.62)'; roundBox(ctx, x - 12, y - 12, w + 24, h + 24, 22); ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = C.ink; ctx.stroke();
    const hot = this.selected || (this.drag && this.drag.moved), fresh = st.fresh.find(k => !rideUsed(this.grid, k));
    for (let r = 0; r < st.rows; r++) for (let c = 0; c < st.cols; c++) {
      const X = x + c * z, Y = y + r * z, key = this.grid[r][c], over = this.over && this.over.r === r && this.over.c === c;
      if (key) continue;
      roundBox(ctx, X + 7, Y + 7, z - 14, z - 14, 14);
      ctx.fillStyle = over ? '#ffd9a0' : hot ? 'rgba(255,231,199,' + (0.75 + Math.sin(now / 160) * 0.2) + ')' : 'rgba(255,255,255,0.55)'; ctx.fill();
      ctx.setLineDash([12, 10]); ctx.lineWidth = 3; ctx.strokeStyle = '#a79f8d'; ctx.stroke(); ctx.setLineDash([]);
      // 첫 스테이지: 놓을 자리를 흐린 그림으로 보여 준다
      const hint = st.recommend[r][c];
      if (st.id === 1 && !hot && fresh && hint !== '.' && PART_BY_CODE[hint] === fresh) { ctx.globalAlpha = 0.28 + Math.sin(now / 260) * 0.14; this.stamp(ridePartArt(fresh), st.slot.x + c + 0.5, st.slot.y + st.rows - r - 0.5); ctx.globalAlpha = 1; }
    }
    this.drawJoints((r, c) => [x + (c + 0.5) * z, y + (r + 0.5) * z], (a, b) => true);
    for (let r = 0; r < st.rows; r++) for (let c = 0; c < st.cols; c++) {
      const key = this.grid[r][c];
      if (!key) continue;
      const s = this.stuckOn && this.stuckOn.r === r && this.stuckOn.c === c ? clamp((now - this.stuckOn.at) / 220, 0, 1) : 1, k = 1 + Math.sin(s * Math.PI) * 0.22, wx = st.slot.x + c + 0.5, wy = st.slot.y + st.rows - r - 0.5;
      if (key === 'cockpit') this.stamp(rideAyoTop(), wx, wy + 0.32, k);
      this.stamp(key === 'wing' ? rideWingFolded() : ridePartArt(key), wx, wy, k);
    }
    // 앞쪽 화살표
    ctx.fillStyle = C.ink; const ax = x + w + 34 + Math.sin(now / 240) * 6, ay = y + h / 2; ctx.beginPath(); ctx.moveTo(ax, ay - 26); ctx.lineTo(ax + 34, ay); ctx.lineTo(ax, ay + 26); ctx.closePath(); fillStroke(ctx, C.orange, 5);
  },
  drawJoints(pos) {
    const g = this.grid; ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? C.bamboo : C.ink; ctx.lineWidth = this.cam.z * (pass ? 0.08 : 0.14); ctx.beginPath();
      for (let r = 0; r < g.length; r++) for (let c = 0; c < g[0].length; c++) { if (!g[r][c]) continue; for (const [dr, dc] of [[0, 1], [1, 0]]) if (g[r + dr] && g[r + dr][c + dc] && !(g[r][c] === 'wheel' && g[r + dr][c + dc] === 'wheel')) { const a = pos(r, c), b = pos(r + dr, c + dc); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  },
  drawCraft(now) {
    const R = this.ride, z = this.cam.z;
    ctx.lineCap = 'round';
    for (const pass of [0, 1]) {
      ctx.strokeStyle = pass ? C.bamboo : C.ink; ctx.lineWidth = z * (pass ? 0.08 : 0.14); ctx.beginPath();
      for (const p of R.parts) for (const q of p.links) if (q.id > p.id) { ctx.moveTo(this.X(p.shape.x), this.Y(p.shape.y)); ctx.lineTo(this.X(q.shape.x), this.Y(q.shape.y)); }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const main = R.cockpit.body;
    for (const p of R.parts) {
      if (p.key === 'cockpit') continue;
      const s = p.shape, a = p.body.a, live = p.body === main;
      if (p.key === 'wheel') this.stamp(ridePartArt('wheel'), s.x, s.y, 1.12, a + p.roll);
      else if (p.key === 'wing') this.stamp(live && R.on.wing ? rideWingOpen() : rideWingFolded(), s.x, s.y, 1, a);
      else if (p.key === 'rotor') { ctx.save(); ctx.translate(this.X(s.x), this.Y(s.y)); ctx.rotate(-a); if (live && R.on.rotor) { ctx.globalAlpha = 0.5; ctx.fillStyle = '#e3efb0'; ctx.beginPath(); ctx.ellipse(0, -z * 0.24, z * 0.78, z * 0.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; } drawPart(ctx, 'rotor', z, { spin: live ? p.spin : 0.5 }); ctx.restore(); }
      else if (p.key === 'bellows') { const beat = live && R.on.bellows ? Math.min(1, (R.t - R.onAt.bellows) / RIDE.puffEvery) : 1, k = beat < 0.58 ? 1 - 0.3 * Math.sin(beat / 0.58 * Math.PI) : 1; ctx.save(); ctx.translate(this.X(s.x), this.Y(s.y)); ctx.rotate(-a); ctx.scale(k, 2 - k); const img = ridePartArt('bellows'), w = img.width * z / RIDE_UNIT; ctx.drawImage(img, -w / 2, -w / 2, w, w); ctx.restore(); }
      else if (p.key === 'tail') { ctx.save(); ctx.translate(this.X(s.x), this.Y(s.y)); ctx.rotate(-a); drawPart(ctx, 'tail', z, { wave: now / 120 }); ctx.restore(); }
      else this.stamp(ridePartArt(p.key), s.x, s.y, 1, a);
    }
    const k = R.cockpit.shape, a = R.cockpit.body.a;
    if (!R.ayo) { const L = this.ayoLag, up = 0.32 + L.y + (R.won ? Math.abs(Math.sin(now / 120)) * 0.25 : 0), c = Math.cos(a), s = Math.sin(a); this.stamp(rideAyoTop(), k.x + L.x * c - up * s, k.y + L.x * s + up * c, 1, a - L.x * 1.4); }
    this.stamp(ridePartArt('cockpit'), k.x, k.y, 1, a);
    if (R.ayo) { const up = R.won || R.stuck, hop = R.won || this.laughing(now) ? Math.abs(Math.sin(now / 120)) * 0.45 : 0; this.stamp(rideAyoAll(), R.ayo.x, R.ayo.y + hop + 0.12, 1, up ? Math.sin(now / 120) * (hop ? 0.12 : 0.03) : R.ayo.a); }
  },
  laughing(now) { return this.ride && this.ride.stuck && now - (this.laughAt || 0) < 2600; },
  // 위쪽 가운데: 시간(별 하나의 조건)
  drawHud() {
    const R = this.ride, st = this.stage, t = R.won ? R.wonAt : R.t, over = t > st.time;
    if (this.bubble || this.result || st.free) return;
    roundBox(ctx, 790, 24, 340, 92, 30); fillStroke(ctx, C.paper, 5);
    star5(ctx, 846, 70, 30, over ? '#d9d3c4' : '#f0b400');
    roundBox(ctx, 892, 52, 210, 36, 14); fillStroke(ctx, '#e9e2cf', 4);
    const k = clamp(1 - t / st.time, 0, 1);
    if (k > 0.02) { roundBox(ctx, 895, 55, 204 * k, 30, Math.min(12, 102 * k)); ctx.fillStyle = k > 0.3 ? '#8cc859' : C.orange; ctx.fill(); }
  },
});
