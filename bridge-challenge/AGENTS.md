# Bridge Challenge 개발 지침

- 저장소는 `YEStecht/technology-project01`, 게임은 `bridge-challenge/`, 작업 브랜치는 `feature/bridge-challenge`다. 시작할 때 로컬 변경과 원격 HEAD를 확인하고 중단된 작업을 보존한다.
- [현재 상태](PROJECT_STATE.md)와 [확정 사항](DECISIONS.md)에서 시작한다. 이전 분석과 검증 자료를 재사용하고 해당 기능의 진입점과 테스트만 먼저 읽는다. 상세 기획은 필요할 때 `../bridge-dev-docs/`에서 찾는다.
- 단일 에이전트로 순차 진행한다. 스킬은 필요한 작업에만 쓴다. 대화 사본, 별도 메모리 시스템, 빈 디렉터리를 추가하지 않는다.
- 화면과 입력 변경은 Worker 해석, 하중, 판정, 점수, 해금에 영향을 주지 않아야 한다. 기존 저장 설계 및 승인 기록, 승인 에셋과 배경 좌표, Streamlit 학습 기능을 보존한다. 이 영역의 정책 변경에는 사용자 승인이 필요하다.
- 기능별 관련 테스트를 먼저 수행한다. 최종 반영 전 게임 디렉터리에서 `npm test`, `node test-support/verify-missions.js`, `npm run build`를 실행하고 `git diff --check`를 확인한다. 연결에 영향이 있는 경우 저장소 루트에서 `python -m unittest discover -s tests`도 실행한다.
- UI는 PC와 모바일 가로에서 확인한다. 회전, 터치, 전체 화면은 실제 브라우저·실기기 결과와 모의 결과를 구분해 기록한다. 연결 시간 초과 시 반복 재시도하지 않는다.
- 승인된 작업만 일반 커밋으로 해당 브랜치에 반영한다. main 변경, 강제 푸시, PR 생성, 신규 사이트 생성은 금지한다. 검증한 소스로 기존 비공개 DEV를 갱신하고 원격 HEAD·tree와 Sites 버전을 확인한다. 비밀키·사용자 데이터·임시 산출물을 커밋하지 않는다.
- 단계 종료 시 PROJECT_STATE.md에서 달라진 상태만 갱신하고 새로 확정된 정책만 DECISIONS.md에 기록한다.
