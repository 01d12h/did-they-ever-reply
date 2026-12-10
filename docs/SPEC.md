# Did they ever reply? — 유저 플로우와 기능 명세 (2026-12-10 18:05 기준)

라이브: https://did-they-ever-reply.vercel.app · 저장소: github.com/01d12h/did-they-ever-reply

## 한 줄
지원했는데 답이 없을 때, 언제 기다리고 언제 팔로업하고 언제 떠날지 알려 주는 앱. 30초 채용 시뮬레이션으로 먼저 겪게 한다.

## 화면 3개

| 주소 | 누가 | 무엇 |
|---|---|---|
| `/` | 링크를 연 사람(투표자) | 혼자 하는 시뮬레이션. 본편 |
| `/room` | 방 라운드에 QR로 들어온 사람 | 같은 공고에 같이 지원, 단계가 실시간으로 바뀜 |
| `/screen` | 미래 노트북·프로젝터 | 큰 QR, 최근 결과 20개, 진행자 버튼 |

## 유저 플로우 1 — 혼자 (`/`, 핵심)

1. **첫 화면(로그인 없이 스크롤만)**: 제목 "Did they ever reply?" → 한 줄 설명 → 이름 칸 → "Without the app" 단톡방 미리보기(대부분 읽씹, "Someone heard back") → "With the app" 코치와 "N days back" → 최근 플레이 피드 → 방 라운드 링크.
2. **이름 입력 → Start**: 익명 로그인(Supabase Auth). 이름은 브라우저에 저장.
3. **Send application**: 지원자 24명 단톡방(나 + 성격 6종 봇 23명). Day가 하루씩 흐르고, 답 없는 날은 빈 공간으로 보임.
4. **1회차 결과**: 첫 판은 항상 무소식. Day 45 "This position has been filled." → "45 days. Nothing."
5. **Replay with the app**: 같은 운으로 다시. 코치가 끼어듦
   - Day 7: 이 회사는 보통 N일에 답함(다른 사람들 기록, 5판 미만이면 일반 안내)
   - Day 14: 팔로업 권유 → [Send follow-up] / [Wait]
   - Day 21+: 그만 기다릴 때 → [Move on] / [Keep waiting]
   - 면접까지 갔다면 온타리오 45일 통보 규칙 안내
6. **비교 카드**: "N days back" + WITHOUT(45일, 팔로업 0) / WITH(Day M에 정리, 팔로업 1).
7. **Tell the room · same job**: 버튼 3개(heard back / rejected / still nothing). 누르면 같은 공고 방에 실시간으로 뜸.
8. **Apply to another job**: 다른 공고로 새 판.

## 유저 플로우 2 — 방 전체 라운드 (피치용)

1. 미래가 `/screen`에서 [New round] → 공고 하나 열림(봇 채우기 가능).
2. 관객이 QR → `/room` → 이름 → 지원.
3. 미래가 [Next stage] 6번: 서류(40%) → 1차(50%) → 2차(50%) → 최종(최소 2명) → 오퍼 1명 → 마감(Day 45).
4. 통과자 폰에 폭죽, 오퍼는 모든 화면에 큰 폭죽 + "OO got the offer."
5. 마감 요약: "N applied. R rejected. G never heard back. 1 offer." 떨어진 사람은 [Move on].
6. (선택) Auto ▶: 일정 시간마다 자동 진행. 끝까지 실제로 돌려 보진 않음.

## 기능 명세

| 기능 | 상태 | Supabase |
|---|---|---|
| 익명 로그인 | 됨 | Auth (anonymous) |
| 30초 시뮬레이션(24명, 시드 고정, 같은 운 리플레이) | 됨 | 없음(브라우저 계산) |
| 판 결과 저장 | 됨, 실사이트 확인 | DB `solo_runs` |
| 회사별 응답 통계(중앙값, 무소식 %) | 됨 | View `company_reply_stats` |
| 코치(Day 7/14/21, 팔로업, Move on, 온타리오) | 됨 | 통계 읽기 |
| 최근 플레이 피드 | 됨, 다른 탭 실시간 확인 | Realtime `solo_runs` |
| 같은 공고 신호 버튼 3개 | 됨, 실사이트 확인 | DB `signals` + Realtime |
| 봇 성격 6종 + 동그란 얼굴 SVG | 됨(b386e3c) | 없음 |
| 방 라운드(지원, 단계 진행, 오퍼) | 됨, 실사이트 확인 | DB `rounds` `applications`, 함수 `new_round` `advance_stage` `move_on`, Realtime |
| 진행자 판별 | 됨 | DB `hosts`(user_id) + `is_host()` |
| 폭죽 브로드캐스트 | 됨 | Realtime Broadcast |
| 접속 인원 | 됨(사람 단위) | Realtime Presence |
| 자동 진행 | 코드만, 끝까지 미확인 | — |
| 진짜 지원 기록 폼, 회사별 응답 목록 | 안 함 | — |
| Gmail 자동 읽기 | 안 함(다음 단계, Google 심사 필요) | — |

## 데이터 (supabase/migrations)
- `001_solo_runs.sql`: `solo_runs`, RLS(읽기 전체·쓰기 본인), `company_reply_stats` 뷰, Realtime
- `002_signals.sql`: `signals`, RLS, Realtime
- `003_rounds.sql`: `hosts` `rounds` `applications`, 진행자 전용 함수, Realtime

## 지킨 규칙
- 오늘 만든 새 공개 저장소, 기능마다 커밋.
- 프론트엔드에는 publishable(anon) 키만. service_role 없음.
- 투표 부탁 문구 없음.
