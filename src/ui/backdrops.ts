// 真实 NBA 官方比赛照片背景（1280×720 WebP × 50 张）
// v2.7.1：标题屏与游戏内共用同一套背景，5 秒轮换；v1.1.0 改为持久化索引 + 有界滚动预加载。
import { useEffect, useState } from 'react';

const FILES = import.meta.glob('../assets/backdrops/*.webp', { eager: true, import: 'default' }) as Record<string, string>;
export const BACKDROPS: string[] = Object.values(FILES).sort();
const BG_MS = 5000; // 5 秒轮换一次

// 持久化当前背景索引，避免视图切换时跳回第一张
let currentIdx = 0;

// 有界滚动预加载（只保留最近 6 张 Image 引用，避免长玩占满解码缓存）
const preloaded = new Map<string, HTMLImageElement>();
function preload(src?: string): void {
  if (!src) return;
  if (preloaded.has(src)) return;
  while (preloaded.size >= 6) {
    const oldest = preloaded.keys().next().value;
    if (!oldest) break;
    preloaded.delete(oldest);
  }
  const im = new Image();
  im.src = src;
  preloaded.set(src, im);
}

export function useBackdropRotation(): { srcs: string[]; active: number } {
  const [srcs, setSrcs] = useState<string[]>(() => {
    const cur = BACKDROPS[currentIdx] ?? BACKDROPS[0] ?? '';
    const next = BACKDROPS[(currentIdx + 1) % Math.max(1, BACKDROPS.length)] ?? cur;
    return currentIdx % 2 === 0 ? [cur, next] : [next, cur];
  });
  const [active, setActive] = useState(() => currentIdx % 2);

  useEffect(() => {
    if (BACKDROPS.length === 0) return;
    preload(BACKDROPS[currentIdx]);
    preload(BACKDROPS[(currentIdx + 1) % BACKDROPS.length]);
    preload(BACKDROPS[(currentIdx + 2) % BACKDROPS.length]);
  }, []);

  useEffect(() => {
    if (BACKDROPS.length < 2) return;
    const t = window.setInterval(() => {
      currentIdx = (currentIdx + 1) % BACKDROPS.length;
      const layer = currentIdx % 2; // 交替写入另一层再切过去 → CSS 过渡出交叉淡入
      preload(BACKDROPS[(currentIdx + 1) % BACKDROPS.length]);
      preload(BACKDROPS[(currentIdx + 2) % BACKDROPS.length]);
      setSrcs((prev) => {
        const next = [...prev];
        next[layer] = BACKDROPS[currentIdx];
        return next;
      });
      setActive(layer);
    }, BG_MS);
    return () => window.clearInterval(t);
  }, []);

  return { srcs, active };
}
