import React from 'react';
import { BookOpen, Play } from 'lucide-react';
import { CharacterProfile } from './DotTouchPanel';

interface DemoEntryProps {
  character: CharacterProfile;
  lastTouchSummary: string | null;
  onEnterTouchPanel: () => void;
  onOpenGuide: () => void;
}

export const DemoEntry: React.FC<DemoEntryProps> = ({
  character,
  lastTouchSummary,
  onEnterTouchPanel,
  onOpenGuide,
}) => {
  return (
    <div
      className="min-h-[100dvh] flex flex-col justify-between px-5 py-8 pb-safe"
      style={{
        background:
          'radial-gradient(circle at 50% 25%, #121a2b 0%, #080b12 65%)',
      }}
    >
      <div className="max-w-md w-full mx-auto pt-6 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-sky-400 tracking-wide">
            独立触碰面板演示入口
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
            3D 点阵触碰原型
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed">
            已停止 3D 渲染并释放场景资源。点击下方按钮重新载入模型，或查阅素体与 GLB 配件制作规范。
          </p>
        </div>

        <div className="rounded-2xl bg-[#0e1421] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-base font-semibold text-slate-100 truncate">
                {character.name}
              </div>
              <div className="text-xs text-slate-400 mt-0.5 truncate">
                {character.roleLabel} · 身高 1.68 m
              </div>
            </div>
            <span className="text-xs text-slate-400 shrink-0 tabular-nums">
              8 项 GLB 资产
            </span>
          </div>

          {lastTouchSummary && (
            <div className="pt-3 border-t border-white/8 text-xs text-slate-300">
              上次离开前触碰：{lastTouchSummary}
            </div>
          )}

          <button
            type="button"
            onClick={onEnterTouchPanel}
            className="w-full min-h-[48px] px-4 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>打开 3D 点阵触碰面板</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenGuide}
          className="w-full min-h-[48px] px-4 rounded-2xl bg-[#0e1421] border border-white/10 hover:bg-white/[0.04] text-slate-200 text-sm font-medium flex items-center justify-between active:scale-[0.99] transition-transform"
        >
          <span className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-sky-400" />
            <span>配件制作说明与 GLB 下载</span>
          </span>
          <span className="text-xs text-slate-400">查看规范</span>
        </button>
      </div>

      <footer className="max-w-md w-full mx-auto text-center text-xs text-slate-500 pt-8">
        手势说明：单指拖动旋转 · 双指捏合缩放 · 轻点头 / 肩 / 手触发光波
      </footer>
    </div>
  );
};
