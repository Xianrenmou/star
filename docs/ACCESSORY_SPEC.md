# 3D 点阵触碰 · 配件与素体制作说明

本文档定义「3D 点阵触碰」原型的标准双素体（`male` 男素体 / `female` 女素体）坐标系、骨架命名、挂点规范、GLB 导出要求及配件替换接入方式，便于将本组件直接带回「闲人机」主项目或由美术/程序扩展新配件。

---

## 1. 格式、单位与坐标系

| 项目 | 规范值 | 说明 |
| :--- | :--- | :--- |
| 文件格式 | **glTF 2.0 二进制 (`.glb`)** | 不依赖外部贴图文件；网格法线须指向外侧。 |
| 长度单位 | **米 (`1 unit = 1.0 m`)** | 导出前务必应用全部变换 (`Apply Scale = 1, 1, 1`)。 |
| 朝向与轴向 | **`+Y` 向上，`+Z` 朝前** | 角色正面面向 `+Z`（屏幕观察者方向）；`+X` 为角色左侧。 |
| 原点定位 | **双脚地面中心 `(0, 0, 0)`** | 双模板统一总高 **`1.68 m`**，双脚鞋底齐平于 `y = 0.00`。 |
| 材质与点阵 | **渲染层统一生成** | GLB 内仅需基础网格几何体（可选附带任意占位 `MeshStandardMaterial`）；加载后由 `applyDotMatrixRenderLayer()` 自动采样均匀表面点阵并注入光波着色器。 |

---

## 2. 标准骨架命名与挂点坐标（男 / 女双模板）

所有节点名称严格区分大小写，两套模板共用统一根节点、颈头中心与发型挂点，并在肩胸腰臀处区分体型坐标：

### 男素体 (`base_body_male.glb`) — 宽肩、窄腰、自然薄肌
```text
Root                    (0.000, 0.000,  0.000)  地面中心原点
└─ Hips                 (0.000, 0.880,  0.002)  骨盆中心
   ├─ Spine             (0.000, 1.045, -0.001)  腰部
   │  └─ Chest          (0.000, 1.215,  0.004)  胸腔中心
   │     ├─ Socket_Top  (0.000, 1.215,  0.004)  ★ 上衣配件挂点（相对 Chest 归零）
   │     ├─ Neck        (0.000, 1.355,  0.004)  颈根
   │     │  └─ Head     (0.000, 1.442,  0.006)  头部基准
   │     │     └─ Socket_Hair (0.000, 1.548, 0.008) ★ 发型配件挂点（两模板共用）
   │     ├─ Shoulder_L / Shoulder_R   (±0.172, 1.298, 0.002)  颈→锁骨→肩头→上臂转折
   │     │  └─ UpperArm_L / UpperArm_R                        上臂（自然微离体侧，留腋下空隙）
   │     │     └─ Forearm_L / Forearm_R (±0.214, 1.042, 0.010) 前臂/肘
   │     │        └─ Hand_L / Hand_R    (±0.234, 0.840, 0.036) 手腕与手掌（中心 ±0.236, 0.768, 0.043）
   ├─ Thigh_L / Thigh_R (±0.072, 0.855, 0.001)  髋/大腿
   │  └─ Calf_L / Calf_R (±0.080, 0.450, 0.010) 小腿/膝
   │     └─ Foot_L / Foot_R (±0.084, 0.065, -0.008) 足部（底面 y=0）
```

### 女素体 (`base_body_female.glb`) — 清楚的胸腰臀曲线与自然肩头
```text
Root                    (0.000, 0.000,  0.000)  地面中心原点
└─ Hips                 (0.000, 0.875,  0.000)  骨盆中心
   ├─ Spine             (0.000, 1.045, -0.001)  腰部
   │  └─ Chest          (0.000, 1.210,  0.004)  胸腔中心
   │     ├─ Socket_Top  (0.000, 1.210,  0.004)  ★ 上衣配件挂点（相对 Chest 归零）
   │     ├─ Neck        (0.000, 1.352,  0.004)  颈根
   │     │  └─ Head     (0.000, 1.442,  0.006)  头部基准
   │     │     └─ Socket_Hair (0.000, 1.548, 0.008) ★ 发型配件挂点（两模板共用）
   │     ├─ Shoulder_L / Shoulder_R   (±0.148, 1.294, 0.002)  自然清晰肩头（非过度溜肩）
   │     │  └─ UpperArm_L / UpperArm_R                        上臂（自然微离体侧，留腋下空隙）
   │     │     └─ Forearm_L / Forearm_R (±0.194, 1.042, 0.010) 前臂/肘
   │     │        └─ Hand_L / Hand_R    (±0.218, 0.840, 0.036) 手腕与手掌（中心 ±0.220, 0.768, 0.043）
   ├─ Thigh_L / Thigh_R (±0.078, 0.855, 0.001)  髋/大腿
   │  └─ Calf_L / Calf_R (±0.084, 0.450, 0.010) 小腿/膝
   │     └─ Foot_L / Foot_R (±0.088, 0.065, -0.008) 足部（底面 y=0）
```

### 配件局部原点规则
- **发型配件 (`slot: 'hair'`)**：两模板通用，挂载于 `Socket_Hair`，局部原点 `(0, 0, 0)` 对应世界坐标 `(0, 1.548, 0.008)`（颅骨几何中心）。建议包络半径略大于素体头颅（约 `+0.008 m ~ +0.015 m` 间隙），并留出 `+Z` 面部区域。
- **上衣配件 (`slot: 'top'`)**：按体型分别导出 `{id}_male.glb` 与 `{id}_female.glb`，挂载于 `Socket_Top`，局部原点 `(0, 0, 0)` 对应各自胸腔中心。袖筒分别沿各自 `Shoulder -> Elbow` 轴线建模并止于手腕上方，保证手部可清晰触碰；两款上衣对男/女模板均开放自由切换。

---

## 3. 触碰分区判定规则

所有部位均基于「可见表面命中点 + 表面法线 + 相机朝向」并结合当前模板的 `BODY_TEMPLATES[bodyType].touchBounds` 进行判定（不穿透模型，也不会在模型身上直接贴标签）：
- **脸与头**：头顶 (`crown`)、额头 (`forehead`)、左／右脸颊 (`cheek_l/r`)、嘴 (`mouth`，面部下半独立小区域且不与脸颊互相吸附)、下巴 (`chin`)、后脑 (`head_back`)、后颈 (`nape`)。
- **身体与四肢**：左／右肩 (`shoulder_l/r`)、胸口 (`chest`)、小腹 (`abdomen`)、左／右腰侧 (`waist_l/r`)、背部 (`back`)、臀部 (`buttocks`，仅背面或侧面可见面命中)、胯间 (`intimate`，独立位置区不混入小腹/大腿)、左／右大腿 (`thigh_l/r`)、左／右小腿 (`calf_l/r`)。
- **手部与手臂**：左／右手心 (`palm_l/r`，朝内/内前侧)、左／右手背 (`hand_back_l/r`，朝外/后侧)、左／右手腕 (`wrist_l/r`) 及上臂/前臂。

> 细小部位（如嘴、脸颊、手心等）自动采用更紧凑的局部光波扩散半径；切换男/女素体时，`cheek`、`mouth`、`shoulder` 与 `hand` 触摸区边界会同步对齐对应体型。

---

## 4. 配件替换方法

1. 将导出好的 `.glb` 放入 `public/models/`（发型如 `hair_ponytail.glb`，上衣按 `top_coat_male.glb` 与 `top_coat_female.glb` 成对提供）。
2. 在 `src/three/spec/rigSpec.ts` 的 `HAIR_ACCESSORIES` 或 `TOP_ACCESSORIES` 中新增一项配置。
3. 切换配件或素体模板时，`DotTouchPanel` 自动释放旧几何体与材质并卸载节点，通过 `GLTFLoader` 加载对应 `.glb` 后调用 `applyDotMatrixRenderLayer()` 沿用同款点阵与光波效果。

---

## 5. 程序生成源码与批量导出

本原型随附完整的程序化建模与 GLB 导出源码（共生成 8 项 `.glb` 资产）：
- 骨架、双模板坐标与触碰边界：`src/three/spec/rigSpec.ts`
- 男 / 女双模板连续素体 SDF 建模：`src/three/models/sdfHumanoid.ts`
- 素体骨架封装、两款发型与适配男/女体型的两件上衣程序化建模：`src/three/models/proceduralAssets.ts`
- 点阵渲染层与光波着色器：`src/three/materials/dotMatrixMaterial.ts`
- GLB 加载与导出管线：`src/three/models/glbPipeline.ts`
- 离线生成脚本：`npx tsx scripts/generate-glb-assets.ts`（输出 8 项 `public/models/*.glb`）

---

## 6. 带回「闲人机」项目接入方式

独立组件位于 `src/components/DotTouchPanel.tsx`，模型与材质全部收敛在 `src/three/` 目录：

```tsx
<DotTouchPanel
  character={{
    id: 'companion_01',
    name: '星尘',
    roleLabel: '拖动旋转 · 双指缩放 · 轻触身体部位',
    initialBodyType: 'female',
    initialHairId: 'hair_bob',
    initialTopId: 'top_tee',
  }}
  onBack={() => navigateBackToCompanion()}
  onBodyTypeChange={(bodyType) => saveBodyTypePreference(bodyType)}
  onBodyTap={(event) => handleTouchReaction(event.zone, event.localPoint, event.bodyType)}
  onAccessoryChange={(slot, id) => saveOutfitPreference(slot, id)}
/>
```
组件卸载或触发 `onBack` 时会自动停止 `requestAnimationFrame`、销毁 `OrbitControls` 与全部 GPU 缓冲，不残留渲染开销。
