/* 마법사 체스 3D — 자체 체스 엔진 (합법 수 생성 · 체크/메이트/무승부 · SAN · 알파베타 탐색)
 * 칸 번호: sq = rank*8 + file (rank 0 = 백의 1랭크, file 0 = a파일)
 * 기물: 대문자 = 백(PNBRQK), 소문자 = 흑, "" = 빈칸 */
const FILES = "abcdefgh";
export const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);
export const sqFrom = (n) => (n.charCodeAt(1) - 49) * 8 + (n.charCodeAt(0) - 97);
export const colorOf = (p) => (!p ? null : p === p.toUpperCase() ? "w" : "b");
const opp = (c) => (c === "w" ? "b" : "w");

export function initial() {
  const back = "RNBQKBNR".split("");
  const b = Array(64).fill("");
  for (let f = 0; f < 8; f++) { b[f] = back[f]; b[8 + f] = "P"; b[48 + f] = "p"; b[56 + f] = back[f].toLowerCase(); }
  return { b, turn: "w", castle: { K: true, Q: true, k: true, q: true }, ep: -1, half: 0, full: 1 };
}
export function fen(s) {
  let out = "";
  for (let r = 7; r >= 0; r--) {
    let e = 0;
    for (let f = 0; f < 8; f++) { const p = s.b[r * 8 + f]; if (!p) e++; else { if (e) out += e; e = 0; out += p; } }
    if (e) out += e; if (r) out += "/";
  }
  const c = (s.castle.K ? "K" : "") + (s.castle.Q ? "Q" : "") + (s.castle.k ? "k" : "") + (s.castle.q ? "q" : "") || "-";
  return `${out} ${s.turn} ${c} ${s.ep >= 0 ? sqName(s.ep) : "-"} ${s.half} ${s.full}`;
}
const posKey = (s) => fen(s).split(" ").slice(0, 4).join(" ");

const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KG = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function attacked(b, sq, by) {
  const f = sq & 7, r = sq >> 3;
  const at = (ff, rr) => (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 ? b[rr * 8 + ff] : null);
  const P = by === "w" ? "P" : "p", N = by === "w" ? "N" : "n", K = by === "w" ? "K" : "k";
  const B = by === "w" ? "B" : "b", R = by === "w" ? "R" : "r", Q = by === "w" ? "Q" : "q";
  const pr = by === "w" ? r - 1 : r + 1;
  if (at(f - 1, pr) === P || at(f + 1, pr) === P) return true;
  for (const [df, dr] of KN) if (at(f + df, r + dr) === N) return true;
  for (const [df, dr] of KG) if (at(f + df, r + dr) === K) return true;
  for (const [dirs, A] of [[DIAG, B], [ORTH, R]]) for (const [df, dr] of dirs) {
    let ff = f + df, rr = r + dr;
    while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
      const p = b[rr * 8 + ff];
      if (p) { if (p === A || p === Q) return true; break; }
      ff += df; rr += dr;
    }
  }
  return false;
}
export const kingSq = (b, c) => b.indexOf(c === "w" ? "K" : "k");
export const inCheck = (s, c = s.turn) => attacked(s.b, kingSq(s.b, c), opp(c));

export function pseudo(s, capsOnly = false) {
  const { b, turn } = s, out = [];
  const own = (p) => colorOf(p) === turn, foe = (p) => p && colorOf(p) !== turn;
  const add = (from, to, extra = {}) => out.push({ from, to, piece: b[from], capture: b[to] || (extra.ep ? (turn === "w" ? "p" : "P") : ""), ...extra });
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq]; if (!own(p)) continue;
    const f = sq & 7, r = sq >> 3, t = p.toUpperCase();
    if (t === "P") {
      const d = turn === "w" ? 1 : -1, start = turn === "w" ? 1 : 6, last = turn === "w" ? 7 : 0;
      const one = sq + 8 * d;
      const push = (to, extra = {}) => ((to >> 3) === last ? ["Q", "R", "B", "N"].forEach((pr) => add(sq, to, { ...extra, promo: turn === "w" ? pr : pr.toLowerCase() })) : add(sq, to, extra));
      if (!capsOnly && !b[one]) { push(one); if (r === start && !b[one + 8 * d]) add(sq, one + 8 * d, { double: true }); }
      for (const df of [-1, 1]) {
        const ff = f + df; if (ff < 0 || ff > 7) continue;
        const to = (r + d) * 8 + ff;
        if (foe(b[to])) push(to);
        else if (to === s.ep) add(sq, to, { ep: true });
      }
    } else if (t === "N" || t === "K") {
      for (const [df, dr] of t === "N" ? KN : KG) {
        const ff = f + df, rr = r + dr; if (ff < 0 || ff > 7 || rr < 0 || rr > 7) continue;
        const to = rr * 8 + ff; if (own(b[to])) continue;
        if (capsOnly && !b[to]) continue;
        add(sq, to);
      }
      if (t === "K" && !capsOnly) {
        const home = turn === "w" ? 4 : 60, [cK, cQ] = turn === "w" ? ["K", "Q"] : ["k", "q"], them = opp(turn);
        if (sq === home && !attacked(b, home, them)) {
          if (s.castle[cK] && !b[home + 1] && !b[home + 2] && !attacked(b, home + 1, them) && !attacked(b, home + 2, them)) add(sq, home + 2, { castle: "K" });
          if (s.castle[cQ] && !b[home - 1] && !b[home - 2] && !b[home - 3] && !attacked(b, home - 1, them) && !attacked(b, home - 2, them)) add(sq, home - 2, { castle: "Q" });
        }
      }
    } else {
      const dirs = t === "B" ? DIAG : t === "R" ? ORTH : [...DIAG, ...ORTH];
      for (const [df, dr] of dirs) {
        let ff = f + df, rr = r + dr;
        while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
          const to = rr * 8 + ff, q = b[to];
          if (own(q)) break;
          if (!capsOnly || q) add(sq, to);
          if (q) break;
          ff += df; rr += dr;
        }
      }
    }
  }
  return out;
}

export function make(s, m) {
  const b = s.b.slice(), turn = s.turn;
  const castle = { ...s.castle };
  b[m.to] = m.promo || b[m.from]; b[m.from] = "";
  if (m.ep) b[m.to + (turn === "w" ? -8 : 8)] = "";
  if (m.castle) {
    const home = turn === "w" ? 0 : 56;
    if (m.castle === "K") { b[home + 5] = b[home + 7]; b[home + 7] = ""; } else { b[home + 3] = b[home]; b[home] = ""; }
  }
  const t = m.piece.toUpperCase();
  if (t === "K") { if (turn === "w") castle.K = castle.Q = false; else castle.k = castle.q = false; }
  for (const [sq, k] of [[0, "Q"], [7, "K"], [56, "q"], [63, "k"]]) if (m.from === sq || m.to === sq) castle[k] = false;
  return {
    b, turn: opp(turn), castle,
    ep: m.double ? (m.from + m.to) / 2 : -1,
    half: t === "P" || m.capture ? 0 : s.half + 1,
    full: s.full + (turn === "b" ? 1 : 0),
  };
}
export function legal(s) {
  return pseudo(s).filter((m) => { const n = make(s, m); return !attacked(n.b, kingSq(n.b, s.turn), n.turn); });
}

export function san(s, m, all = legal(s)) {
  let out;
  if (m.castle) out = m.castle === "K" ? "O-O" : "O-O-O";
  else {
    const t = m.piece.toUpperCase();
    if (t === "P") out = (m.capture ? FILES[m.from & 7] + "x" : "") + sqName(m.to) + (m.promo ? "=" + m.promo.toUpperCase() : "");
    else {
      const twins = all.filter((x) => x.piece === m.piece && x.to === m.to && x.from !== m.from);
      let dis = "";
      if (twins.length) {
        if (!twins.some((x) => (x.from & 7) === (m.from & 7))) dis = FILES[m.from & 7];
        else if (!twins.some((x) => x.from >> 3 === m.from >> 3)) dis = String((m.from >> 3) + 1);
        else dis = sqName(m.from);
      }
      out = t + dis + (m.capture ? "x" : "") + sqName(m.to);
    }
  }
  const n = make(s, m);
  if (inCheck(n)) out += legal(n).length ? "+" : "#";
  return out;
}
export function fromSan(s, text) {
  const all = legal(s), clean = (x) => x.replace(/[+#!?]/g, "");
  return all.find((m) => clean(san(s, m, all)) === clean(text)) || null;
}

/* ---------- 게임 기록 (되돌리기 · 반복 무승부) ---------- */
export class Game {
  constructor() { this.reset(); }
  reset() { this.s = initial(); this.hist = []; this.keys = [posKey(this.s)]; }
  moves() { return legal(this.s); }
  play(m) {
    const notation = san(this.s, m);
    this.hist.push({ s: this.s, m, san: notation });
    this.s = make(this.s, m); this.keys.push(posKey(this.s));
    return notation;
  }
  undo() { const h = this.hist.pop(); if (h) { this.s = h.s; this.keys.pop(); } return h; }
  status() {
    const ms = legal(this.s);
    if (!ms.length) return inCheck(this.s) ? { over: true, result: this.s.turn === "w" ? "0-1" : "1-0", reason: "mate" } : { over: true, result: "1/2", reason: "stalemate" };
    if (this.s.half >= 100) return { over: true, result: "1/2", reason: "fifty" };
    const k = this.keys[this.keys.length - 1];
    if (this.keys.filter((x) => x === k).length >= 3) return { over: true, result: "1/2", reason: "repetition" };
    const rest = this.s.b.filter((p) => p && p.toUpperCase() !== "K");
    if (!rest.length || (rest.length === 1 && "NBnb".includes(rest[0]))) return { over: true, result: "1/2", reason: "material" };
    return { over: false, check: inCheck(this.s) };
  }
}

/* ---------- 평가 함수 & 탐색 ---------- */
export const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
// 백 기준 기물-위치 표 (a1 = index 0)
const PST = {
  P: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, -20, -20, 10, 10, 5, 5, -5, -10, 0, 0, -10, -5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, 5, 10, 25, 25, 10, 5, 5, 10, 10, 20, 30, 30, 20, 10, 10, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0],
  N: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  B: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 5, 0, 0, 0, 0, 5, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  R: [0, 0, 0, 5, 5, 0, 0, 0, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 5, 10, 10, 10, 10, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  Q: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 5, 0, 0, 0, 0, -10, -10, 5, 5, 5, 5, 5, 0, -10, 0, 0, 5, 5, 5, 5, 0, -5, -5, 0, 5, 5, 5, 5, 0, -5, -10, 0, 5, 5, 5, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  K: [20, 30, 10, 0, 0, 10, 30, 20, 20, 20, 0, 0, 0, 0, 20, 20, -10, -20, -20, -20, -20, -20, -20, -10, -20, -30, -30, -40, -40, -30, -30, -20, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30],
};
export function evaluate(s) { // 백 관점 점수(센티폰)
  let v = 0;
  for (let sq = 0; sq < 64; sq++) {
    const p = s.b[sq]; if (!p) continue;
    const t = p.toUpperCase();
    if (p === t) v += VAL[t] + PST[t][sq];
    else v -= VAL[t] + PST[t][(7 - (sq >> 3)) * 8 + (sq & 7)];
  }
  return v;
}
const score = (s) => (s.turn === "w" ? 1 : -1) * evaluate(s);
const order = (ms) => ms.sort((a, b) => (b.capture ? VAL[b.capture.toUpperCase()] * 10 - VAL[b.piece.toUpperCase()] : 0) + (b.promo ? 800 : 0) - ((a.capture ? VAL[a.capture.toUpperCase()] * 10 - VAL[a.piece.toUpperCase()] : 0) + (a.promo ? 800 : 0)));

function quiesce(s, alpha, beta, depth, ctx) {
  ctx.nodes++;
  const stand = score(s);
  if (stand >= beta || depth <= 0) return stand;
  if (stand > alpha) alpha = stand;
  for (const m of order(pseudo(s, true))) {
    if (m.capture && m.capture.toUpperCase() === "K") return 99999;
    const n = make(s, m);
    if (attacked(n.b, kingSq(n.b, s.turn), n.turn)) continue;
    const v = -quiesce(n, -beta, -alpha, depth - 1, ctx);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
function negamax(s, depth, alpha, beta, ctx, ply) {
  if (ctx.deadline && performance.now() > ctx.deadline) { ctx.timeout = true; return 0; }
  ctx.nodes++;
  if (depth <= 0) return quiesce(s, alpha, beta, ctx.qdepth, ctx);
  let best = -Infinity, any = false;
  for (const m of order(pseudo(s))) {
    const n = make(s, m);
    if (attacked(n.b, kingSq(n.b, s.turn), n.turn)) continue;
    any = true;
    const v = -negamax(n, depth - 1, -beta, -alpha, ctx, ply + 1);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  if (!any) return inCheck(s) ? -100000 + ply : 0;
  return best;
}
// level: 1 쉬움 · 2 보통 · 3 어려움
export function bestMove(s, level = 2, timeMs = 1600) {
  const ms = order(legal(s));
  if (!ms.length) return null;
  const maxDepth = level === 1 ? 1 : level === 2 ? 3 : 5;
  const ctx = { nodes: 0, qdepth: level === 1 ? 0 : level === 2 ? 3 : 5, deadline: level === 1 ? 0 : performance.now() + (level === 2 ? 700 : timeMs) };
  let best = ms[0], bestScore = -Infinity, scored = [];
  for (let d = 1; d <= maxDepth; d++) {
    let cur = null, curScore = -Infinity, list = [], alpha = -Infinity;
    for (const m of ms) {
      const v = -negamax(make(s, m), d - 1, -Infinity, -alpha, ctx, 1);
      if (ctx.timeout) break;
      list.push([m, v]);
      if (v > curScore) { curScore = v; cur = m; }
      if (v > alpha) alpha = v;
    }
    if (ctx.timeout) break;
    best = cur; bestScore = curScore; scored = list;
    ms.sort((a, b) => (b === cur) - (a === cur));
  }
  if (level === 1 && scored.length) { // 쉬움: 상위 후보 중 무작위 + 가끔 실수
    scored.sort((a, b) => b[1] - a[1]);
    const pool = scored.filter(([, v]) => v >= scored[0][1] - 120).slice(0, 4);
    [best, bestScore] = pool[Math.floor(Math.random() * pool.length)];
  }
  return { move: best, score: bestScore, nodes: ctx.nodes };
}
