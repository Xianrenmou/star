import { useCallback, useRef, useState } from 'react';
import { AccessorySpecView } from './components/AccessorySpecView';
import { DemoEntry } from './components/DemoEntry';
import {
  BodyTouchEvent,
  CharacterProfile,
  DotTouchPanel,
  DotTouchPanelHandle,
} from './components/DotTouchPanel';
import { BodyType, HairAccessoryId, TopAccessoryId } from './three/spec/rigSpec';

type ViewMode = 'touch_panel' | 'demo_entry' | 'accessory_guide';

const BODY_TYPE_STORAGE_KEY = 'stardust_body_type_v1';

function readSavedBodyType(): BodyType {
  try {
    const saved = window.localStorage.getItem(BODY_TYPE_STORAGE_KEY);
    if (saved === 'male' || saved === 'female') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'male';
}

const MOCK_CHARACTER: CharacterProfile = {
  id: 'demo_neutral_01',
  name: '星尘 · 素体',
  roleLabel: '拖动旋转 · 双指缩放 · 轻触身体部位',
  initialHairId: 'none',
  initialTopId: 'none',
};

export default function App() {
  // Open the 3D Touch Panel directly on launch as requested
  const [view, setView] = useState<ViewMode>('touch_panel');
  const [bodyType, setBodyType] = useState<BodyType>(readSavedBodyType);
  const [hairId, setHairId] = useState<HairAccessoryId>(
    MOCK_CHARACTER.initialHairId ?? 'none'
  );
  const [topId, setTopId] = useState<TopAccessoryId>(
    MOCK_CHARACTER.initialTopId ?? 'none'
  );
  const [lastTouchSummary, setLastTouchSummary] = useState<string | null>(null);
  // [闲人机接入点] 宿主聊天收到 AI 回复时，调用 touchPanelRef.current?.handleAssistantReply(rawReply)
  const touchPanelRef = useRef<DotTouchPanelHandle | null>(null);

  const handleBackFromPanel = useCallback(() => {
    setView('demo_entry');
  }, []);

  const handleBodyTap = useCallback((evt: BodyTouchEvent) => {
    setLastTouchSummary(
      `${evt.zoneLabel} (${evt.localPoint.x}, ${evt.localPoint.y}, ${evt.localPoint.z})`
    );
  }, []);

  const handleBodyTypeChange = useCallback((nextType: BodyType) => {
    setBodyType(nextType);
    try {
      window.localStorage.setItem(BODY_TYPE_STORAGE_KEY, nextType);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const handleAccessoryChange = useCallback(
    (slot: 'hair' | 'top', id: HairAccessoryId | TopAccessoryId) => {
      if (slot === 'hair') {
        setHairId(id as HairAccessoryId);
      } else {
        setTopId(id as TopAccessoryId);
      }
    },
    []
  );

  if (view === 'touch_panel') {
    return (
      <DotTouchPanel
        ref={touchPanelRef}
        character={{
          ...MOCK_CHARACTER,
          initialBodyType: bodyType,
          initialHairId: hairId,
          initialTopId: topId,
        }}
        onBack={handleBackFromPanel}
        onBodyTap={handleBodyTap}
        onBodyTypeChange={handleBodyTypeChange}
        onAccessoryChange={handleAccessoryChange}
      />
    );
  }

  if (view === 'accessory_guide') {
    return <AccessorySpecView onBack={() => setView('demo_entry')} />;
  }

  return (
    <DemoEntry
      character={{
        ...MOCK_CHARACTER,
        initialBodyType: bodyType,
        initialHairId: hairId,
        initialTopId: topId,
      }}
      lastTouchSummary={lastTouchSummary}
      onEnterTouchPanel={() => setView('touch_panel')}
      onOpenGuide={() => setView('accessory_guide')}
    />
  );
}
