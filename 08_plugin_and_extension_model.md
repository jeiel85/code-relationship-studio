# Plugin and Extension Model

## 1. 기본 입장

CodeGraphy plugin은 npm package runtime을 로드할 수 있으므로 실질적으로 로컬 코드 실행 권한을 가진다.
따라서 일반 사용자가 임의 plugin을 안전한 데이터 파일처럼 생각하게 해서는 안 된다.

## 2. Plugin 종류

### Analyzer Plugin

- 특정 언어 또는 프레임워크 분석
- symbol과 relation 생성
- 예: VB6, Vue, Godot

### Graph Decorator

- 노드 메트릭 또는 표시 정보 추가
- canonical graph 의미를 변경하지 않음

### Exporter

- graph snapshot을 다른 형식으로 출력
- source file 쓰기 권한 없음

### UI Contribution

초기에는 허용하지 않는다. 임의 HTML/JS를 renderer에 삽입하지 않는다.

## 3. 실행 모델

```text
Desktop Main
   → Plugin Host Process
       → trusted analyzer plugin
       → restricted request API
```

- plugin별 별도 process 또는 worker 검토
- plugin crash가 core process를 종료하지 않게 함
- request timeout
- output schema validation
- maximum output size
- plugin stdout/stderr capture
- 동일 plugin 연속 crash 시 자동 disable

## 4. 권한 선언

```json
{
  "id": "product.plugin.vb6",
  "version": "1.0.0",
  "capabilities": [
    "workspace.readSource",
    "graph.emitSymbols",
    "graph.emitRelations"
  ],
  "network": false,
  "exec": false,
  "writeWorkspace": false
}
```

현재 Node 프로세스만으로 강력한 보안 sandbox를 보장하기 어렵기 때문에, 권한 선언은 투명성과 정책
검증에 사용한다. 신뢰하지 않는 plugin을 안전하게 실행할 수 있다고 과장하지 않는다.

## 5. 설치 정책

초기 출시:

- built-in plugin만 지원
- 개발자 모드에서 local linked plugin
- 설치 시 package, version, publisher, permissions 표시
- 자동 업데이트 없음
- checksum 기록

후속:

- curated registry
- 서명
- review status
- reproducible package hash

## 6. API 안정성

제품 자체 plugin API는 upstream plugin API와 별개다.

```text
Product Plugin API
   ↓ adapter
CodeGraphy Plugin API
```

이를 통해 upstream API version 변경 시 product plugin을 모두 깨뜨리지 않는다.

## 7. VB6 Plugin 우선 설계

VB6 plugin은 다음 파일을 인식한다.

- `.vbp`
- `.vbw`
- `.bas`
- `.cls`
- `.frm`
- `.ctl`

초기 node:

- Project
- Module
- Class
- Form
- UserControl
- Sub
- Function
- Property Get/Let/Set
- Const
- Public/Private variable
- Declare
- Event

초기 edge:

- contains
- imports/uses project reference
- calls
- reads
- writes
- implements
- handles event
- references control

COM late binding과 default member 해석은 heuristic으로 제한한다.
