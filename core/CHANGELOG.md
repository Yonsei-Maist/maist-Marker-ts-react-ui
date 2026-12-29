# Changelog

## 1.4.1-snapshot (개발 중, dist-tag `snapshot`)

정식 릴리스 전까지 `1.4.1-snapshot.N`으로만 올린다. `latest`는 1.3.3.

### snapshot.9

- **Shift+끌기 부분 확대(DragZoom)를 껐다**: Shift+그리기(빼기) · Shift+완드 · 호스트의 Shift+끌어 고르기와 겹치고 잘 쓰지 않는다. 확대는 휠 · 더블클릭으로 한다.

### snapshot.8

- **그리기 도구도 합치기 · 빼기**: 폴리곤 · 사각형을 **Ctrl(⌘)** 을 누른 채 그리면 맞닿은 같은 클래스 도형(폴리곤 · 사각형 · 완드 영역)과 하나로 합치고, **Shift** 를 누른 채 그리면 같은 클래스 도형에서 그만큼 뺀다(그린 도형은 남지 않는다). 그리기를 시작한 클릭부터 끝내는 클릭까지 한 번이라도 누르면 적용된다. 매직 완드의 Ctrl · Shift 도 같은 계산(`shapeOps`)을 쓰며, 대상에 사각형이 포함된다.
  - 원본 화소 격자(`DRAW_OBJECT`, 없으면 맵을 긴 변 2048 로)에서 칠해 합치고 윤곽을 다시 딴다. 합치거나 뺀 결과는 폴리곤이다 (사각형도 폴리곤이 된다).
  - 맞닿은 도형 없이 Ctrl 로 그리면 그린 도형을 그대로 둔다.
- **폴리곤 도구의 Shift 자유곡선 전환을 껐다** (Shift 는 빼기에 쓴다).

### snapshot.7

- **매직 완드** (`PresetMagicWand`, id `MagicWand`): 누른 곳과 비슷한 색의 영역을 폴리곤으로 만든다. 서버 없이 브라우저가 원본 이미지를 직접 읽는다 (`image` 로 Blob · URL · 이미지 · 캔버스 또는 그것을 돌려주는 함수를 넘긴다. 타일 리더를 쓰면 원본 한 장을 따로 넘긴다).
  - 클릭 = 새 영역 · **Ctrl(⌘)+클릭 = 맞닿은 같은 클래스 폴리곤과 합치기** · **Shift+클릭 = 같은 클래스 폴리곤에서 빼기**.
  - 고르는 기준은 포토샵 완드와 같다: 채널별 최대 차 ≤ 허용 범위(0~255, 기본 32), 인접 영역만(8방향 연결, 기본 켬). 툴바 옆 설정 패널에서 바꾸고 `defaultSettings` · `onSettingsChange` 로 호스트가 기억할 수 있다.
  - 결과는 폴리곤(`toolType: 'Polygon'`)이라 폴리곤 도구로 그린 것과 똑같이 저장 · 수정 · 이동된다. 구멍은 가는 틈으로 바깥 고리에 이어 고리 하나로 저장한다(저장 형식이 고리 하나뿐). 12px 미만 조각은 버리고 같은 크기 미만 구멍은 메운다.
  - 클릭 한 번(합치기 · 빼기 포함)이 되돌리기 한 칸이다. `labels` 로 쓸 클래스를 정할 수 있다.
- **폴리라인 그리는 중 오른쪽 클릭 = 마지막 점 지우기** (`UndoPointDraw`). 첫 점만 남았을 때 지우면 그리기를 취소한다.
- 드로어가 `drawend` 에 실어 보낸 피처에 id · `TOOL_TYPE` 이 이미 있으면 그대로 쓴다 (그 종류의 드로어로 마크를 만든다). 드로어는 `markremove` 이벤트로 기존 마크를 지울 수 있다.

### snapshot.4

- **보기 전용(`readOnly`) 수정**: 기존에는 `readOnly: true`면 도구 컴포넌트를 통째로 렌더링하지 않아, 그 안에서 만드는 도형 레이어와 저장 마크 로드까지 빠져 마크가 하나도 표시되지 않았다. 이제 마크를 불러와 표시하고 클릭·`selectMark`로 선택할 수 있으며, 다음만 막는다.
  - 툴바, 브러시 설정, 그리기·정점 수정·이동(Ctrl+드래그)·스냅 인터랙션, Delete/Backspace 삭제
  - 팔레트 저장 버튼과 Ctrl+S (배경·격자·크기 표시는 유지)
  - 라벨 드로어의 삭제·클래스 변경·메모 편집, 클래스 관리
  - ref 편집 메서드 `setTool` `removeMark` `setMarkLabel` `setMarkMemo` `setMarkData` `setMarkOrder` `newInstance`는 아무것도 하지 않는다
  - 인터랙션 구성은 마운트 시점에 정해진다. 편집 중인 편집기를 보기 전용으로 바꾸려면 `key`를 바꿔 다시 마운트한다
- **저장된 마스크가 가끔 안 보이는 문제 수정**: 마스크 PNG 디코딩이 끝나면 브러시 인터랙션이 붙은 맵으로 마스크 레이어를 갱신했는데, 보기 전용처럼 인터랙션이 맵에 없으면 갱신이 일어나지 않아 다른 이유로 다시 그려질 때까지 마스크가 보이지 않았다. 드로어가 맵을 직접 참조한다.
- **Length·Polyline 복원 수정**: `LengthMark`에 `fromFormat`이 없어, 좌표 객체(`{ coco: [...] }`)로 넘긴 저장 데이터를 불러오면 점이 비어 `LineString` 생성에서 예외가 나고 편집기가 멈췄다(JSON 문자열의 `mark` 필드로 저장한 경우만 동작). 다른 도형과 같이 `coco`에서 복원한다.

### snapshot.3

- **마크가 사진에 가려지는 문제 수정**: 이미지가 두 번 로드되면(개발 모드 React StrictMode의 이중 실행, 파일 교체) 기본 이미지 레이어를 맵 맨 뒤에 다시 붙여, 먼저 만들어진 도형·마스크 레이어를 사진이 덮었다. 데이터는 정상이지만 화면에 마크가 안 보이던 증상. 이전 기본 레이어를 지우고 새 이미지·격자를 항상 맨 아래에 넣는다. 우클릭 차단 리스너도 한 번만 붙인다.

### snapshot.2

- **클래스 전환 버그 수정**: 1.3.3에서 새 도형의 기본 라벨 지정을 `LabelProvider.addLabel`로 옮기면서, 맵 생성 시점의 클로저가 처음 선택한 클래스를 계속 붙잡아 클래스를 바꿔 그려도 첫 클래스로 저장되던 문제. `addLabel`/`removeLabel`이 ref로 최신 클래스·목록을 읽는다. (브러시 마스크는 영향 없음)

### 8종 어노테이션 타입

기술협상 확정본의 8종 어노테이션 타입을 모두 지원한다. (⑦ Classification은 호스트가 마킹 존재 여부로 파생)

### 추가

- **① Bounding Box**: 8방향 핸들(꼭짓점 4 + 변 중점 4) 리사이즈. 박스는 8점 폴리곤으로 표현되며 기존 5점 데이터는 로드 시 정규화된다. 좌표 수치 직접 입력은 `setMarkData(id, format)`.
- **② Polygon**: 정점 추가(단일 선택 시 변 클릭), 이동, Alt+클릭 삭제. 자석 스냅은 Snap 인터랙션으로 유지.
- **③ Polyline**: 정점 추가·삭제 조건 동일 적용.
- **④ Keypoint** (`PresetKeypoint`, id `Keypoint`): 단일/다중 포인트, 같은 클래스 안에서 순번 자동 부여·표시, `setMarkOrder`로 변경. 저장 `coco=[x,y], order`.
- **⑤ Semantic Segmentation** (`PresetSemanticSegmentation`, id `SemanticMask`): 원본 픽셀 해상도 마스크, 브러시/소거, 브러시 크기, 투명도. 클래스당 마스크 1장. 저장 `mask`(PNG data URL), `maskSize`.
- **⑥ Instance Segmentation** (`PresetInstanceSegmentation`, id `InstanceMask`): 인스턴스별 마스크·번호(`order`) 자동 부여, 중첩 허용(그린 순서대로 합성), 「새 인스턴스」/`newInstance()`, 패널에서 인스턴스 선택 후 이어 칠하기.
- **⑧ Cuboid** (`PresetCuboid`, id `Cuboid`, 확장 옵션): 앞면 박스 + 깊이 오프셋의 2.5D 입력. 앞면 꼭짓점은 리사이즈, 뒷면 꼭짓점은 깊이 변경. 저장 `coco`(앞면), `depth=[dx,dy]`. 3D 확장 시 `depth`를 z 값으로 대체할 수 있도록 분리.
- 브러시 설정 UI: 마스크 도구 활성 시 툴바 옆에 브러시/소거, 크기, 투명도, 새 인스턴스. ref로도 제어(`getMaskSettings`, `setMaskSettings`, `newInstance`).
- `LabelFormat`에 `order`, `depth`, `mask`, `maskSize` 추가. 저장·로드 시 `depth`도 비율 변환된다.
- 클래스 변경 시 마스크는 새 클래스 색으로 재채색된다.
- export: `BoxDrawer`, `BoxMark`, `KeypointDrawer`, `CuboidDrawer`, `MaskDrawer`, `MaskMark`, `MaskSettings`, 신규 프리셋 4종.

### 내부

- 맵 객체에 `DRAWER_MAP`, `FIT_POINT`, `SELECTED_LABEL`, `MASK_LAYER`, `MASK_SETTINGS`, `CURRENT_INSTANCE`를 실어 드로어와 프로바이더가 공유한다.
- 마스크는 벡터 레이어 아래의 ImageCanvas 레이어가 합성한다. 마스크 마크의 벡터 지오메트리는 선택용 대표점뿐이다.

### 호스트 UI 연동 API

호스트 UI와 편집기를 연동하기 위한 API 추가. 기존 API는 그대로 동작한다.

### 추가

- **`onChange(labelList)`**: 마크 추가·수정(드래그/정점 편집/이동)·삭제, 라벨·메모 변경 시마다 현재 목록을 전달한다. 저장 버튼과 무관하게 호스트가 실시간으로 상태를 파생할 수 있다.
- **`onSelectedLabelChange`, `onSelectionChange(ids)`, `onToolChange(tool)`** 콜백.
- **`LabelInfo.id`, `LabelInfo.memo`**: 저장 결과와 `getLabelList()`에 마크 id가 포함되고, `savedLabelInfo`에 id를 넣으면 같은 id로 복원된다.
- **ref 메서드**: `getSelectedLabel`, `setSelectedLabel(name)`, `setTool(id | '')`, `getSelectedIds`, `selectMark`, `unselectMark`, `clearSelection`, `removeMark`, `setMarkLabel`, `setMarkMemo`. 호스트 패널이 라이브러리 드로어를 대체할 수 있다.
- **옵션**: `hideLabelNavigator`, `hidePalette`, `confirmOnSave`(기본 true), `showSaveNotification`(기본 true), `defaultTool`.
- **`PresetPolyline`**: 측정 표시 없는 개곡선 라벨 도구 (id `Polyline`). 확정본의 ③ Polyline 타입.
- **`PresetPolygon({ measure: false })`**: Length/Area 없이 Polygon만 등록 (id `Polygon`).
- **export**: `useLabel`, `useMap`, `LengthDrawer`, `PolylineDrawer`, `LengthMark`, `MarkerOptions`, `LabelFormat`.

### 수정

- `refreshLabels`가 함수형 갱신을 쓰므로 ol 이벤트 핸들러(오래된 클로저)에서 호출해도 안전하다.
- 초기 선택 모드 진입 시 `onToolChange`를 호출하지 않는다 (사용자 조작만 알린다).

## 1.3.3

안정화 릴리스. 공개 API는 유지하며 버그와 전역 부작용만 고쳤다.

### 수정

- **다중 인스턴스**: 맵 컨테이너가 `id="map"` 고정이라 한 페이지에 Marker를 하나만 둘 수 있었다. `MarkComponent`가 ref를 받고 `MapProvider`가 `targetRef`로 마운트한다 (`targetRef`가 없으면 예전처럼 `#map`을 찾는다).
- **키보드 리스너 누수**: `ToolNavigator`가 `document`에 붙인 Delete/Backspace 리스너를 언마운트 시 제거하지 않았다. 정리하고, 텍스트 입력 중(INPUT/TEXTAREA/contentEditable)에는 무시한다.
- **props 변형 제거**: 호스트가 넘긴 `labelNameList` 객체의 `color`를 직접 쓰던 코드를 복사본 생성으로 바꿨다.
- **렌더 중 상태 변형 제거**: `LabelNavigator`가 렌더 중 `mark.label`을 대입하던 것을 `LabelProvider.addLabel`에서 기본 라벨을 지정하도록 옮겼다.
- **`LabelNameManager`**: 클래스 삭제/수정 시 배열과 객체를 제자리에서 고치던 것을 불변 갱신으로 바꿨다.
- **`getLabelNameList()`**: 초기 prop이 아니라 클래스 관리 대화상자에서 편집한 최신 목록을 돌려준다.
- **옵션 리로드**: `useEffect` 의존성을 `options` 객체에서 `labelNameList`, `savedLabelInfo` 필드로 좁혔다. 인라인 options 객체 때문에 매 렌더마다 라벨이 리로드되어 편집 중 도형이 사라지던 문제.
- **`SelectClass`** 컴포넌트를 `LabelNavigator` 밖으로 옮겼다. 렌더마다 새 컴포넌트가 되어 Autocomplete가 포커스와 입력값을 잃던 문제.
- **`PencilDrawer`**: `clipPolygon`이 "Function not implemented" 스텁이라 자유곡선 그리기가 drawend에서 예외를 던졌다. `PolygonDrawer`의 구현을 사용한다.
- **`PencilDrawer`, `AreaDrawer`**: `super.createMark(saveData, memo)`로 memo를 toolType 자리에 넘기던 인자 순서 오류.
- **`BoxMark`, `EllipseMark`**: `fromFormat`의 pascal_voc 분기가 `format.coco`를 읽던 오류.
- **`BaseMark.fillFromJSON`**: `jsonObj.mark`의 키로 `jsonObj[key]`를 읽어 빈 값이 복원되던 오류. mark 필드가 없으면 좌표 포맷으로 복원한다.
- **`PolygonDrawer`**: `insertVertexCondition`이 생성 시점에 한 번 평가되어 꼭짓점 추가가 항상 막혀 있었다. 이벤트 시점에 평가한다.
- **이미지 리더**: 바이트를 문자열로 이어 붙여 base64 data URL을 만들던 것을 Blob URL로 바꿨다. 큰 이미지에서 훨씬 빠르고, `window.Buffer` 전역 대입을 없앴으며, MIME이 항상 png로 고정되던 문제를 고쳤다. 로드 후 URL을 해제한다.
- **자동 배색**: AliceBlue, Ivory 같은 흰색 계열이 앞에 있어 도형이 보이지 않던 팔레트를 고대비 20색으로 교체했다.
- **타입**: `MarkerState.getLabelList`의 반환 타입을 실제와 같은 `LabelInfo[][]`로 수정.
- **빌드 스크립트**: `composite: true`로 남는 `tsconfig.tsbuildinfo` 때문에 두 번째 빌드부터 선언 파일(`dist/types`)이 생성되지 않던 문제. build 시 tsbuildinfo도 함께 지운다.
- **peerDependencies**: react/react-dom/@types를 `^19.2.3`에서 배포본과 같은 `^19.0.0`으로 되돌렸다. 19.1을 쓰는 소비자에서 설치가 막혔다.
