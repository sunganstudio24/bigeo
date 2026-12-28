// =============================================================
// 타고 가기(비거 만들기) 데이터 — 스테이지·부품 힘·문구는 여기서만 고치면 됩니다.
// 고친 뒤에는 브라우저 콘솔에서 runRideTest()로 꼭 확인하세요.
// 길이 단위: 1 = 조립 칸 하나, 시간 단위: 초, 빠르기: 칸/초
// =============================================================

// ----- 물리 -----
const RIDE = {
  gravity: 11,          // 떨어지는 힘
  airDrag: 0.018,       // 공기 저항(클수록 빨리 느려짐)
  solveTimes: 8,        // 부딪힘 계산 반복 횟수(줄이면 가벼워지지만 물렁해짐)
  stuckSeconds: 2.6,    // 아요가 이만큼 멈춰 있으면 "다시 만들어 볼까?"
  wetSeconds: 1.3,      // 물에 이만큼 떠 있으면 "다시 만들어 볼까?"
  ayoOutHit: 9,         // 조종석이 이보다 세게 부딪히면 아요가 굴러 나옴
  spread: 0.75,         // 부딪힌 부품 옆 부품에 전해지는 충격 비율
  // 풀무: 푸슉-푸슉 뿜는 박자
  puffEvery: 0.55, puffFor: 0.32,
  bellowsPush: 21,      // 풀무 하나가 미는 힘(뿜는 동안)
  rotorLift: 21,        // 회전날개 하나가 드는 힘
  rotorWarm: 0.35,      // 회전날개가 다 돌기까지 걸리는 시간
  wingGrip: 0.5,        // 편 날개가 바람을 받는 정도
  wingLift: 0.12,       // 앞으로 나아갈 때 날개가 뜨는 정도
  wingDrag: 0.012,      // 편 날개가 앞을 막는 정도
  wingCap: 34,          // 날개 하나가 내는 가장 큰 힘
  level: 7, levelDamp: 4, // 날개·회전날개를 켰을 때 몸을 바로잡는 힘
};

// 부품: w·h = 반쪽 너비·높이(round면 반지름 w), mass 무게, hold = 이보다 세게 부딪히면 떨어짐(칸/초)
// grip 미끄럼(클수록 안 미끄러짐), bounce 튕김, gauge = 쓸 수 있는 시간(초)
const RIDE_PARTS = {
  cockpit: { w: 0.46, h: 0.42, mass: 1.0, hold: 14,  grip: 0.5,  bounce: 0.1 },
  frame:   { w: 0.48, h: 0.48, mass: 0.3, hold: 7,   grip: 0.55, bounce: 0.12 },
  wheel:   { w: 0.45, round: true, mass: 0.5, hold: 9.5, grip: 0.015, bounce: 0.22 },
  wing:    { w: 0.48, h: 0.26, mass: 0.2, hold: 6.5, grip: 0.4,  bounce: 0.1 },
  bellows: { w: 0.46, h: 0.38, mass: 0.5, hold: 7.5, grip: 0.5,  bounce: 0.1, gauge: 7 },
  rotor:   { w: 0.4,  h: 0.44, mass: 0.35, hold: 6.5, grip: 0.4, bounce: 0.1, gauge: 4.5 },
  weight:  { w: 0.42, h: 0.3,  mass: 1.8, hold: 16,  grip: 0.6,  bounce: 0.05 },
  tail:    { w: 0.42, h: 0.14, mass: 0.12, hold: 9,  grip: 0.3,  bounce: 0.1 },
};
// 달리는 중에 누르는 버튼(왼쪽부터)
const RIDE_KEYS = ['bellows', 'wing', 'rotor'];

// 길에 놓인 물건: hold = 이보다 세게 부딪히면 깨짐(없으면 안 깨지고 와르르 굴러감)
const RIDE_PROPS = {
  straw: { w: 0.62, h: 0.42, mass: 0.1, grip: 0.35, bounce: 0.15, hold: 7 },             // 짚더미
  jar:   { w: 0.46, round: true, mass: 0.5, grip: 0.5, bounce: 0.1, hold: 3.2 }, // 항아리
  crate: { w: 0.5, h: 0.5, mass: 0.45, grip: 0.6, bounce: 0.1, hold: 9 },       // 나무 상자
  plank: { w: 1.1, h: 0.12, mass: 0.4, grip: 0.6, bounce: 0.1 },                 // 끊어진 다리 널빤지
};

// ----- 스테이지 -----
// ground: 땅의 꺾이는 점 [거리, 높이](왼쪽부터). 거리는 꼭 커져야 함. 절벽은 0.2 정도 차이로
// slot: 조립 칸의 왼쪽 아래 자리, cols·rows 칸 수
// start: 처음부터 놓여 있는 부품(글자는 data.js PARTS의 code), recommend: 아요 추천
// parts: 부품 상자(처음부터 놓인 것 포함 전체 개수), fresh: 이 스테이지에서 처음 나오는 부품
// goal: 도착 자리(가운데 거리), water: [왼쪽, 오른쪽, 물 높이]
// props: [종류, 거리, 높이], baks: 터뜨리는 박, lanterns: 유등 거리, box: 별 상자
// stars: goal 도착 / time n초 안에 / box 별 상자
// fact: 도착했을 때 하모가 해 주는 말, tip: 못 갔을 때 해 주는 말
const RIDE_STAGES = [
  {
    id: 1, name: '내리막 굴러가기', back: 'hill',
    say: ['망진산 내리막을 굴러 내려가 보자!', '아래 빈칸에 수레바퀴를 달아 줘!'],
    fact: '바퀴가 있으면 내리막에서 점점 빨라져!',
    tip: '바퀴를 앞뒤로 하나씩 달아 볼까?',
    ground: [[-9, 28], [-7, 21.6], [0, 19.6], [5, 17.9], [10, 15.9], [14, 14.2], [19, 11.6], [22, 10.2], [25, 9.9], [28, 10.5], [30, 11.3], [30.3, 9.2], [35, 7.4], [41, 4.6], [45, 3.6], [51, 3.3], [55, 3.1], [61, 2.4], [66, 2], [84, 2], [86, 9]],
    slot: { x: 2, y: 19 }, cols: 3, rows: 3,
    start: ['.C.', 'FFF', '...'], recommend: ['.C.', 'FFF', 'H.H'],
    parts: { cockpit: 1, frame: 3, wheel: 3 }, fresh: ['wheel'],
    goal: 72, time: 13,
    box: { x: 34, y: 11.4 },
    baks: [{ x: 23, y: 12.6 }],
    props: [['jar', 47.2, 4.0], ['jar', 48.2, 4.0], ['jar', 47.7, 4.8]],
    stars: ['goal', 'time', 'box'],
  },
  {
    id: 2, name: '구덩이 넘기', back: 'bamboo',
    say: ['짚더미를 와르르 밀고, 구덩이를 훌쩍 넘어 보자!', '출발한 뒤에 풀무 버튼을 누르면 바람이 밀어 줘!'],
    fact: '풀무로 빨라지면 구덩이도 훌쩍 넘을 수 있어!',
    tip: '풀무를 더 일찍 켜서 쌩 달려 볼까?',
    ground: [[-7, 15], [-5.2, 8.6], [0, 8.4], [6, 8], [15, 7.4], [18, 6.6], [22, 4.7], [24.5, 4.2], [27.5, 4.9], [30, 6.1], [30.2, -1.5], [34.6, -1.5], [34.8, 5], [42, 4.8], [46, 4.2], [51, 4], [55, 4.3], [58, 5.1], [58.2, -1.5], [61, -1.5], [61.2, 4.4], [66, 4], [86, 4], [88, 12]],
    slot: { x: 1, y: 8.45 }, cols: 4, rows: 3,
    start: ['.C..', '.FF.', '....'], recommend: ['.C..', 'BFFB', 'H..H'],
    parts: { cockpit: 1, frame: 4, wheel: 3, bellows: 2 }, fresh: ['bellows'],
    goal: 73, time: 11,
    box: { x: 32.6, y: 8.9 },
    baks: [{ x: 20, y: 8.8 }, { x: 59.6, y: 8 }],
    props: [['straw', 11.6, 8.07], ['straw', 12.9, 7.98], ['straw', 11.6, 8.91], ['straw', 12.9, 8.82], ['straw', 12.25, 9.7], ['straw', 12.25, 10.54], ['crate', 47.5, 4.66], ['crate', 48.6, 4.62], ['jar', 48, 5.6]],
    stars: ['goal', 'time', 'box'],
  },
  {
    id: 3, name: '남강 건너기', back: 'river', night: true,
    say: ['날개를 펴고 남강을 훨훨 건너 보자!', '언덕 끝에서 날개 버튼을 눌러 봐!'],
    fact: '날개를 펴면 바람을 타고 멀리 미끄러져!',
    tip: '언덕 끝에서 날개를 펴고, 회전날개도 돌려 볼까?',
    ground: [[-9, 28], [-7, 21.2], [0, 19.4], [5, 17.8], [9, 15.8], [13, 13.6], [17, 12.2], [20.5, 11.9], [24, 12.9], [24.3, -1], [43.5, -1], [48, 1.8], [52, 2.7], [56, 2.6], [63, 1.4], [82, 1.2], [84, 12]],
    slot: { x: 0.5, y: 19 }, cols: 5, rows: 4,
    start: ['.....', '.....', '.FCF.', '.....'], recommend: ['.....', '..R..', 'WFCFW', '.H.H.'],
    parts: { cockpit: 1, frame: 4, wheel: 2, wing: 4, rotor: 2, bellows: 1 }, fresh: ['wing', 'rotor'],
    goal: 70, time: 13, water: [24.3, 46.9, 1.1],
    box: { x: 38, y: 13.5 },
    baks: [{ x: 31, y: 13 }, { x: 44.5, y: 8 }],
    lanterns: [26, 29, 32, 35, 38, 41, 44],
    props: [['jar', 64, 1.85], ['jar', 65, 1.83], ['jar', 64.5, 2.65]],
    stars: ['goal', 'time', 'box'],
  },
];

// ----- 문구 -----
const RIDE_TEXT = {
  pickTitle: '비거를 타고 어디로 갈까?',
  oldFly: '멀리 날리기',        // 예전 당겨서 날리기
  startSub: '만들어서 타고 가기',
  go: '출발!',
  recommend: '아요 추천',
  clear: '비우기',
  rebuild: '다시 만들기',
  noCockpit: '아요가 탈 조종석을 놓아 줘!',
  usedUp: '그 부품은 다 썼어.',
  pickFirst: '아래에서 부품을 먼저 골라 줘.',
  ready: '좋아! 출발해 보자!',
  buttons: { bellows: '풀무', wing: '날개', rotor: '회전날개' },
  goal: '도착',
  arrived: '도착!',
  rolled: '데굴데굴 도착!',      // 아요 혼자 굴러서 도착했을 때
  laugh: '하하! 다시 만들어 볼까?',
  wet: '하하, 물이 시원해!',
  star: { goal: '도착하기', time: '{n}초 안에', box: '별 상자' },
  next: '다음 스테이지',
  pick: '스테이지 고르기',
  lookHint: '이 길을 지나 저기까지 가는 거야!',
  pops: { straw: '와르르!', jar: '쨍그랑!', crate: '와장창!', part: '툭!', out: '데굴!', box: '별 상자!' },
};
// 카메라: 화면에서 1칸을 몇 픽셀로 볼지(1920×1080 기준)
const RIDE_CAM = {
  build: 118,      // 조립할 때
  slow: 104,       // 천천히 달릴 때
  fast: 76,        // 빠르게 달릴 때
  fastAt: 15,      // 이 빠르기에서 가장 멀리 보임
  ahead: 0.32,     // 달리는 쪽을 미리 보여 주는 정도(초)
  lookSeconds: 3.2, // 출발 전에 길을 훑어보는 시간
  shake: 1.1,      // 세게 부딪힐 때 흔들림
};
// 부품을 처음 고를 때 하모가 하는 말
RIDE_TEXT.intro = {
  cockpit: '아요가 타는 조종석이야. 꼭 하나 있어야 해!',
  frame: '대나무 틀은 부품을 튼튼하게 이어 줘!',
  wheel: '수레바퀴를 아래에 달면 데굴데굴 굴러가!',
  wing: '달리다가 날개 버튼을 누르면 활짝 펴져!',
  weight: '무거운 돌로 앞뒤 무게를 맞춰 봐!',
  rotor: '회전날개 버튼을 누르면 위로 둥실 떠올라!',
  bellows: '풀무 버튼을 누르면 바람이 앞으로 밀어 줘!',
  tail: '연 꼬리를 달면 덜 흔들려!',
};
// runRideTest()가 쓰는 조작: [출발하고 몇 초 뒤, 누르는 버튼]
const RIDE_TESTS = [
  { plans: [[]], others: [[['.C.', 'FFF', 'HHH'], []], [['...', 'FFC', 'H.H'], []]] },
  { plans: [[[0.5, 'bellows']], [[1.1, 'bellows']], [[2, 'bellows']], [[3.2, 'bellows']]], others: [[['BC..', 'BFF.', 'H.H.'], [[0.8, 'bellows']]], [['....', '.CFB', '.H.H'], [[0.8, 'bellows']]]] },
  { plans: [[[4, 'wing'], [4.5, 'rotor']], [[4, 'wing'], [5, 'rotor']], [[4.5, 'wing'], [3.5, 'rotor']], [[5, 'wing'], [4, 'rotor']]], others: [[['.....', '.W.W.', '.FCF.', '.H.H.'], [[4, 'wing']]], [['.....', '.R.R.', '.FCF.', '.H.H.'], [[4, 'rotor']]]] },
];
