// 标题屏：多槽位存档 / 规则分流 / 选队预览 / 风格选择
import { useMemo, useState } from 'react';
import { SAVE_SLOTS, type GameApi } from './useGame';
import { TEAMS } from '../engine/data';
import { REAL_ROSTER } from '../engine/realRoster';
import {
  createRealLeague, TEAM_STYLES, COACH_STYLES,
  applyTeamStyle, applyCoachStyle, salaryFor, type StyleOption,
} from '../engine/gen';
import { SALARY_CAP, TAX_LINE } from '../engine/league';
import { TeamLogo } from './TeamLogo';
import { useBackdropRotation } from './backdrops';
import { RULES } from './RulesModal';
import { ConfirmModal } from './ConfirmModal';
import { money } from './format';

const SLOT_LABEL: Record<string, string> = {
  slot1: '存档 1',
  slot2: '存档 2',
  slot3: '存档 3',
  auto: '旧版自动档',
};

export function TitleScreen({ api, onOpenRules }: { api: GameApi; onOpenRules: () => void }) {
  const [stage, setStage] = useState<'menu' | 'guide' | 'rules' | 'pick' | 'style' | 'coach'>('menu');
  const [targetSlot, setTargetSlot] = useState<string>('slot1');
  const [chosenTeam, setChosenTeam] = useState<number | null>(null);
  const [teamStyle, setTeamStyle] = useState<'youth' | 'star' | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<string | null>(null);
  const [confirmOverwriteSlot, setConfirmOverwriteSlot] = useState<string | null>(null);

  const { srcs, active } = useBackdropRotation();

  const slotMap = useMemo(() => {
    const m = new Map(api.slots.map((s) => [s.name, s]));
    return m;
  }, [api.slots]);

  // 预计算每支球队实力、当家球星与薪资，方便选队决策
  const teamSummaries = useMemo(() => {
    return TEAMS.map((info, i) => {
      const r = REAL_ROSTER[i];
      if (!r) return { ovr: 75, stars: '', payroll: 0, capTag: '' };
      const sorted = [...r.players].sort((a, b) => b.o - a.o);
      const top5 = sorted.slice(0, 5);
      const ovr = top5.length ? Math.round(top5.reduce((s, p) => s + p.o, 0) / top5.length) : 75;
      const stars = sorted.slice(0, 2).map((p) => `${p.n.split('·').pop()} ${p.o}`).join(' · ');
      const payroll = r.players.reduce((s, p) => s + salaryFor(p.o), 0);
      const capTag = payroll > TAX_LINE ? '超税线' : payroll > SALARY_CAP ? '帽上' : '有空间';
      return { ovr, stars, payroll, capTag };
    });
  }, []);

  const fmtDate = (ms?: number) => (ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '');

  const pickTeam = (teamId: number) => {
    setChosenTeam(teamId);
    setTeamStyle(null);
    setStage('style');
  };

  const pickTeamStyle = (c: StyleOption) => {
    setTeamStyle(c.id as 'youth' | 'star');
    setStage('coach');
  };

  const startNew = (coach: StyleOption) => {
    if (chosenTeam == null || busy) return;
    setBusy(true);
    setTimeout(() => {
      try {
        const seed = Math.floor(Math.random() * 1_000_000_000);
        const l = createRealLeague(seed);
        l.userTeamId = chosenTeam;
        applyTeamStyle(l, teamStyle);
        applyCoachStyle(l, coach.id as 'iron' | 'locker' | 'brand');
        api.startNew(l, targetSlot);
      } finally {
        setBusy(false);
      }
    }, 10);
  };

  const doContinue = async (slotName?: string) => {
    if (busy) return;
    setErr(null);
    setBusy(true);
    const ok = slotName ? await api.loadSlot(slotName) : await api.continueGame();
    setBusy(false);
    if (!ok) setErr(api.loadError || '没有找到可继续的存档');
  };

  const doNewInSlot = (slot: string) => {
    if (slotMap.has(slot)) {
      setConfirmOverwriteSlot(slot);
      return;
    }
    setTargetSlot(slot);
    setStage('guide');
  };

  const doNewAutoSlot = () => {
    const empty = SAVE_SLOTS.find((s) => !slotMap.has(s));
    if (empty) {
      setTargetSlot(empty);
      setStage('guide');
      return;
    }
    // 三个槽位全满 → 提示覆盖最近最少用（最后一个）
    const oldest = api.slots.filter((s) => SAVE_SLOTS.includes(s.name as typeof SAVE_SLOTS[number])).slice(-1)[0]?.name ?? 'slot1';
    setConfirmOverwriteSlot(oldest);
  };

  const bg = (
    <>
      <div className="title-bg" style={{ backgroundImage: `url(${srcs[0]})`, opacity: active === 0 ? 1 : 0 }} />
      <div className="title-bg-alt" style={{ backgroundImage: `url(${srcs[1]})`, opacity: active === 1 ? 1 : 0 }} />
      <div className="title-bg-overlay" />
    </>
  );

  if (stage === 'guide') {
    return (
      <div className="pick-screen">
        {bg}
        <div className="pick-head">
          <button className="btn" onClick={() => setStage('menu')}>← 返回</button>
          <div className="pick-title">开始之前 · {SLOT_LABEL[targetSlot] ?? targetSlot}</div>
        </div>
        <div className="guide-grid">
          <button className="guide-card" onClick={() => setStage('rules')}>
            <div className="gc-icon">📖</div>
            <div className="gc-name">我是新手</div>
            <div className="gc-desc">查看完整规则后再选队</div>
          </button>
          <button className="guide-card" onClick={() => setStage('pick')}>
            <div className="gc-icon">⚡</div>
            <div className="gc-name">我玩过</div>
            <div className="gc-desc">直接选择球队开始</div>
          </button>
        </div>
      </div>
    );
  }

  if (stage === 'rules') {
    return (
      <div className="pick-screen rules-screen">
        {bg}
        <div className="pick-head">
          <button className="btn" onClick={() => setStage('guide')}>← 返回</button>
          <div className="pick-title">规则总览</div>
          <button className="btn primary" onClick={() => setStage('pick')}>我懂了，去选队 →</button>
        </div>
        <div className="rules-wrap">
          {RULES.map((sec) => (
            <div className="rules-card" key={sec.title}>
              <div className="rc-title">{sec.icon} {sec.title}</div>
              <ul className="rc-list">
                {sec.items.map((it) => <li key={it}>{it}</li>)}
              </ul>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (stage === 'pick') {
    const renderTeamCard = (t: (typeof TEAMS)[number], id: number, confClass: string, confLabel: string) => {
      const sum = teamSummaries[id];
      return (
        <button className={`team-card ${confClass}`} key={t.abbr} onClick={() => pickTeam(id)}>
          <TeamLogo abbr={t.abbr} size="md" />
          <div className="tc-top">
            <span className="tc-abbr">{t.abbr}</span>
            <span className="tc-ovr">战力 {sum.ovr}</span>
          </div>
          <span className="tc-name">{t.city} {t.name}</span>
          <span className="tc-stars">{sum.stars}</span>
          <span className="tc-cap">薪资 {money(sum.payroll)} · {sum.capTag}</span>
          <span className={`tc-conf ${confClass}`}>{confLabel}</span>
        </button>
      );
    };
    return (
      <div className="pick-screen">
        {bg}
        <div className="pick-head">
          <button className="btn" onClick={() => setStage('guide')}>← 返回</button>
          <div className="pick-title">选择你的球队</div>
        </div>
        <div className="pick-scroll">
          <div className="conf-sec-title east">🏀 东部联盟</div>
          <div className="team-grid">
            {TEAMS.filter((t) => t.conf === 'EAST').map((t, i) => renderTeamCard(t, i, 'conf-east', '东部'))}
          </div>
          <div className="conf-sec-title west">🔥 西部联盟</div>
          <div className="team-grid">
            {TEAMS.filter((t) => t.conf === 'WEST').map((t, i) => renderTeamCard(t, 15 + i, 'conf-west', '西部'))}
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'style' || stage === 'coach') {
    const t = chosenTeam != null ? TEAMS[chosenTeam] : null;
    const isStyle = stage === 'style';
    const options = isStyle ? TEAM_STYLES : COACH_STYLES;
    return (
      <div className="pick-screen culture-screen">
        {bg}
        <div className="pick-head">
          <button className="btn" disabled={busy} onClick={() => setStage(isStyle ? 'pick' : 'style')}>← 返回{isStyle ? '选队' : '球队风格'}</button>
          <div className="pick-title">
            {isStyle ? '选择球队风格' : '选择执教风格'}{t ? `（${t.city} ${t.name}）` : ''}
          </div>
        </div>
        <div className="culture-grid center-col">
          {options.map((c) => (
            <button
              className="culture-card"
              key={c.id}
              disabled={busy}
              onClick={() => (isStyle ? pickTeamStyle(c) : startNew(c))}
            >
              <div className="cc-icon">{c.icon}</div>
              <div className="cc-name">{c.name}</div>
              <div className="cc-desc">{c.desc}</div>
            </button>
          ))}
        </div>
        {busy && <div className="busy-tip">⏳ 正在生成联赛赛程，请稍候…</div>}
      </div>
    );
  }

  const displaySlots = [
    ...SAVE_SLOTS,
    ...(slotMap.has('auto') ? ['auto'] : []),
  ];

  return (
    <div className="title-screen">
      {bg}
      <div className="title-card wide">
        <div className="title-hero">
          <div className="title-logo">🏀</div>
          <h1 className="title-name">NBA 经理</h1>
        </div>
        <div className="menu-stack">
          {api.hasSave && (
            <button className="menu-btn primary" disabled={busy} onClick={() => void doContinue()}>
              ▶ 继续最近存档
            </button>
          )}
          <div className="menu-sub-actions">
            <button className="menu-btn" disabled={busy} onClick={doNewAutoSlot}>
              ✨ 开始新游戏
            </button>
            <button className="menu-btn ghost" disabled={busy} onClick={onOpenRules}>
              📖 玩法规则
            </button>
          </div>
        </div>

        <div className="slot-list">
          {displaySlots.map((slotName) => {
            const item = slotMap.get(slotName);
            const m = item?.meta;
            return (
              <div className={`slot-row ${item ? 'used' : 'empty'}`} key={slotName}>
                <div className="slot-main">
                  <div className="slot-name">{SLOT_LABEL[slotName] ?? slotName}</div>
                  {item ? (
                    <div className="slot-info">
                      {m ? (
                        <>
                          <TeamLogo abbr={m.teamAbbr} size="xs" />
                          <b>{m.teamName}</b>
                          <span>第 {m.season} 季 · {m.win}-{m.loss} · {m.offseason ? '休赛期' : `第 ${m.day} 天`}</span>
                        </>
                      ) : (
                        <span>已保存进度</span>
                      )}
                      <span className="dim">{fmtDate(item.mtime)}</span>
                    </div>
                  ) : (
                    <div className="slot-info dim">空存档位</div>
                  )}
                </div>
                <div className="slot-actions">
                  {item ? (
                    <>
                      <button className="btn primary sm" disabled={busy} onClick={() => void doContinue(slotName)}>继续</button>
                      {slotName !== 'auto' && (
                        <button className="btn sm" disabled={busy} onClick={() => doNewInSlot(slotName)}>覆盖</button>
                      )}
                      <button className="btn danger sm" disabled={busy} onClick={() => setConfirmDeleteSlot(slotName)}>删除</button>
                    </>
                  ) : (
                    <button className="btn sm" disabled={busy} onClick={() => doNewInSlot(slotName)}>在此开档</button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {(err || api.loadError) && <div className="error-line">{err || api.loadError}</div>}
      </div>

      {confirmOverwriteSlot && (
        <ConfirmModal
          title="覆盖存档"
          message={`确定在「${SLOT_LABEL[confirmOverwriteSlot] ?? confirmOverwriteSlot}」开新档并覆盖现有进度吗？`}
          confirmText="覆盖并开新档"
          danger
          onCancel={() => setConfirmOverwriteSlot(null)}
          onConfirm={() => {
            const s = confirmOverwriteSlot;
            setConfirmOverwriteSlot(null);
            setTargetSlot(s);
            setStage('guide');
          }}
        />
      )}

      {confirmDeleteSlot && (
        <ConfirmModal
          title="删除存档"
          message={`确定永久删除「${SLOT_LABEL[confirmDeleteSlot] ?? confirmDeleteSlot}」吗？此操作无法撤销。`}
          confirmText="确认删除"
          danger
          onCancel={() => setConfirmDeleteSlot(null)}
          onConfirm={() => {
            const s = confirmDeleteSlot;
            setConfirmDeleteSlot(null);
            void api.deleteSlot(s);
          }}
        />
      )}
    </div>
  );
}
