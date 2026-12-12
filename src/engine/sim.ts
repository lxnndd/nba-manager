// ============ 比赛模拟：逐回合（possession）引擎 ============
// 每回合事件只写入 BoxLine；全场结束后一次性把 box 累计进球员赛季统计（防双计）。
// 产出比分 + 双方 Box Score。
import type { BoxLine, GameResult, Injury, Player, Pos, Team } from './types';
import { clamp, gauss, mulberry32, type Rng } from './rng';

// ---------- 每队深度排序辅助：按阵容内位置顺序（UI 可调）取人 ----------
export function posDepth(team: Team, pos: Pos): Player[] {
  return team.players.filter((p) => p.pos === pos);
}

// ---------- 轮换休息窗口表：每分钟该位置由第几深度打 ----------
// 常规赛每位置两个 6 分钟休息窗口（首发 ~36 分钟 / 替补 ~12 分钟）；季后赛收紧为两个 4 分钟窗口（~40 / ~8 分钟）
const REST: Record<Pos, [number, number][]> = {
  PG: [[8, 14], [30, 36]],
  SG: [[9, 15], [29, 35]],
  SF: [[10, 16], [28, 34]],
  PF: [[7, 13], [31, 37]],
  C: [[11, 17], [30, 36]],
};
const REST_POFF: Record<Pos, [number, number][]> = {
  PG: [[9, 13], [31, 35]],
  SG: [[10, 14], [30, 34]],
  SF: [[11, 15], [29, 33]],
  PF: [[8, 12], [32, 36]],
  C: [[11, 15], [31, 35]],
};

function restWindow(pos: Pos, minute: number, poff = false): number {
  const wins = (poff ? REST_POFF : REST)[pos];
  for (let w = 0; w < 2; w++) {
    if (minute >= wins[w][0] && minute < wins[w][1]) return w;
  }
  return -1;
}

// ---------- 比赛 ----------
interface Side {
  team: Team;
  score: number;
  lines: Map<number, BoxLine>;
}

function newSide(team: Team): Side {
  const lines = new Map<number, BoxLine>();
  for (const p of team.players) {
    lines.set(p.id, {
      pid: p.id, min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0,
      fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, or: 0, dr: 0, pm: 0,
    });
  }
  return { team, score: 0, lines };
}

function box(side: Side, p: Player): BoxLine {
  return side.lines.get(p.id)!;
}

// v2.5.0 空统计行（季后赛统计初始化用）
function freshStatLine(): Player['stats'] {
  return { min: 0, pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, or: 0, dr: 0 };
}

function addScore(side: Side, pts: number): void {
  side.score += pts;
}

// 记分同时更新正负值
function scorePm(
  off: Side, def: Side, offLine: Player[], defLine: Player[], pts: number
): void {
  for (const p of offLine) box(off, p).pm += pts;
  for (const p of defLine) box(def, p).pm -= pts;
}

// ---------- 队内战术地位（场上五人的进攻第一/第二选择）----------
function coreBoost(onCourt: Player[], p: Player): number {
  let topId = -1, topOvr = -1;
  let secId = -1, secOvr = -1;
  for (const q of onCourt) {
    if (q.ovr > topOvr || (q.ovr === topOvr && q.id < topId)) {
      secId = topId; secOvr = topOvr;
      topId = q.id; topOvr = q.ovr;
    } else if (q.ovr > secOvr || (q.ovr === secOvr && q.id < secId)) {
      secId = q.id; secOvr = q.ovr;
    }
  }
  if (p.id === topId) return 2.5;
  if (p.id === secId) return 1.2;
  return 1;
}

// ---------- 一次进攻 ----------
function possession(
  rng: Rng,
  off: Side,
  def: Side,
  offLine: Player[],
  defLine: Player[],
  offEff = 0, // 进攻侧命中率增量（正）
  defEff = 0  // 防守侧命中率增量（负值 = 降低对手命中）
): void {
  if (!offLine.length || !defLine.length) return;
  const posW: Record<Pos, number> = { PG: 1.55, SG: 1.05, SF: 0.82, PF: 0.68, C: 0.64 };
  const ability = (p: Player) => clamp(1 + (p.ovr - 75) * 0.022, 0.6, 1.75);
  const initPos = off.team.initiator;
  const hasCustomInit = initPos !== 'PG';
  const hasCustomUsage = offLine.some((p) => p.usage != null);
  const hw: number[] = offLine.map((p) => {
    let w = Math.pow(p.attrs.pas / 70, 3.0) * posW[p.pos] * ability(p);
    if (p.usage != null) w *= 0.35 + p.usage * 0.13;
    else if (hasCustomUsage) w *= 0.9;
    if (hasCustomInit) {
      if (p.pos === initPos) w *= 2.6;
      else if (p.usage == null) w *= 0.85;
    }
    return w;
  });
  const hwSum = hw.reduce((a, b) => a + b, 0);
  let r = rng() * hwSum;
  let hi = 0;
  for (let i = 0; i < offLine.length; i++) { r -= hw[i]; if (r <= 0) { hi = i; break; } }
  const handler = offLine[hi];

  // 失误判定
  const tovP = clamp(0.15 - (handler.attrs.pas - 70) * 0.002, 0.06, 0.22);
  if (rng() < tovP) {
    const hl = box(off, handler);
    hl.tov++;
    if (rng() < 0.45) {
      // 抢断：防守能力 + 运动能力 + 拼劲（hustle）
      const dw = defLine.map((p) =>
        Math.max(0.05, Math.pow(p.attrs.def / 70, 2) + p.attrs.ath * 0.004 + ((p.body?.hustle ?? 70) - 70) * 0.002)
      );
      const ds = dw.reduce((a, b) => a + b, 0);
      let rr = rng() * ds; let di = 0;
      for (let i = 0; i < defLine.length; i++) { rr -= dw[i]; if (rr <= 0) { di = i; break; } }
      box(def, defLine[di]).stl++;
    }
    return;
  }

  // 出手者：持球人直接投，或传给队友
  let shooter: Player;
  if (rng() < 0.32 || offLine.length < 2) {
    shooter = handler;
  } else {
    const others = offLine.filter((p) => p !== handler);
    const tend: Record<Pos, number> = { PG: 0.68, SG: 0.88, SF: 1.02, PF: 1.04, C: 1.04 };
    const uw = (p: Player) => (p.usage != null ? 0.35 + p.usage * 0.13 : 1);
    const w2 = others.map((p) => tend[p.pos] * (0.8 + p.attrs.three / 180) * Math.pow(ability(p), 1.4) * coreBoost(offLine, p) * uw(p));
    const s2 = w2.reduce((a, b) => a + b, 0);
    let rr = rng() * s2; let oi = 0;
    for (let i = 0; i < others.length; i++) { rr -= w2[i]; if (rr <= 0) { oi = i; break; } }
    shooter = others[oi];
  }

  // 投篮类型概率：三分 / 内线 / 中投
  const p3Base: Record<Pos, number> = { PG: 0.38, SG: 0.40, SF: 0.30, PF: 0.14, C: 0.08 };
  const p3Max: Record<Pos, number> = { PG: 0.66, SG: 0.68, SF: 0.62, PF: 0.52, C: 0.48 };
  const posIn: Record<Pos, number> = { PG: 0.12, SG: 0.13, SF: 0.28, PF: 0.6, C: 0.76 };
  const pull = clamp((shooter.attrs.three - 45) / 32, 0, 1);
  let p3 = p3Base[shooter.pos] + (p3Max[shooter.pos] - p3Base[shooter.pos]) * pull;
  if (shooter === handler) p3 *= 0.82;
  p3 = clamp(p3, 0.02, 0.72);
  const pIn = clamp(posIn[shooter.pos] + (shooter.attrs.inside - 70) * 0.003, 0.05, 0.88);

  let shotType: 'three' | 'mid' | 'inside';
  {
    const r2 = rng();
    if (r2 < p3) shotType = 'three';
    else if (r2 < p3 + (1 - p3) * pIn) shotType = 'inside';
    else shotType = 'mid';
  }

  // 对位防守人（同位置），内线投篮取防守护框最强者
  const defender = shotType === 'inside'
    ? defLine.reduce((a, b) => (a.attrs.def + (a.height - 78) * 1.2 > b.attrs.def + (b.height - 78) * 1.2 ? a : b))
    : (defLine.find((p) => p.pos === shooter.pos) ?? defLine[0]);

  // 空间拉扯：外线射手群（three≥75）影响内线终结效率
  const shooters = offLine.filter((p) => p.attrs.three >= 75).length;
  const spacingAdj = shotType === 'inside'
    ? (shooters <= 1 ? -0.015 : shooters >= 3 ? 0.012 : 0)
    : 0;

  // 体能衰减（body.stamina）：当场出战超 34 分钟时，体能不足会小幅拖累手感
  const curMin = (box(off, shooter).min || 0) * 0.245;
  const stam = shooter.body?.stamina ?? 75;
  const fatigueAdj = curMin > 34
    ? -Math.min(0.025, ((curMin - 34) / 10) * ((100 - stam) / 100) * 0.025)
    : 0;

  // 命中率：攻方属性 - 守方属性 + 空间/体能 + 球队气质
  const defAdj = (defender.attrs.def - 70) * 0.0052 + (shooter.height - defender.height > 5 ? -0.015 : 0);
  const offAdj =
    shotType === 'three' ? (shooter.attrs.three - 70) * 0.0048 :
    shotType === 'mid' ? (shooter.attrs.mid - 70) * 0.005 :
    (shooter.attrs.inside - 70) * 0.004 + (shooter.attrs.ath - 70) * 0.0015;
  const baseMake: Record<string, number> = { three: 0.33, mid: 0.49, inside: 0.62 };
  let makeP = baseMake[shotType] + offAdj - defAdj + spacingAdj + fatigueAdj + offEff + defEff;
  makeP = clamp(makeP, 0.03, 0.8);

  // 投篮犯规 → 罚球（真正采用 skills.ft；仅最后一罚不中才争抢篮板）
  const foulP = shotType === 'three' ? 0.06 : shotType === 'mid' ? 0.1 : 0.17;
  if (rng() < foulP) {
    const nFT = shotType === 'three' ? 3 : 2;
    const ftSkill = shooter.skills?.ft ?? shooter.attrs.mid;
    const ftP = clamp(0.77 + (ftSkill - 70) * 0.003, 0.50, 0.94);
    let made = 0;
    let lastMissed = false;
    for (let i = 0; i < nFT; i++) {
      const hit = rng() < ftP;
      if (hit) made++;
      lastMissed = !hit;
    }
    const sb = box(off, shooter);
    sb.fta += nFT; sb.ftm += made; sb.pts += made;
    box(def, defender).pf++;
    if (made > 0) {
      addScore(off, made);
      scorePm(off, def, offLine, defLine, made);
    }
    if (lastMissed) {
      reboundAfterMiss(rng, off, def, offLine, defLine, true);
    }
    return;
  }

  // 盖帽判定（近筐出手；被盖帽记作投失，65% 防守方收板，35% 进攻方抢回并补篮）
  const rimFactor = shotType === 'inside' ? 1 : shotType === 'mid' ? 0.2 : 0;
  const blkP = rimFactor * clamp(0.12 + (defender.attrs.def - 70) * 0.003 + (defender.height - shooter.height) * 0.012 - (shooter.attrs.ath - 70) * 0.001, 0.015, 0.3);
  if (rng() < blkP) {
    const sb = box(off, shooter);
    sb.fga++;
    const db = box(def, defender);
    db.blk++;
    if (rng() < 0.65) {
      db.dr++; db.reb++;
    } else {
      const orb = weightedBy(rng, offLine, (x) => Math.max(0.1, Math.pow(x.attrs.reb / 70, 1.5) + ((x.body?.hustle ?? 70) - 70) * 0.004));
      const pb = box(off, orb);
      pb.or++; pb.reb++;
      const putP = clamp(0.45 + (orb.attrs.inside - 70) * 0.005, 0.15, 0.68);
      pb.fga++;
      if (rng() < putP) {
        pb.fgm++; pb.pts += 2;
        addScore(off, 2);
        scorePm(off, def, offLine, defLine, 2);
      }
    }
    return;
  }

  const madeShot = rng() < makeP;
  const sb = box(off, shooter);
  sb.fga++;
  if (shotType === 'three') sb.tpa++;
  if (madeShot) {
    sb.fgm++;
    if (shotType === 'three') sb.tpm++;
    sb.pts += shotType === 'three' ? 3 : 2;
  }

  if (madeShot) {
    const pts = shotType === 'three' ? 3 : 2;
    addScore(off, pts);
    scorePm(off, def, offLine, defLine, pts);
    const astP =
      shooter === handler
        ? (shotType === 'three' ? 0.5 : shotType === 'mid' ? 0.3 : 0.2)
        : (shotType === 'three' ? 0.92 : shotType === 'mid' ? 0.8 : 0.6);
    if (rng() < astP && offLine.length >= 2) {
      if (shooter === handler) {
        const mates = offLine.filter((p) => p !== shooter);
        const aw = mates.map((p) => Math.max(0.05, Math.pow(p.attrs.pas / 65, 2.5) * (p.pos === 'PG' ? 1.5 : 1)));
        const asum = aw.reduce((a, b) => a + b, 0);
        let ar = rng() * asum;
        let ai = 0;
        for (let i = 0; i < mates.length; i++) { ar -= aw[i]; if (ar <= 0) { ai = i; break; } }
        box(off, mates[ai]).ast++;
      } else {
        box(off, handler).ast++;
      }
    }
  } else {
    reboundAfterMiss(rng, off, def, offLine, defLine, false);
  }
}

// 投失后的篮板与二次进攻（含拼劲 hustle 加成；罚球前板也可直接补篮）
function reboundAfterMiss(
  rng: Rng, off: Side, def: Side, offLine: Player[], defLine: Player[], isFT: boolean
): void {
  const offReb = offLine.reduce((a, p) => a + p.attrs.reb, 0) / offLine.length;
  const defReb = defLine.reduce((a, p) => a + p.attrs.reb, 0) / defLine.length;
  let orP = 0.165 + (offReb - 70) * 0.0022 - (defReb - 70) * 0.0022 + (isFT ? -0.06 : 0);
  orP = clamp(orP, 0.05, 0.30);
  if (rng() < orP) {
    const p = weightedBy(rng, offLine, (x) => Math.max(0.1, Math.pow(x.attrs.reb / 70, 1.5) + ((x.body?.hustle ?? 70) - 70) * 0.004));
    const pb = box(off, p);
    pb.or++; pb.reb++;
    // 二次进攻：直接补篮一次
    const makeP = clamp(0.5 + (p.attrs.inside - 70) * 0.005 + (p.attrs.ath - 70) * 0.001 - (isFT ? 0.07 : 0.05), 0.15, 0.72);
    pb.fga++;
    if (rng() < makeP) {
      pb.fgm++; pb.pts += 2;
      addScore(off, 2);
      scorePm(off, def, offLine, defLine, 2);
    } else {
      reboundAfterMiss(rng, off, def, offLine, defLine, false);
    }
  } else {
    const p = weightedBy(rng, defLine, (x) => Math.max(0.1, Math.pow(x.attrs.reb / 70, 1.5) + ((x.body?.hustle ?? 70) - 70) * 0.004));
    const db = box(def, p);
    db.dr++; db.reb++;
  }
}

function weightedBy(rng: Rng, list: Player[], w: (p: Player) => number): Player {
  const ws = list.map(w);
  const sum = ws.reduce((a, b) => a + b, 0) || 1;
  let r = rng() * sum;
  for (let i = 0; i < list.length; i++) {
    r -= ws[i];
    if (r <= 0) return list[i];
  }
  return list[list.length - 1];
}

// ---------- v0.3.1 自定义轮换：任一球员设置了 min 即进入手动模式（全队统一按目标分钟调度） ----------
// ---------- v0.3.7 伤病系统：身体素质（耐久/体能/负荷）+ 出场时间 → 伤停概率 ----------
// 每场每名"可能出场"球员独立判定：p = 0.004 × 耐久因子 × 负荷因子 × 球权因子
function injuryRisk(p: Player, team: Team): number {
  const dur = p.body?.durability ?? 70;
  const rf = clamp((100 - dur) / 60, 0.35, 1.6);       // 耐久低 → 易伤（70 耐久 ≈ 0.5）
  const avg = targetMinutes(p, team);                   // 出场负荷（自动档 36/12/0）
  const mf = clamp(0.55 + avg / 48, 0.55, 1.6);
  const uf = 1 + (p.usage ?? 0) * 0.02;
  return 0.004 * rf * mf * uf;
}

function rollInjury(rng: Rng): Injury {
  const r = rng();
  if (r < 0.3) return { type: '轻微扭伤', games: 1 };
  if (r < 0.6) return { type: '肌肉拉伤', games: 2 + Math.floor(rng() * 4) };   // 2-5
  if (r < 0.85) return { type: '脚踝扭伤', games: 1 + Math.floor(rng() * 4) };  // 1-4
  if (r < 0.97) return { type: '膝盖酸痛', games: 3 + Math.floor(rng() * 7) };  // 3-9
  return { type: '手腕骨折', games: 15 + Math.floor(rng() * 26) };              // 15-40 大伤
}

// 赛前伤病处理：已有伤停递减（本场仍无法出场）；健康球员按概率新增伤病。
// 返回本场新发生的伤病（联赛层用于给用户球护士播报）。
function pregameInjury(team: Team, irng: Rng): { name: string; type: string; games: number; tid: number }[] {
  const out: { name: string; type: string; games: number; tid: number }[] = [];
  for (const p of team.players) {
    if (p.injury) {
      p.injury.games--;
      if (p.injury.games <= 0) { p.injury = null; continue; } // 本场复出
      continue; // 本场继续伤停
    }
    // 只对"本场可能出场"的人判定（深度 0-1 或设置了正分钟）
    const idx = posDepth(team, p.pos).indexOf(p);
    const plays = (p.min != null && p.min > 0) || (p.min == null && idx < 2);
    if (!plays) continue;
    if (irng() < injuryRisk(p, team)) {
      p.injury = rollInjury(irng);
      out.push({ name: p.name, type: p.injury.type, games: p.injury.games, tid: team.id });
    }
  }
  return out;
}

// 伤停中球员不可入选阵容（该位置自动由后续深度顶上）
function available(list: Player[]): Player[] {
  return list.filter((p) => !(p.injury && p.injury.games > 0));
}

// v2.3.0：该位置可用球员不足 2 人时（交易/伤病后只剩独苗）从相邻位置借人补位，
// 否则那名球员会打满 48 分钟（真实名单湖人 PG 只有东契奇一人时曾出现"场均 48 分钟、38 分"）。
// 正常球队（每位置 ≥2 人）行为完全不变。
const ADJ_POS: Record<Pos, Pos[]> = {
  PG: ['SG', 'SF'], SG: ['PG', 'SF'], SF: ['SG', 'PF'], PF: ['SF', 'C'], C: ['PF', 'SF'],
};
function depthList(team: Team, pos: Pos, taken?: Set<number>, lines?: Map<number, BoxLine>): Player[] {
  const notFouledOut = (p: Player) => !lines || (lines.get(p.id)?.pf ?? 0) < 6;
  const own = available(posDepth(team, pos)).filter((p) => !taken?.has(p.id) && notFouledOut(p));
  if (own.length >= 2) return own;
  // 借人时优先借相邻位置中实力最强的可用替补（depth >= 1），不足再借首发或其它位置
  const pickFrom = (list: Pos[], allowStarters = false) => {
    const extra: { p: Player; depth: number }[] = [];
    for (const adj of list) {
      available(posDepth(team, adj)).forEach((p, i) => {
        if (!taken?.has(p.id) && !own.includes(p) && notFouledOut(p) && (allowStarters || i >= 1)) {
          extra.push({ p, depth: i });
        }
      });
    }
    extra.sort((a, b) => b.p.ovr - a.p.ovr || a.depth - b.depth);
    return extra.map((x) => x.p);
  };
  const near = pickFrom(ADJ_POS[pos], false);
  if (near.length) return [...own, ...near];
  const anySub = pickFrom(['PG', 'SG', 'SF', 'PF', 'C'].filter((k) => k !== pos) as Pos[], false);
  if (anySub.length) return [...own, ...anySub];
  const anyHealthy = pickFrom(['PG', 'SG', 'SF', 'PF', 'C'].filter((k) => k !== pos) as Pos[], true);
  return anyHealthy.length ? [...own, ...anyHealthy] : own;
}

export function manualRotation(team: Team): boolean {
  return team.players.some((p) => p.min != null);
}

// 自动档位（与 REST 引擎语义对齐）：首发约 36 分钟 / 第一替补 12 / 其余 0（垃圾时间才上）
export const AUTO_MINUTES = [36, 12, 0];

// ---------- v2.3.0 手动轮换：预计算"每分钟阵容表" ----------
// ⚠️ 此前的实现是"每回合重新比较谁的剩余时间最多"，粒度太细：
//    同一位置的两人会按「防守回合选 A、进攻回合选 B」交替上场，结果
//    A 只在防守时在场（一辈子不投篮，实测 36 分钟 0 出手）、B 只在进攻时在场（包办全部出手）。
//    现在改为预计算 48 分钟的固定排班（最大余额法交错），分钟级稳定：
//    攻防两端的同一分钟用同一批人，出手机会自然均分。
const planCache = new WeakMap<Team, { sig: string; plans: Record<string, Player[]> }>();

function rotationSig(team: Team): string {
  let s = String(team.players.length);
  for (const p of team.players) s += `|${p.id}.${p.pos}.${p.min ?? 'a'}.${p.injury ? p.injury.games : 0}`;
  return s;
}

function rotationPlan(team: Team, pos: Pos): Player[] {
  const sig = rotationSig(team);
  let entry = planCache.get(team);
  if (!entry || entry.sig !== sig) {
    entry = { sig, plans: {} };
    planCache.set(team, entry);
  }
  const hit = entry.plans[pos];
  if (hit) return hit;
  const list = available(posDepth(team, pos));
  const plan: Player[] = [];
  if (list.length === 0) {
    entry.plans[pos] = plan;
    return plan;
  }
  const targets = list.map((p) => Math.max(0, targetMinutes(p, team)));
  const sum = targets.reduce((a, b) => a + b, 0);
  if (sum <= 0) {
    for (let m = 0; m < 48; m++) plan.push(list[0]); // 全员无目标时间 → 首发打满（旧行为）
  } else {
    const acc = list.map(() => 0);
    const step = targets.map((t) => t / sum);
    for (let m = 0; m < 48; m++) {
      let best = 0;
      for (let i = 0; i < list.length; i++) {
        acc[i] += step[i];
        if (acc[i] > acc[best]) best = i;
      }
      plan.push(list[best]);
      acc[best] -= 1;
    }
  }
  entry.plans[pos] = plan;
  return plan;
}

// 手动模式球员目标分钟（p.min ?? 当前轮换深度默认档）
export function targetMinutes(p: Player, team: Team): number {
  if (p.min != null) return p.min;
  const idx = posDepth(team, p.pos).indexOf(p);
  return AUTO_MINUTES[Math.min(idx, AUTO_MINUTES.length - 1)];
}

// 手动模式首发 = 位置内目标时间最高者（与调度贪心一致，保证 starts 统计吻合；伤停者除外）
export function manualStarter(team: Team, pos: Pos): Player | undefined {
  const list = available(posDepth(team, pos));
  if (!list.length) return undefined;
  let best: Player | undefined;
  let bt = -1;
  for (const p of list) {
    const t = targetMinutes(p, team);
    if (t > bt) { bt = t; best = p; }
  }
  return best;
}

// 每分钟场上阵容（含 6 犯毕业、加时最佳五人、季后赛紧轮换与缺人兜底）
function sideLineup(team: Team, minute: number, diff: number, lines?: Map<number, BoxLine>, poff = false): Player[] {
  const isOt = minute >= 48;
  const garbage = !isOt && (poff ? Math.abs(diff) >= 18 && minute >= 42 : Math.abs(diff) >= 14 && minute >= 40);
  const POS5: Pos[] = ['PG', 'SG', 'SF', 'PF', 'C'];
  const notFouledOut = (p: Player) => !lines || (lines.get(p.id)?.pf ?? 0) < 6;
  const out: Player[] = [];
  const taken = new Set<number>();

  if (isOt) {
    // 加时赛：始终派各位置最佳健康未毕业球员（手动模式不再锁死第 48 分钟）
    for (const pos of POS5) {
      const cand = depthList(team, pos, taken, lines)[0];
      if (cand) { out.push(cand); taken.add(cand.id); }
    }
  } else if (manualRotation(team)) {
    const m = Math.max(0, Math.min(47, minute));
    for (const pos of POS5) {
      let pick: Player | undefined;
      if (garbage) {
        const list = available(posDepth(team, pos)).filter((p) => !taken.has(p.id) && notFouledOut(p));
        if (list.length) {
          const third = list.filter((p) => Math.max(0, targetMinutes(p, team)) === 0);
          const pool = third.length ? third : list;
          pick = pool[Math.floor(minute / 2) % pool.length] ?? list[0];
        }
      } else {
        const plan = rotationPlan(team, pos);
        const cand = plan[m];
        if (cand && !taken.has(cand.id) && notFouledOut(cand)) pick = cand;
      }
      if (!pick) pick = depthList(team, pos, taken, lines)[0];
      if (pick) { out.push(pick); taken.add(pick.id); }
    }
  } else {
    for (const pos of POS5) {
      const list = depthList(team, pos, taken, lines);
      let pick: Player | undefined;
      const w = restWindow(pos, minute, poff);
      if (w < 0) pick = list[0];
      else pick = list[1] ?? list[0];
      if (garbage && list.length > 3) {
        const gIdx = 3 + (Math.floor(minute / 2) % (list.length - 3));
        pick = list[gIdx];
      }
      if (!pick && list.length) pick = list[0];
      if (pick) { out.push(pick); taken.add(pick.id); }
    }
  }

  // 防极端伤病潮 / 6 犯满潮：凑足 5 人绝不 4 打 5 崩溃
  if (out.length < 5) {
    const restHealthy = available(team.players)
      .filter((p) => !taken.has(p.id))
      .sort((a, b) => Number(notFouledOut(b)) - Number(notFouledOut(a)) || b.ovr - a.ovr);
    for (const p of restHealthy) {
      if (out.length >= 5) break;
      out.push(p); taken.add(p.id);
    }
  }
  if (out.length < 5) {
    const restInj = [...team.players]
      .filter((p) => !taken.has(p.id))
      .sort((a, b) => (a.injury?.games ?? 99) - (b.injury?.games ?? 99) || b.ovr - a.ovr);
    for (const p of restInj) {
      if (out.length >= 5) break;
      out.push(p); taken.add(p.id);
    }
  }
  return out;
}

function toBoxArray(side: Side): BoxLine[] {
  return Array.from(side.lines.values());
}

// ---------- 主入口 ----------
export interface GameOutcome {
  result: GameResult;
  otCount: number;
  injuries: { name: string; type: string; games: number; tid: number }[]; // 本场新伤病
}

// v1.2 球队气质对比赛的攻防系数（命中率增量；def 为负 = 让对手更难投进）
export interface TeamMods {
  off: number;
  def: number;
}

// 羁绊：统计健康前 10 核心轮换同标签人数（2 人起生效，最高按 4 人封顶）
export function bondMods(team: Team): { off: number; def: number } {
  const active = available(team.players).sort((a, b) => b.ovr - a.ovr).slice(0, 10);
  const cnt: Record<string, number> = {};
  for (const p of active) {
    if (!p.tags) continue;
    for (const t of p.tags) cnt[t] = (cnt[t] ?? 0) + 1;
  }
  let off = 0;
  let def = 0;
  for (const n of Object.values(cnt)) {
    if (n >= 2) {
      const k = Math.min(n - 1, 3) * 0.0025;
      off += k;
      def += k * 0.6;
    }
  }
  return { off: Math.min(0.015, off), def: Math.min(0.010, def) };
}

// 由球队气质计算比赛加成：
// - 主场保底加成 + 粉丝差（小市场主场仍有正收益）
// - 化学反应 / 球队纪律 / 商业价值均进入实战系数
export function teamEffMods(team: Team, isHome: boolean, poff: boolean, avgFans: number): TeamMods {
  const style = team.style;
  const coach = team.coachStyle;
  const rel = clamp(team.fans / Math.max(1, avgFans), 0.5, 1.5);
  const homeBase = coach === 'brand' ? 0.36 : 0.30;
  const baseHca = isHome ? 0.012 : 0;
  const fan = baseHca + (isHome ? homeBase : 0.10) * (rel - 1) * 0.025;
  const brandMod = (team.brand - 50) * 0.00025;
  const chem = (team.chemistry - 50) * (poff ? 0.0008 : 0.0005);
  const disc = (team.discipline - 50) * (poff ? 0.0003 : 0.0005);
  const bond = bondMods(team);
  const active = available(team.players).sort((a, b) => b.ovr - a.ovr).slice(0, 10);
  let off = fan + brandMod + chem + bond.off;
  let def = -disc - bond.def;
  if (style === 'youth') {
    const young = active.filter((p) => p.age <= 29).length;
    off += Math.min(0.008, young * 0.0012);
  } else if (style === 'star') {
    const stars = active.filter((p) => p.ovr >= 90).length;
    off += Math.min(0.0075, stars * 0.0025);
  }
  if (coach === 'iron') {
    def -= poff ? 0.008 : 0.004;
  }
  return { off, def };
}

export function simulateGame(
  awayTeam: Team,
  homeTeam: Team,
  rng: Rng,
  // v2.5.0：'playoff' = 累加进"季后赛独立统计"（poGp/poStats），常规赛与季后赛数据分开记录
  accumulate: boolean | 'playoff' = true,
  injurySeed?: number,
  mods?: { away: TeamMods | null; home: TeamMods | null; poff?: boolean }
): GameOutcome {
  const irng = mulberry32(injurySeed ?? 0x9e3779b9);
  const injuries = [
    ...pregameInjury(awayTeam, irng),
    ...pregameInjury(homeTeam, irng),
  ];

  const away = newSide(awayTeam);
  const home = newSide(homeTeam);
  const awayMods = mods?.away ?? { off: 0, def: 0 };
  const homeMods = mods?.home ?? { off: 0, def: 0 };
  const isPoff = Boolean(mods?.poff || accumulate === 'playoff');

  const paceAvg = (awayTeam.pace + homeTeam.pace) / 2;
  const awayT = Math.max(80, Math.round(paceAvg + gauss(rng) * 3));
  const homeT = Math.max(80, Math.round(paceAvg + gauss(rng) * 3));
  // 保持偶数回合，主客队常规时间进攻次数完全对等
  const totalSeq = Math.max(160, Math.round((awayT + homeT) / 2) * 2);
  const offFirst = rng() < 0.5;

  let seq = 0;
  let minute = 0;
  while (seq < totalSeq) {
    const isAwayOff = offFirst ? seq % 2 === 0 : seq % 2 === 1;
    const off = isAwayOff ? away : home;
    const def = isAwayOff ? home : away;
    minute = Math.min(47, Math.floor((seq * 48) / totalSeq));
    const offLine = sideLineup(off.team, minute, off.score - def.score, off.lines, isPoff);
    const defLine = sideLineup(def.team, minute, def.score - off.score, def.lines, isPoff);
    for (const p of offLine) box(off, p).min++;
    for (const p of defLine) box(def, p).min++;
    possession(
      rng, off, def, offLine, defLine,
      (isAwayOff ? awayMods : homeMods).off,
      (isAwayOff ? homeMods : awayMods).def
    );
    seq++;
  }

  // 加时（最多 3 个；偶数回合保证球权均等）
  let ot = 0;
  let totalPoss = totalSeq;
  while (away.score === home.score && ot < 3) {
    ot++;
    const otTotal = Math.max(12, Math.round(paceAvg / 4.8 / 2) * 2);
    totalPoss += otTotal;
    let oi = 0;
    while (oi < otTotal) {
      const isAwayOff = offFirst ? oi % 2 === 0 : oi % 2 === 1;
      const off = isAwayOff ? away : home;
      const def = isAwayOff ? home : away;
      const m = 48 + Math.floor((oi * 5) / otTotal);
      const offLine = sideLineup(off.team, m, off.score - def.score, off.lines, isPoff);
      const defLine = sideLineup(def.team, m, def.score - off.score, def.lines, isPoff);
      for (const p of offLine) box(off, p).min++;
      for (const p of defLine) box(def, p).min++;
      possession(
        rng, off, def, offLine, defLine,
        (isAwayOff ? awayMods : homeMods).off,
        (isAwayOff ? homeMods : awayMods).def
      );
      oi++;
    }
  }
  if (away.score === home.score) {
    const awayWins = rng() < 0.5;
    const winSide = awayWins ? away : home;
    const loseSide = awayWins ? home : away;
    const winLine = sideLineup(winSide.team, 48, 0, winSide.lines, isPoff);
    const loseLine = sideLineup(loseSide.team, 48, 0, loseSide.lines, isPoff);
    const pool = available(winSide.team.players);
    const hero = (winLine.length ? winLine : (pool.length ? pool : winSide.team.players))
      .slice().sort((a, b) => b.ovr - a.ovr)[0];
    winSide.score++;
    if (hero) {
      const hb = box(winSide, hero);
      hb.fta++; hb.ftm++; hb.pts++;
      scorePm(winSide, loseSide, winLine, loseLine, 1);
    }
  }

  // 分钟换算：常规 240 + 每个加时 25 分钟
  const scale = (240 + ot * 25) / (totalPoss * 5);
  for (const line of away.lines.values()) {
    line.min = Math.round(line.min * scale);
  }
  for (const line of home.lines.values()) {
    line.min = Math.round(line.min * scale);
  }

  if (accumulate) {
    const playoff = accumulate === 'playoff';
    for (const side of [away, home]) {
      const starterIds = new Set<number>();
      for (const pos of ['PG', 'SG', 'SF', 'PF', 'C'] as Pos[]) {
        const f = manualRotation(side.team)
          ? manualStarter(side.team, pos)
          : (side.team.players.find((q) => q.pos === pos && !(q.injury && q.injury.games > 0))
            ?? side.team.players.find((q) => q.pos === pos));
        if (f) starterIds.add(f.id);
      }
      for (const p of side.team.players) {
        const l = side.lines.get(p.id)!;
        if (
          l.min === 0 && l.fga === 0 && l.fta === 0 && l.pf === 0 && l.tov === 0
          && l.or === 0 && l.dr === 0 && l.ast === 0 && l.stl === 0 && l.blk === 0
        ) continue; // 未出场
        if (playoff) p.poGp = (p.poGp ?? 0) + 1;
        else {
          p.gp++;
          if (starterIds.has(p.id)) p.starts++;
        }
        const s = playoff ? (p.poStats ?? freshStatLine()) : p.stats;
        s.min += l.min; s.pts += l.pts; s.reb += l.reb; s.ast += l.ast; s.stl += l.stl;
        s.blk += l.blk; s.tov += l.tov; s.pf += l.pf; s.fgm += l.fgm; s.fga += l.fga;
        s.tpm += l.tpm; s.tpa += l.tpa; s.ftm += l.ftm; s.fta += l.fta; s.or += l.or; s.dr += l.dr;
        if (playoff && !p.poStats) p.poStats = s;
      }
    }
  }

  const result: GameResult = {
    day: 0,
    awayId: awayTeam.id,
    homeId: homeTeam.id,
    awayScore: away.score,
    homeScore: home.score,
    awayBox: toBoxArray(away),
    homeBox: toBoxArray(home),
  };

  return { result, otCount: ot, injuries };
}
