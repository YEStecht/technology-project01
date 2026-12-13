# 8-B 인증 및 수업 운영

기존 Firebase Authentication과 기본 Firestore를 사용한다. Netlify Function이 PIN을 검증하고 학생 UID에 대한 Firebase Custom Token을 발급한다. Firestore는 UID별 저장 경로를 계속 사용한다.

| 방식 | 배포 조건 | 운영상 고려 사항 |
| --- | --- | --- |
| Netlify Functions + Firebase Admin | Netlify 빌드에서 함수 번들 배포. Firebase 프로젝트에 권한을 부여한 서비스 계정과 서버 전용 비밀로 구성 | 기존 Firebase Spark와 Netlify 무료 제공량을 사용할 수 있다. 함수 호출과 Firestore 읽기·쓰기는 각 제공량에 포함된다. |
| Cloud Functions for Firebase | 배포에 Firebase Blaze와 결제 설정 필요 | 별도 서비스 계정 키 파일 없이 런타임 서비스 계정을 사용할 수 있다. 무료 사용량 초과 시 청구될 수 있다. |

8-B는 Netlify 방식을 사용한다. Netlify 계정별 제공량과 Google Cloud 조직의 키 발급 정책은 운영 관리자가 확인한다. 만료된 시도 카운터 문서는 다음 사용 시 갱신된다. Firestore TTL 자동 삭제를 사용하려면 별도 비용 조건을 확인한다.

- [Netlify Functions](https://docs.netlify.com/build/functions/overview/)
- [Firebase 요금제와 Cloud Functions](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans)
- [Firebase Custom Token](https://firebase.google.com/docs/auth/admin/create-custom-tokens)
- [Firestore 무료 사용량](https://firebase.google.com/docs/firestore/quotas)

## 로컬 검증

Node 22 이상, Java 21, Firebase CLI를 준비한다. demo 프로젝트 검증에는 운영 자격 증명이 필요 없다.

```sh
npm ci
npm test
node test-support/verify-missions.js
npm run build
firebase emulators:exec --only auth,firestore --project demo-bridge-challenge "npm run test:rules && node --test --test-isolation=none test-support/firebase-auth.test.js test-support/class-accounts.test.js"
```

`npm test`에서 서버 테스트는 메모리 저장소를 사용한다. 같은 스위트가 `FIRESTORE_EMULATOR_HOST`가 설정되면 실제 Firestore 에뮬레이터 트랜잭션을 사용한다. 권한 테스트는 실제 운영 규칙을 읽어 실행한다.

## Firebase 및 Netlify 설정

스마트폰에서 Firebase Console, Google Cloud Console, Netlify 대시보드를 열고 메뉴가 잘리면 브라우저에서 데스크톱 사이트를 요청한다. 프로젝트 관리자와 Netlify 사이트 설정 권한이 필요하다.

1. Firebase Console에서 `bridge-challenge` 프로젝트와 기본 Firestore의 기존 규칙을 확인하고 복사해 둔다. Google 로그인 제공업체는 유지한다. Firebase Authentication → Settings → Authorized domains에 확인된 Netlify 호스트를 추가한다. Custom Token은 별도 학생 이메일·비밀번호 제공업체 설정을 요구하지 않는다. 다른 화면이 익명 제공업체를 사용하는지 확인한 후 필요하면 관리자가 별도로 비활성화한다.
2. Google Cloud Console에서 전용 서비스 계정에 **Cloud Datastore User** (`roles/datastore.user`)와 **Firebase Authentication Viewer** (`roles/firebaseauth.viewer`)를 부여한다. 서비스 계정 키는 조직 정책이 허용할 때 **IAM 및 관리자 → 서비스 계정 → 키**에서 발급한다. 정책상 키 발급이 차단되면 프로젝트 관리자에게 알린다.
3. Netlify의 기존 사이트 빌드 설정에서 Base directory를 `bridge-challenge`로 확인한다. 해당 디렉터리의 `netlify.toml`이 빌드, `dist`, 함수 디렉터리를 지정한다. Sites 등 정적 호스팅만 제공하는 환경에서는 학생 API를 호스팅할 Netlify 배포가 필요하다. API는 앱과 같은 오리진의 `/.netlify/functions/bridge-auth`이다.
4. Netlify **Project configuration → Environment variables**에서 신뢰하는 배포 컨텍스트에 `FIREBASE_SERVICE_ACCOUNT`로 서비스 계정 JSON 전체를, `BRIDGE_PIN_PEPPER`로 암호학적 난수 32바이트의 64자리 16진 문자열을 저장한다. 지원되는 경우 Functions 범위로 제한한다. `VITE_` 접두사 없이 저장하고 비밀값을 채팅, GitHub, 빌드 로그에 붙여 넣지 않는다. PIN 비밀을 교체하면 그 비밀로 해시한 PIN과 미사용 재설정 코드가 무효화되므로 교사가 새 재설정 코드를 발급해야 한다.
5. Firebase Authentication → Users에서 실제 교사의 Google 로그인 UID를 확인하고 Firestore Data 탭에서 `teachers/<UID>` 문서를 생성한다. 권한 부여는 문서 존재로 확인하며 삭제로 해제한다. 브라우저가 제공하는 교사 플래그는 권한 부여에 쓰이지 않는다.
6. 에뮬레이터 권한 검증 후 Firestore Database → Rules에서 `firestore.rules`를 적용하고 8-B 함수와 프런트엔드가 포함된 빌드를 확인한다. 에뮬레이터 검증과 빌드 확인이 끝나면 Firestore Data의 `config/access` 문서에 정수 `rulesVersion=2`를 기록한다. 이 준비 표시가 있는 동안에만 학생용 서버 토큰을 발급한다. 운영 환경에서는 통제된 시험 계정으로 권한과 기기 간 복원을 확인한 뒤 실제 수업코드를 배포한다. 8-B 프런트엔드는 전환 기간에 버전 1에서 Google 입장을 지원한다. 같은 Firebase 프로젝트를 쓰는 8-A 화면은 버전 2에서 입장을 막으므로 준비 표시 전환과 각 사이트의 프런트엔드 배포 시점을 함께 검토한다.

## 교사 연동 API

모든 작업은 위 함수 경로의 JSON POST다. 교사 작업에는 Firebase Google 로그인의 ID 토큰을 `Authorization: Bearer <token>`으로 보낸다. 실패 응답은 HTTP 상태와 `error` 코드로 반환한다. 클래스 목록과 학생 목록은 호출한 교사의 소유권을 서버에서 확인한다.

| action | 입력 | 응답 |
| --- | --- | --- |
| `createClass` | `name` | `class`에 고유 `id`, `code`, 개방 설정 |
| `listClasses` | 선택 사항 `schoolYear: "TEST"` | `classes` |
| `updateClass` | `classId`, 변경할 `name`, `active`, `chapters`, `freeDesign` | `class` |
| `listStudents` | `classId` | `students` 배열의 `uid`, `nickname` |
| `issuePinReset` | `classId`, `studentUid` | `resetCode`, `expiresAt` (Unix 밀리초) |
| `copyLegacySave` | `classId`, `studentUid`, `legacyUid` | `copied` |

`chapters`는 `chapter1`, `chapter2`, `chapter3`의 불리언 설정이다. 학생은 수업에서 개방한 챕터 안에서 기존 미션 순서와 해금 조건을 따른다. 자유 설계는 챕터 완료와 교사의 허용을 모두 요구한다. 챕터 2와 3은 설정을 저장하며 구현된 화면이 생기면 연결한다.

PIN 초기화는 기존 PIN과 세션을 무효화하고 15분 동안 한 번 사용할 수 있는 코드를 발급한다. 재발급하면 직전 코드는 무효화된다. 발급한 교사는 대상 학생에게만 코드를 전달한다. 학생은 ‘다시 입장’의 ‘PIN 재설정’에서 코드와 새 PIN을 입력한다. PIN 로그인과 재설정 코드에는 각각 계정당 15분에 6회, 하루에 20회 제한을 적용한다. 로그인은 검증 전에 횟수를 예약하고 PIN·수업·출석번호·세션 버전 확인에 성공하면 같은 집계 구간에서 해당 1회만 돌려준다. 이전 실패와 진행 중인 다른 요청은 유지한다. 한도에 도달하면 해당 구간이 만료될 때까지 정상 로그인도 제한된다. 네트워크별 한도는 성공을 포함해 10분에 180회, 하루에 1,000회다.

교사 시연은 같은 Google UID의 `users/<uid>/saves/teacher-demo`에 보관한다. 학생 조회에는 서버가 등록한 해당 수업 학생만 들어간다. 일반 Google 사용자와 Google에 연결했던 기존 계정은 기존 `chapter1` 저장본을 계속 사용한다.

## 기존 학생 기록 및 공용 PC

- 신규 PIN 학생은 같은 수업코드·닉네임·PIN으로 다른 기기에서 자신의 Firebase UID와 서버 기록을 복원한다. 브라우저는 학생 인증 상태를 탭 메모리에만 둔다. 탭 종료, 페이지 새로고침, 로그아웃 또는 45분 비활동 잠금 이후 PIN으로 다시 입장한다. 같은 탭의 저장 실패분은 기존 UID별 암호화 백업에서 복구할 수 있다.
- 이미 8-A에서 수집된 익명 서버 저장본은 원래 UID에 보존한다. 학생이 새 수업에서 등록한 뒤, 기존 그룹과 새 수업을 모두 소유한 교사가 두 UID가 같은 학생임을 별도로 확인해 `copyLegacySave`를 호출할 수 있다. 대상에게 서버 저장본이 생기기 전에 실행한다. 복사된 저장본은 새 PIN 계정에서 이어서 사용하며 원본과 기존 Google 데이터는 유지된다. 8-A의 브라우저에만 남은 미동기화 임시본은 이 API로 가져올 수 없다.
- v17의 로컬 진행 기록은 기존 방식대로 빈 계정에서 본인 기록임을 확인한 뒤 가져올 수 있다. 공용 기기에 내려받은 설계 백업 파일은 직접 회수한다.

## 누적 수정본의 로컬 검증

`npm run dev`와 `npm run preview`는 프런트엔드만 실행한다. 수업 입장, 교사 목록과 순위는 같은 출처의 `POST /.netlify/functions/bridge-auth`를 사용한다. 실제 수업 프로젝트로 요청을 보내지 말고 에뮬레이터 또는 분리된 시험 환경을 사용한다. 브라우저의 기본 Firebase 설정은 기존 프로젝트를 가리키므로 에뮬레이터를 실행하는 것만으로 브라우저 연결이 바뀌지 않는다.

| 증상 | 확인 사항 |
|---|---|
| 경로에 대한 404·405 또는 HTML 응답 | Vite 단독 실행 여부, Netlify의 Base directory와 Functions 경로 확인 |
| 503과 `service-not-configured` | 함수 전용 서비스 계정 JSON과 PIN 비밀 설정 확인. 값은 로그나 브라우저에 출력하지 않는다. |
| 503과 `unavailable` | Firebase 접근 권한, 연결, `config/access` 준비 상태 확인 |
| 401·403 | 토큰 만료, Google 교사 권한, 학급 및 챕터 개방 여부, PIN 버전 확인. 교사·관리자는 순위 대상에서 제외한다. |
| 404와 `class-not-found` | 현재 교사가 소유한 수업인지 확인 |
| 429 | 호출 제한이 해제된 후 재시도 |

- 학생 등록·입장·재설정에는 1~99의 출석번호 문자열도 필요하다. 번호 없는 기존 학생은 PIN 또는 재설정 코드 검증 후 처음 입력한 미사용 번호를 연결한다. 수업별 중복 번호는 허용하지 않는다.
- 새 수업은 `TEST`로 생성한다. 기존 수업의 학년도를 일괄 변경하지 않는다. 순위 API는 `TEST`만 받는다. 학생 계정은 해당 수업에 `schoolYear: "TEST"`가 있어야 한다. 개인 Google 계정은 교사·관리자·시연 계정을 제외한다. 관리자 판별에는 `admins/{uid}` 문서 또는 ID 토큰의 `admin`·`role` 클레임을 확인한다. 실제 운영 권한 체계와 일치하는지 검토한다.
- 공식 제출은 기본 비활성이다. 개인 학습 승인은 공식 순위 등록과 별개다. 다른 사람의 작품은 서버 검증을 통과한 같은 미션의 기록과 소유자 공개 동의가 모두 필요하다. 최고점 갱신 시 기존 동의는 해제된다. 미션별 500건 초과 시 순위를 잘라 표시하지 않고 오류를 반환한다.
- 개발 전용 `?rankingDemo=1`은 순위 화면에만 예시 데이터를 표시한다. 로그인이나 저장을 모의 처리하지 않는다.

Node 24, Firebase CLI와 호환 JDK가 준비된 환경에서 다음 명령을 게임 디렉터리에서 실행한다. 테스트 프로젝트는 `demo-bridge-challenge`로 고정한다.

```sh
npm ci
npm test
node test-support/verify-missions.js
npm run build
firebase emulators:exec --only auth --project demo-bridge-challenge "node --test test-support/firebase-auth.test.js"
firebase emulators:exec --only firestore --project demo-bridge-challenge "npm run test:rules && node --test test-support/class-accounts.test.js"
```

## Firebase CLI의 Firestore 다운로드가 차단되는 경우

Google Cloud SDK의 공식 `cloud-firestore-emulator` 구성요소도 사용할 수 있다. P1-B에서는 [Google 배포 목록](https://dl.google.com/dl/cloudsdk/channels/rapid/components-2.json)의 구성요소 버전 1.23.0과 압축 파일 SHA-256을 확인한 뒤 Java 25로 실행했다. Firebase CLI용 JAR과 실행 방식이 다르다.

게임 디렉터리에서 아래 세 블록을 별도 터미널에 실행한다. 첫 번째 터미널에서 `FIRESTORE_JAR`은 해당 SDK의 `platform/cloud-firestore-emulator/cloud-firestore-emulator.jar` 절대 경로로 설정한다. 실서비스 프로젝트 연결과 브라우저 기본 설정을 사용하지 않는다.

```bash
java -Duser.language=en -cp "${FIRESTORE_JAR:?}" com.google.cloud.datastore.emulator.firestore.CloudFirestore \
  --host 127.0.0.1 --port 18088 --project_id demo-bridge-challenge --rules firestore.rules
```

```bash
firebase emulators:start --only auth --project demo-bridge-challenge
```

```bash
export FIRESTORE_EMULATOR_HOST=127.0.0.1:18088
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
export GCLOUD_PROJECT=demo-bridge-challenge
npm run test:rules
node --test --test-isolation=none test-support/firebase-auth.test.js test-support/class-accounts.test.js
```

## 발표용 TEST 사무소

1. Google 로그인 후 교사 대시보드를 연다. 승인된 교사는 `teachers/{uid}`에 등록돼 있어야 한다. 관리자 문서나 관리자 클레임만으로는 교사 권한을 얻지 않는다.
2. 상단 **TEST 사무소만**을 켜고 담당 사무소를 선택하거나 수업 설정에서 새 TEST 사무소를 만든다. 새 사무소가 자동 선택되면 화면의 수업코드를 확인한다. 대시보드를 다시 열면 전체 담당 수업 목록에서 시작한다.
3. 참가자는 수업 참여에서 해당 코드, 수업 내 고유 출석번호(1~99), 닉네임, 6자리 PIN으로 등록한다. 재입장은 같은 정보로 진행한다. 기존 수업코드는 해당 수업에 계속 연결되므로 발표용 코드를 구분해 안내한다.
4. 담당 교사는 새로고침 후 학생 관리에서 기록과 최고 승인 작품을 확인한다. 시연과 개인 플레이 전환은 게임의 계정 메뉴에서 한다. 최초 이용 안내가 보이면 완료하거나 건너뛴다.

필터를 켜면 대시보드는 교사 요청에 `schoolYear: "TEST"`를 포함한다. 서버가 담당 수업의 학년도를 확인하고 범위 밖 요청을 거부한다. 필터는 기존 소유권을 좁히며 다른 수업의 권한이나 학년도를 변경하지 않는다. TEST 사무소와 학생 프로필에 서로 다른 학년도가 명시되면 명단, 교사 조회 및 PIN 재설정에서 제외한다. 학생 프로필의 학년도 미기재는 기존 소속 확인을 따른다. 공식 순위 제출은 계속 꺼져 있다.

## P3 공식 순위 검증과 전환

### 로컬 전용 설정

앞 절의 공식 Firestore Emulator를 127.0.0.1:18088에서, Auth Emulator를 127.0.0.1:9099에서 같은 데모 프로젝트로 실행한다. 별도 테스트 프로세스는 일회성 서명 키와 PIN 비밀을 만들어 함수 요청을 처리한다. 운영 키를 사용하지 않는다. 규칙 검사는 데모 DB를 비울 수 있으므로 다른 작업과 공유하지 않는 인스턴스에서 먼저 실행한다.

```sh
export GCLOUD_PROJECT=demo-bridge-challenge
export FIRESTORE_EMULATOR_HOST=127.0.0.1:18088
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
npm run test:rules
node --test --test-isolation=none test-support/firebase-auth.test.js test-support/class-accounts.test.js
node --test --test-isolation=none test-support/firebase-ranking.test.js
```

- 로컬 서버 함수는 두 주소와 Admin 앱 프로젝트가 위 값이고 서버 프로세스에 `BRIDGE_RANKING_EMULATOR=1`이 있을 때만 제출을 받는다. 테스트 파일이 이 스위치와 데모 config/access의 rankingEnabled 불리언을 켠다. 클라이언트 요청은 스위치에 영향을 주지 않는다.
- 브라우저는 `VITE_BRIDGE_RANKING_EMULATOR=1 npm run dev -- --host 127.0.0.1`로 실행하고 반드시 127.0.0.1로 접속한다. 이 조합에서만 준비 상태·인증·저장이 데모로 연결된다. Vite 단독으로는 함수가 없다. Chromium 검사에서는 로컬 요청을 같은 프로세스의 bridge-auth.mjs에 전달하고 Google 팝업은 Emulator 모의 자격 증명으로 대체했다. Worker가 표준 입력용 Node 인자를 상속하지 않도록 .mjs 파일로 실행한다.
- 개인 저장과 공식 순위는 별개다. 이전 미션의 서버 검증 기록이 필요하다. 기존 작품은 순위 경쟁에서 미션 1부터 차례로 ‘승인작 순위 등록’을 선택한다. 현재 최고 승인 설계가 있고 미등록이거나 로컬 최고점이 더 높은 경우 표시된다. 로컬 점수는 버튼 표시용이다. 설계가 없는 과거 점수만으로는 등록할 수 없다.
- JSON 본문 124000바이트, 설계 120000바이트, 절점 160개, 부재 240개, 교각 32개 이내이며 미션별 상한도 적용한다. UID별 분당 6회·시간당 40회의 기존 고정 구간 제한을 유지한다. 유효 미션의 잘못된 설계도 횟수에 포함한다. Worker는 5초, V8 old generation 96 MiB, young generation 16 MiB 제한이다.
- 서버는 현재 설계의 연결·지지·곡선과 자동 연결망을 검증하고 미션별 해금·차량 편성으로 재실험한다. 편집 이력이나 직접 창작 여부까지 증명하지 않는다. 미션 6의 기존 낮은 교대 호환성을 유지한다. 현재 형식으로 검증할 수 없는 구형 설계는 등록에 실패할 수 있다. 실패해도 개인 기록은 그대로다.
- TEST 미션별 UID 최고점만 보존하고 동점이면 기존 작품을 유지한다. 동일 점수는 같은 등수이며 다음 등수는 인원만큼 건너뛴다. 목록은 10명과 본인 기록, 전당은 동의 작품 최대 3건이다. 다른 사람의 닉네임과 작품은 해당 미션의 서버 검증 기록과 소유자 동의가 있어야 보인다. 철회 후 새 조회는 차단하며 이미 전달한 화면이나 사본은 회수할 수 없다.

### 운영 전환 전 확인

현재 운영 제출은 꺼져 있다. Emulator용 환경변수를 운영에 설정하지 않는다. 사용자 별도 승인 후에만 다음 단계를 진행한다.

1. 운영 프로젝트, 대상 계정과 담당자 권한, rulesVersion 2, 직접 쓰기 차단, 함수의 기존 Admin 자격 및 Worker 포함 파일을 확인한다. UID별 제한 외 다계정 부하, 미션별 500건 조회 한계와 읽기 비용을 점검한다. 참가자 자격은 요청과 쓰기 시 확인하며 이후 역할 변경을 과거 기록에 자동 소급하지 않는다.
2. P6-B에서 서버 런타임과 config/access 두 조건을 추가했다. 운영 전환은 아래 P6-B 절차에 따라 별도 승인 후에만 진행한다.
3. 분리된 검증 환경에서 실제 함수 번들, Worker 시간 제한, 로그인, 등록·중복·철회, 통신 장애 시 개인 저장을 재검증한다. 배포와 운영 활성화는 승인 범위를 따르고 장애 시 서버 제출을 먼저 닫고 클라이언트 제출 표시를 끈다. 기존 저장본이나 순위 기록을 초기화하지 않는다.

## P5 수동 배포 전 점검 · 2026-12-13

**승인 대기.** 아래는 실행 절차다. 이번 체크포인트는 운영 Firebase, 규칙, 순위 스위치 및 Netlify를 변경하지 않는다. 8-C 시작 당시 기존 Netlify 배포와 규칙 및 준비 표시 버전 2를 확인했다는 기록이 있다. 현재 설정은 관리 화면에서 재확인한다. 자동 배포 중지는 사용자가 알려 준 상태다. 로컬 연결 파일이 없거나 GitHub 상태 체크가 비어 있어도 원격 연결 해제를 의미하지 않는다.

### 대표 또는 기존 프로젝트 관리자 확인표

1. Netlify에서 기존 프로젝트 ID·공개 호스트·현재 게시 deploy ID와 소스 SHA를 기록한다. 연결 저장소가 YEStecht/technology-project01인지, 실제 production branch, Base directory, 팀 플랜·공유 잔량, 자동 빌드 중지와 게시 잠금을 각각 확인한다. 기존 사이트를 사용한다. 잠금 해제, 자동 빌드 재개, 새 사이트, Git 재연결이나 main 변경은 하지 않는다.
2. 대상은 feature/bridge-challenge의 승인 SHA다. bridge-challenge/ 기준 npm ci, npm run build, dist, netlify/functions 및 netlify.toml을 사용한다. 로컬 검증 Node 24.22.3과 실제 빌드·Functions 런타임의 차이를 확인한다. Vite 브라우저와 서버 함수를 함께 배포해야 한다. 정적 dist만 올리면 수업·교사·순위 API가 빠진다.
3. 브라우저 프로젝트는 bridge-challenge, authDomain은 bridge-challenge.firebaseapp.com이다. Firebase Authentication의 Google 제공업체와 Authorized domains에서 실제 접속할 호스트를 확인한다. 도메인은 경로나 프로토콜 없이 개별 확인한다. 와일드카드로 열지 않는다. 기존 앱의 허용 도메인과 로그인 방식은 보존한다.
4. Functions 범위의 FIREBASE_SERVICE_ACCOUNT와 BRIDGE_PIN_PEPPER 존재 및 해당 배포 컨텍스트 적용 여부를 확인한다. 비밀값을 화면 캡처·채팅·저장소·클라이언트 빌드에 노출하지 않는다. 기존 PIN 비밀과 서명 키를 재발급하지 않는다. 서비스 계정은 대상 프로젝트용인지, Firestore 접근과 Auth 사용자·토큰 확인 및 Custom Token 서명이 가능한지 확인한다.
5. 기본 DB의 현재 규칙 원문, 인덱스 및 config/access.rulesVersion을 보관하고 동일 DB를 쓰는 다른 앱이 있는지 조사한다. 로컬 규칙은 열거되지 않은 경로를 기본 차단한다. 다른 앱 규칙이 있다면 함께 검토하기 전 게시하지 않는다. 인덱스 파일은 비어 있고 현재 수업 조회는 단일 필드 동등 조건을 쓴다. 인덱스 전체 배포·삭제는 제외한다. 준비 값은 정수 2여야 하며 8-A 호환성에 유의한다. 변경이 필요할 때만 별도 승인 후 대상 프로젝트를 명시해 규칙만 적용한다.
6. 수업 운영자는 Google 계정에 teachers 문서와 담당 수업 소유권이 필요하다. 관리자 단독으로는 교사 권한이 없다. TEST 사무소의 active·chapters.chapter1, 소속·버전 및 교사 시연 저장 분리를 확인한다. 기존 학년도·학생 UID·저장본과 승인작은 유지한다. 변경 전에 복구 가능한 기존 백업과 접근 권한을 확인한다. 유료 백업 서비스를 켜지 않는다.

### 비밀값 없는 점검

`npm run check:production`은 실행한 셸의 환경변수만 검사한다. 기존 사이트 ID를 UUID로 받으며, 같은 프로젝트 전용 RSA 서비스 계정과 64자리 16진 PIN 비밀 형식, Emulator 변수 혼입, 일부 VITE_ 비밀 이름을 확인한다. 누락 시 종료 코드 1이다. Netlify·Google에 접속하거나 IAM, 키 유효성, 사이트 소유권을 판정하지 않는다. 신뢰할 수 있는 서버용 셸에 이미 설정한 경우에만 사용한다. Netlify에만 보관한 비밀을 검사 목적으로 복사하지 않는다. 빌드에 비밀을 전달하지 않는다.

### 승인 후 수동 게시와 복구

- 소스와 운영 설정을 따로 승인한다. 자동 배포를 중지한 상태에서 로컬 CLI로만 진행한다. 저장소 루트의 Streamlit은 네 번째 탭 안내만 있고 URL 연결은 별개다. 기존 호스트를 교체하면 그 호스트를 사용 중인 모든 이용자에게 적용된다.
- 아래 예시는 Netlify CLI 27.29.0 옵션 기준이다. 신뢰하는 관리자 환경에서 승인 SHA, 깨끗한 트리, 로그인 계정과 기존 사이트 ID를 대조한다. 자동 배포 중지의 실제 방식이 수동 게시도 막으면 중단한다. 새 사이트나 잠금 우회 옵션을 쓰지 않는다.
- 별도 승인된 시험 배포가 필요하면 격리된 대상과 Firebase 구성을 먼저 검증한다. 초안 URL도 외부 배포이며 현재 프런트엔드는 기본적으로 운영 Firebase를 사용한다. 초안 자체는 데이터 격리를 제공하지 않는다.
- 다음 명령은 **운영 게시 명시 승인 후에만** 게임 디렉터리에서 실행한다. 프로젝트 설정의 base가 이중으로 적용되지 않는지 확인한다.

```sh
git status --short --branch
git rev-parse HEAD
npm ci
npm test
node test-support/verify-missions.js
npm run build
git diff --check
# 승인한 기존 사이트에만 게시
netlify deploy --site "${NETLIFY_SITE_ID:?existing site ID required}" --no-build --dir dist --functions netlify/functions --prod
```

- 배포 후 승인된 시험 계정으로 Google 팝업, 학생 PIN 입장, 저장·재로그인, 교사 조회 및 시연 분리를 확인한다. 함수 404·503, 타 학급 노출, 기존 저장 접근 실패가 있으면 신규 입장을 멈추고 기존 정상 deploy를 다시 게시한다. 서버 비밀과 규칙·준비 값은 Netlify 복구로 돌아가지 않는다. 변경 내역을 대조하고 필요한 설정만 별도 승인 후 호환되는 직전 상태로 복구한다. 학생 문서 전체 덮어쓰기나 삭제는 하지 않는다.
- 발표 기본안은 순위 비활성이다. 개인 승인·점수·저장은 유지된다. 운영 설정과 실제 Worker 검증은 P6-B 절차를 따른다.

### 비용 점검 예시

30명이 각 20회 저장에 성공하면 저장 문서 쓰기 600회와 트랜잭션 읽기가 발생한다. 순위를 열 경우 미션당 30개 기록에서 30명이 각각 목록과 전당을 합쳐 10회 조회하면 기록 읽기만 9,000회다. 인증·정책 문서, 규칙 평가, 세션 리스너, 재시도, 교사 조회와 제출은 추가다. 100명이 같은 조건이면 100,000회가 된다. 사용자당 제출 6회/분 및 40회/시간 제한은 조회 비용을 제한하지 않는다. 500건 초과 시 목록은 오류를 반환한다. 배포 결과물 약 41.3 MB 전부를 30명이 한 번씩 받는 가정은 약 1.24 GB이며 실제 전송량은 캐시와 로딩 범위에 따라 달라진다.

플랜과 최신 할당량은 [Firestore 제한](https://firebase.google.com/docs/firestore/quotas), [Netlify 요금제](https://www.netlify.com/pricing/) 및 해당 팀 사용량에서 확인한다. 무료 잔량 부족 시 서비스 중단 위험이 있으며 유료 전환은 하지 않는다.

## P6-B 수업코드

신규 TEST 수업은 Node crypto.randomInt로 000000~999999 문자열을 발급한다. bridgeClassCodes 매핑과 수업·정책 문서를 같은 트랜잭션에서 생성하며 충돌 시 최대 3회 시도한다. 기존 16자리 코드를 포함한 기존 영숫자 형식은 계속 허용한다. 수업 ID와 UID는 바뀌지 않는다. 영문 코드도 입력할 수 있도록 텍스트 입력을 유지한다.

수업코드는 참여 경로이며 신원 증명이 아니다. 짧아진 코드로 인해 활성 수업에 무단으로 들어와 빈 번호를 선점할 가능성이 커진다. 참여자에게만 전달하고 수업 명단을 대조한다. 네트워크별 10분 180회·일 1000회에 존재하지 않는 코드도 포함한다. 여러 네트워크로 분산한 시도까지 차단하지는 못한다. 기존 학생 PIN과 재설정 정책은 유지한다.

## P6-B 공식 순위 운영 절차

배포와 활성화는 별도 승인 대상이다. 기본 상태에서는 순위 메뉴가 준비 중으로 표시되고 학습과 저장은 계속된다. 운영 프로젝트에 Emulator 변수를 설정하지 않는다. 기존 서비스 계정, PIN Pepper 및 규칙 변경은 필요 없다.

1. 순위를 끈 채 통합 배포하려면 두 스위치를 추가하지 않는다. 활성화가 승인된 경우 Netlify → Projects → 기존 프로젝트 → Project configuration → Environment variables → Add a variable → Add a single variable에서 BRIDGE_RANKING_PRODUCTION을 설정한다. 새 스위치의 허용 문자열은 숫자 1 한 글자다. Functions 범위, Production 컨텍스트에만 적용한다. VITE_ 접두사나 빌드 출력에 넣지 않는다. 해당 범위 지정이 불가능한 플랜에서는 유료 전환 없이 비활성을 유지한다.
2. 자동 빌드는 중지 상태를 유지하고 기존 수동 절차로 승인 SHA의 dist와 bridge-auth 함수를 함께 게시한다. 기존 게시본과 SHA를 먼저 기록한다. 서버는 Admin 프로젝트가 bridge-challenge이고 위 서버 스위치가 켜져 있으며 Emulator 설정이 없는 경우에만 운영 경로를 연다. 환경변수를 바꾸면 함수 재배포가 필요하다.
3. Firebase Console → bridge-challenge → Firestore Database → 데이터 → config → access → 필드 추가에서 rankingEnabled를 **boolean** true로 설정한다. 기존 rulesVersion 정수 2와 다른 필드를 유지한다. 이 필드는 공개 읽기가 가능한 상태값이며 비밀정보를 넣지 않는다. 누락, false, 문자열은 꺼짐으로 처리한다. TEST 전역으로 적용되므로 제한된 시간에 검증한다. 활성화 후 새로고침·재로그인한다.
4. 적격 계정으로 미션 1을 처음 승인하거나 기존 승인작을 순위 경쟁에서 등록한다. 순서대로 이전 미션 검증이 필요하다. 신규 개인 최고점일 때만 자동 제출한다. 실패 시 저장은 유지되며 재시도 또는 기존 작품 등록을 이용한다. 실제 함수 로그와 점수, 재로그인 후 본인 기록, 다른 적격 계정의 공개 작품 열람·철회, 교사 제외를 확인한다. 실제 시험 등록도 공식 기록으로 남는다. 테스트 데이터 자동 삭제나 순위 분리는 없다.
5. 긴급 중지는 같은 Firestore 필드를 boolean false로 편집한다. 순위 API는 요청마다, 기록·동의 쓰기는 트랜잭션 안에서도 다시 확인한다. 진행 중인 읽기나 이미 열린 화면은 남을 수 있다. 새로고침·재로그인해 중지 상태를 확인한다. 공개 조회와 철회도 함께 중단되며 동의 상태는 보존된다. 장기 중단은 Netlify 변수도 해제 후 수동 재배포한다. 다른 기능까지 장애가 있으면 Deploys에서 검증된 이전 배포를 선택해 Publish deploy로 되돌린다. 95de7c9는 신규 6자리 로그인을 지원하지 않으므로 발급 후에는 B-1 코드 호환 버전을 우선한다. 이전 버전에는 새 순위 스위치가 없으므로 기존 공개 조회 동작도 확인한다.

미션별 조회는 최대 501개 문서에서 설계 본문을 제외한 필드만 가져온다. 500개 초과 시 부분 순위를 노출하지 않는다. 필드 선택은 전송량만 줄인다. 20~30명 대상으로 참여자당 순위·전당 합산 5~10회 이내 조회를 권장한다. 30명 × 10회 × 30건은 기록 읽기 9천 회이며 자격 확인 5~7건/요청과 저장·제출·수업 관리는 별도다. 과거 TEST 기록도 포함되므로 현재 참가자 수보다 실제 문서 수를 우선한다. 조회용 고정 할당량은 없으며 대량 조회나 다계정 부하는 별도 위험이다. 콘솔 사용량과 남은 무료 한도를 확인하고 부족하면 순위를 닫는다.
