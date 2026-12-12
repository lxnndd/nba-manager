// 游戏状态管理：league 真身存 ref（就地 mutate），tick 强制刷新 + 防抖自动存档 + 多槽位
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LeagueState, SaveFile } from '../engine/types';
import { SAVE_VERSION } from '../engine/types';
import { migrateSave } from '../engine/league';
import type { SaveMeta } from '../gm';

export const SAVE_SLOTS = ['slot1', 'slot2', 'slot3'] as const;
const LEGACY_SLOT = 'auto';
const lsKeyFor = (slot: string) => (slot === LEGACY_SLOT ? 'nba-manager-auto' : `nba-manager-${slot}`);

export interface GameApi {
  league: LeagueState | null;
  hasSave: boolean;
  saveTime: number | null;
  activeSlot: string;
  slots: SaveMeta[];
  dirty: boolean;
  saveError: string | null;
  loadError: string | null;
  recoveredNotice: string | null;
  clearNotices: () => void;
  tick: () => void;
  startNew: (l: LeagueState, slot?: string) => void;
  continueGame: () => Promise<boolean>;
  loadSlot: (slot: string) => Promise<boolean>;
  deleteSlot: (slot: string) => Promise<void>;
  refreshSlots: () => Promise<SaveMeta[]>;
  saveNow: () => Promise<boolean>;
  resetToTitle: () => Promise<void>;
}

function pack(l: LeagueState): SaveFile {
  return { kind: 'nba-manager-save', saveVersion: SAVE_VERSION, league: l, updatedAt: Date.now() };
}

function buildLocalMeta(slot: string, data: SaveFile): SaveMeta {
  const l = data.league;
  const t = l?.teams?.[l.userTeamId];
  return {
    name: slot,
    mtime: data.updatedAt || Date.now(),
    size: 0,
    meta: t ? {
      name: slot,
      teamId: t.id,
      teamName: `${t.city} ${t.name}`,
      teamAbbr: t.abbr,
      season: l.season,
      year: l.year,
      win: t.win,
      loss: t.loss,
      day: l.day,
      offseason: Boolean(l.offseason),
      updatedAt: data.updatedAt || Date.now(),
    } : undefined,
  };
}

export function useGame(): GameApi {
  const leagueRef = useRef<LeagueState | null>(null);
  const [league, setLeague] = useState<LeagueState | null>(null);
  const [slots, setSlots] = useState<SaveMeta[]>([]);
  const [activeSlot, setActiveSlot] = useState<string>('slot1');
  const activeSlotRef = useRef<string>('slot1');
  const [hasSave, setHasSave] = useState(false);
  const [saveTime, setSaveTime] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [recoveredNotice, setRecoveredNotice] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const revRef = useRef(0);
  const savedRevRef = useRef(0);
  const savingRef = useRef(false);

  const setSlot = useCallback((slot: string) => {
    activeSlotRef.current = slot;
    setActiveSlot(slot);
  }, []);

  const clearNotices = useCallback(() => {
    setSaveError(null);
    setLoadError(null);
    setRecoveredNotice(null);
  }, []);

  const refreshSlots = useCallback(async (): Promise<SaveMeta[]> => {
    try {
      if (window.gm) {
        const list = await window.gm.saveList();
        const filtered = list.filter((m) => SAVE_SLOTS.includes(m.name as typeof SAVE_SLOTS[number]) || m.name === LEGACY_SLOT);
        setSlots(filtered);
        setHasSave(filtered.length > 0);
        if (filtered[0]?.mtime) setSaveTime(filtered[0].mtime);
        return filtered;
      }
      const out: SaveMeta[] = [];
      for (const s of [...SAVE_SLOTS, LEGACY_SLOT]) {
        const raw = localStorage.getItem(lsKeyFor(s));
        if (!raw) continue;
        try {
          const parsed = JSON.parse(raw) as SaveFile;
          if (parsed?.league) out.push(buildLocalMeta(s, parsed));
        } catch { /* ignore */ }
      }
      out.sort((a, b) => b.mtime - a.mtime);
      setSlots(out);
      setHasSave(out.length > 0);
      if (out[0]?.mtime) setSaveTime(out[0].mtime);
      return out;
    } catch {
      return [];
    }
  }, []);

  const persist = useCallback(async (slot: string, data: SaveFile): Promise<{ ok: boolean; error?: string }> => {
    try {
      if (window.gm) {
        const r = await window.gm.saveWrite(slot, data);
        return r.ok ? { ok: true } : { ok: false, error: r.error || '写盘失败' };
      }
      localStorage.setItem(lsKeyFor(slot), JSON.stringify(data));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '保存失败' };
    }
  }, []);

  const flushSave = useCallback(async (): Promise<boolean> => {
    const cur = leagueRef.current;
    if (!cur) return false;
    if (savingRef.current) return false;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const targetRev = revRef.current;
    const slot = activeSlotRef.current;
    savingRef.current = true;
    const res = await persist(slot, pack(cur));
    savingRef.current = false;
    if (res.ok) {
      savedRevRef.current = targetRev;
      setSaveTime(Date.now());
      setHasSave(true);
      setSaveError(null);
      if (revRef.current === targetRev) {
        setDirty(false);
      } else if (leagueRef.current) {
        timerRef.current = window.setTimeout(() => { void flushSave(); }, 300);
      }
    } else {
      setSaveError(res.error || '保存失败，请检查磁盘空间或目录权限');
    }
    return res.ok;
  }, [persist]);

  const scheduleSave = useCallback(() => {
    revRef.current++;
    setDirty(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushSave();
    }, 900);
  }, [flushSave]);

  const tick = useCallback(() => {
    setLeague((prev) => {
      if (!prev) return prev;
      const next = { ...prev } as LeagueState;
      leagueRef.current = next;
      return next;
    });
    scheduleSave();
  }, [scheduleSave]);

  // 关窗同步写盘兜底，绝不丢失防抖窗口内的最后一次操作
  useEffect(() => {
    const onUnload = () => {
      const cur = leagueRef.current;
      if (cur && revRef.current > savedRevRef.current) {
        const snap = pack(cur);
        const slot = activeSlotRef.current;
        if (window.gm?.saveWriteSync) {
          window.gm.saveWriteSync(slot, snap);
        } else if (window.gm) {
          void window.gm.saveWrite(slot, snap);
        } else {
          try { localStorage.setItem(lsKeyFor(slot), JSON.stringify(snap)); } catch { /* ignore */ }
        }
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const startNew = useCallback((l: LeagueState, slot?: string) => {
    const targetSlot = slot || activeSlotRef.current || 'slot1';
    setSlot(targetSlot);
    setSaveError(null);
    setLoadError(null);
    setRecoveredNotice(null);
    leagueRef.current = l;
    setLeague(l);
    scheduleSave();
  }, [scheduleSave, setSlot]);

  const loadSlot = useCallback(async (slot: string): Promise<boolean> => {
    setLoadError(null);
    setRecoveredNotice(null);
    try {
      let data: SaveFile | null = null;
      let recovered = false;
      if (window.gm) {
        const r = await window.gm.saveRead(slot);
        if (!r.ok) {
          setLoadError(r.error || '读取存档失败');
          return false;
        }
        data = (r.data as SaveFile) ?? null;
        recovered = Boolean(r.recovered);
      } else {
        const raw = localStorage.getItem(lsKeyFor(slot));
        if (!raw) {
          setLoadError('没有找到可继续的存档');
          return false;
        }
        data = JSON.parse(raw) as SaveFile;
      }
      if (!data || !data.league) {
        setLoadError('存档内容无效或已损坏');
        return false;
      }
      migrateSave(data.league);
      setSlot(slot);
      leagueRef.current = data.league;
      setLeague(data.league);
      setSaveTime(data.updatedAt ?? Date.now());
      setHasSave(true);
      setDirty(false);
      setSaveError(null);
      if (recovered) setRecoveredNotice('主存档异常，已自动从最近一份备份恢复进度');
      savedRevRef.current = revRef.current;
      return true;
    } catch (err) {
      setLoadError(err instanceof Error ? `存档解析失败：${err.message}` : '读取存档失败');
      return false;
    }
  }, [setSlot]);

  const continueGame = useCallback(async (): Promise<boolean> => {
    const list = await refreshSlots();
    const first = list[0]?.name ?? LEGACY_SLOT;
    return loadSlot(first);
  }, [loadSlot, refreshSlots]);

  const deleteSlot = useCallback(async (slot: string): Promise<void> => {
    if (window.gm) {
      await window.gm.saveRemove(slot);
    } else {
      localStorage.removeItem(lsKeyFor(slot));
    }
    await refreshSlots();
  }, [refreshSlots]);

  const saveNow = useCallback(async (): Promise<boolean> => {
    return flushSave();
  }, [flushSave]);

  const resetToTitle = useCallback(async (): Promise<void> => {
    const cur = leagueRef.current;
    const needFlush = !!cur && revRef.current > savedRevRef.current;
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (needFlush && cur) {
      await flushSave();
    }
    leagueRef.current = null;
    setLeague(null);
    setDirty(false);
    await refreshSlots();
  }, [flushSave, refreshSlots]);

  useEffect(() => {
    void refreshSlots();
  }, [refreshSlots]);

  return {
    league, hasSave, saveTime, activeSlot, slots, dirty, saveError, loadError, recoveredNotice,
    clearNotices, tick, startNew, continueGame, loadSlot, deleteSlot, refreshSlots, saveNow, resetToTitle,
  };
}
