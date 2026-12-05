import React from 'react';
import { ArrowLeft, Download } from 'lucide-react';
import {
  BODY_TEMPLATES,
  BONE_NAMES,
  CANONICAL_JOINTS,
  RIG_SPEC,
} from '../three/spec/rigSpec';

interface AccessorySpecViewProps {
  onBack: () => void;
}

const DELIVERABLE_GLBS = [
  { name: 'base_body_male.glb', label: '标准男素体', sizeHint: '宽肩窄腰薄肌 · 含骨架挂点' },
  { name: 'base_body_female.glb', label: '标准女素体', sizeHint: '胸腰臀曲线 · 含骨架挂点' },
  { name: 'hair_bob.glb', label: '发型 · 齐耳短发', sizeHint: '通用挂载 Socket_Hair' },
  { name: 'hair_spikes.glb', label: '发型 · 利落短刺', sizeHint: '通用挂载 Socket_Hair' },
  { name: 'top_tee_male.glb', label: '上衣 · 宽松短袖（男版）', sizeHint: '挂载 Socket_Top' },
  { name: 'top_tee_female.glb', label: '上衣 · 宽松短袖（女版）', sizeHint: '挂载 Socket_Top' },
  { name: 'top_jacket_male.glb', label: '上衣 · 立领夹克（男版）', sizeHint: '挂载 Socket_Top' },
  { name: 'top_jacket_female.glb', label: '上衣 · 立领夹克（女版）', sizeHint: '挂载 Socket_Top' },
];

export const AccessorySpecView: React.FC<AccessorySpecViewProps> = ({ onBack }) => {
  const maleJoints = BODY_TEMPLATES.male.joints;
  const femaleJoints = BODY_TEMPLATES.female.joints;

  return (
    <div className="min-h-[100dvh] bg-[#080b12] text-slate-100 pb-safe">
      <header className="sticky top-0 z-20 flex items-center justify-between px-4 pt-safe pb-3 bg-[#080b12]/95 border-b border-white/10">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3 flex items-center gap-1.5 rounded-xl bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 text-sm font-medium whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>返回入口</span>
        </button>
        <h1 className="text-base font-semibold tracking-tight text-slate-100 truncate px-2">
          配件制作说明
        </h1>
        <div className="w-[76px]" aria-hidden="true" />
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-6">
        <section className="rounded-2xl bg-[#0e1421] border border-white/10 p-5 space-y-3">
          <h2 className="text-base font-semibold text-sky-300">01. 格式、单位与朝向</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
              <div className="text-xs text-slate-400">文件格式</div>
              <div className="font-medium text-slate-100 mt-1">glTF 2.0 (.glb)</div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
              <div className="text-xs text-slate-400">单位比例</div>
              <div className="font-medium text-slate-100 mt-1 tabular-nums">1 unit = 1 m</div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
              <div className="text-xs text-slate-400">坐标朝向</div>
              <div className="font-medium text-slate-100 mt-1">+Y 上 / +Z 前</div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/8 p-3">
              <div className="text-xs text-slate-400">素体总高</div>
              <div className="font-medium text-slate-100 mt-1 tabular-nums">{RIG_SPEC.totalHeight} m</div>
            </div>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            原点 (0, 0, 0) 位于双脚足底中心；角色正面朝向 +Z（+X 为角色左侧 / 屏幕右侧）。男/女双模板共用统一身高 (1.68 m)、颈头基准与自然站姿；导出前请确保节点变换已归零缩放 (1, 1, 1)，网格法线朝外。GLB 无需内置点阵粒子，点阵与触摸光波全部由渲染层统一采样生成。
          </p>
        </section>

        <section className="rounded-2xl bg-[#0e1421] border border-white/10 p-5 space-y-3">
          <h2 className="text-base font-semibold text-sky-300">02. 挂点与骨架命名（双素体对照）</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3 font-medium">节点 / 挂点名</th>
                  <th className="py-2 pr-3 font-medium">男素体坐标 (m)</th>
                  <th className="py-2 pr-3 font-medium">女素体坐标 (m)</th>
                  <th className="py-2 font-medium">用途说明</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-300 font-mono tabular-nums">
                <tr>
                  <td className="py-2 pr-3 text-sky-300">{BONE_NAMES.ROOT}</td>
                  <td className="py-2 pr-3">(0.000, 0.000, 0.000)</td>
                  <td className="py-2 pr-3">(0.000, 0.000, 0.000)</td>
                  <td className="py-2 font-sans">根坐标，触碰局部空间基准</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">{BONE_NAMES.HIPS} / {BONE_NAMES.SPINE}</td>
                  <td className="py-2 pr-3">y = {maleJoints.Hips.y.toFixed(3)} / {maleJoints.Spine.y.toFixed(3)}</td>
                  <td className="py-2 pr-3">y = {femaleJoints.Hips.y.toFixed(3)} / {femaleJoints.Spine.y.toFixed(3)}</td>
                  <td className="py-2 font-sans">骨盆与下脊柱</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-emerald-300">{BONE_NAMES.SOCKET_TOP}</td>
                  <td className="py-2 pr-3">(0.000, {maleJoints.Socket_Top.y.toFixed(3)}, {maleJoints.Socket_Top.z.toFixed(3)})</td>
                  <td className="py-2 pr-3">(0.000, {femaleJoints.Socket_Top.y.toFixed(3)}, {femaleJoints.Socket_Top.z.toFixed(3)})</td>
                  <td className="py-2 font-sans">上衣配件挂点（挂于 Chest 下）</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">{BONE_NAMES.NECK} / {BONE_NAMES.HEAD}</td>
                  <td className="py-2 pr-3">y = {maleJoints.Neck.y.toFixed(3)} / {maleJoints.Head.y.toFixed(3)}</td>
                  <td className="py-2 pr-3">y = {femaleJoints.Neck.y.toFixed(3)} / {femaleJoints.Head.y.toFixed(3)}</td>
                  <td className="py-2 font-sans">颈部与头部基准</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-emerald-300">{BONE_NAMES.SOCKET_HAIR}</td>
                  <td className="py-2 pr-3">(0.000, {CANONICAL_JOINTS.Socket_Hair.y.toFixed(3)}, {CANONICAL_JOINTS.Socket_Hair.z.toFixed(3)})</td>
                  <td className="py-2 pr-3">(0.000, {CANONICAL_JOINTS.Socket_Hair.y.toFixed(3)}, {CANONICAL_JOINTS.Socket_Hair.z.toFixed(3)})</td>
                  <td className="py-2 font-sans">发型配件挂点（两模板共用）</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">Shoulder_L / R</td>
                  <td className="py-2 pr-3">(±{maleJoints.Shoulder_L.x.toFixed(3)}, {maleJoints.Shoulder_L.y.toFixed(3)}, {maleJoints.Shoulder_L.z.toFixed(3)})</td>
                  <td className="py-2 pr-3">(±{femaleJoints.Shoulder_L.x.toFixed(3)}, {femaleJoints.Shoulder_L.y.toFixed(3)}, {femaleJoints.Shoulder_L.z.toFixed(3)})</td>
                  <td className="py-2 font-sans">颈→锁骨→肩头→上臂转折，留腋下空隙</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">UpperArm / Forearm_L / R</td>
                  <td className="py-2 pr-3">肘 (±{maleJoints.Elbow_L.x.toFixed(3)}, {maleJoints.Elbow_L.y.toFixed(3)}, {maleJoints.Elbow_L.z.toFixed(3)})</td>
                  <td className="py-2 pr-3">肘 (±{femaleJoints.Elbow_L.x.toFixed(3)}, {femaleJoints.Elbow_L.y.toFixed(3)}, {femaleJoints.Elbow_L.z.toFixed(3)})</td>
                  <td className="py-2 font-sans">上臂微离体侧与前臂</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">Hand_L / R</td>
                  <td className="py-2 pr-3">腕 (±{maleJoints.Wrist_L.x.toFixed(3)}, {maleJoints.Wrist_L.y.toFixed(3)}, {maleJoints.Wrist_L.z.toFixed(3)})</td>
                  <td className="py-2 pr-3">腕 (±{femaleJoints.Wrist_L.x.toFixed(3)}, {femaleJoints.Wrist_L.y.toFixed(3)}, {femaleJoints.Wrist_L.z.toFixed(3)})</td>
                  <td className="py-2 font-sans">手腕、手心、手背触碰区域</td>
                </tr>
                <tr>
                  <td className="py-2 pr-3 text-slate-100">Thigh / Calf / Foot_L / R</td>
                  <td className="py-2 pr-3">髋 x=±{maleJoints.Thigh_L.x.toFixed(3)}</td>
                  <td className="py-2 pr-3">髋 x=±{femaleJoints.Thigh_L.x.toFixed(3)}</td>
                  <td className="py-2 font-sans">下肢过渡，足底齐平地面 y=0</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl bg-[#0e1421] border border-white/10 p-5 space-y-3">
          <h2 className="text-base font-semibold text-sky-300">03. 替换配件与渲染沿用方法</h2>
          <ol className="list-decimal list-inside space-y-2 text-xs text-slate-300 leading-relaxed">
            <li>将做好的发型或上衣 GLB 放入 <code className="text-sky-300">public/models/</code>，发型对齐 <code className="text-emerald-300">Socket_Hair</code>；上衣按 <code className="text-sky-300">{'{id}_{male|female}.glb'}</code> 命名以匹配两套体型，局部原点对齐 <code className="text-emerald-300">Socket_Top</code>。</li>
            <li>在 <code className="text-sky-300">src/three/spec/rigSpec.ts</code> 的 <code className="text-sky-300">HAIR_ACCESSORIES</code> / <code className="text-sky-300">TOP_ACCESSORIES</code> 添加条目（发型与服装对男/女模板均开放，不按模板锁死）。</li>
            <li>程序通过 <code className="text-sky-300">GLTFLoader</code> 加载后会自动调用 <code className="text-sky-300">applyDotMatrixRenderLayer()</code>，自动继承同款点阵密度、背面遮挡与触摸光波扩散。</li>
            <li>触碰部位由 <code className="text-sky-300">classifyTouchZone()</code> 结合当前素体 <code className="text-sky-300">BODY_TEMPLATES[bodyType].touchBounds</code>、网格标记与 3D 骨架空间位置判定，切换素体时脸颊、嘴、肩与手的触摸边界自动同步对齐。</li>
          </ol>
        </section>

        <section className="rounded-2xl bg-[#0e1421] border border-white/10 p-5 space-y-3">
          <h2 className="text-base font-semibold text-sky-300">04. 交付资产与程序生成源码</h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            所有 8 项 GLB 资产均由 <code className="text-sky-300">src/three/models/sdfHumanoid.ts</code> 与 <code className="text-sky-300">src/three/models/proceduralAssets.ts</code> 程序生成，可通过 <code className="text-sky-300">npx tsx scripts/generate-glb-assets.ts</code> 一键重新导出。以下文件可直接下载检视：
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {DELIVERABLE_GLBS.map((item) => (
              <a
                key={item.name}
                href={`/models/${item.name}`}
                download={item.name}
                className="min-h-[48px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 hover:bg-white/[0.08] transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-100 truncate">{item.label}</div>
                  <div className="text-xs text-slate-400 truncate">
                    {item.name} · {item.sizeHint}
                  </div>
                </div>
                <Download className="w-4 h-4 text-sky-400 shrink-0 ml-2" />
              </a>
            ))}
          </div>
          <div className="text-xs text-slate-500 pt-1">
            完整文档亦同步保存在仓库 <code className="text-slate-300">docs/ACCESSORY_SPEC.md</code>。
          </div>
        </section>
      </main>
    </div>
  );
};
