# 바뀐 내용

mod-for-slack 과 함께 쓰는 도구(mod-for-slack 자신 포함)의 바뀐 점을 최근 것부터 적습니다. 항목마다 날짜(한국 시간), 바뀐 점, 출처 링크를 둡니다.

지식 관리 도구 knowledge-manager(줄여서 km)의 새 버전이 나오면, 다음 mod-for-slack 공개 판을 만들 때 그 내용이 한 줄로 자동으로 붙습니다.

<!-- km-releases-since: 2026-10-31 -->
<!-- 손으로 쓰는 항목도 같은 형식: - **날짜** · 내용 ([출처](링크)). km 판에 들어간 변경이면 출처를 그 판의 릴리스 링크로 — 같은 판 줄이 두 번 붙지 않습니다. -->
- **2026-12-03** · 봇이 DM 에 답할 때 그 글의 스레드에만 답하고, 같은 답을 DM 본문에 한 번 더 띄우지 않습니다. 대신 답 맨 끝 줄에 그 답 자신으로 가는 링크(«최근 댓글: <링크>»)가 붙습니다 — 답을 올린 직후 한 번 고쳐 넣고, 고치기가 실패하면 올리기 직전 그 스레드의 마지막 글 링크가 남습니다. 채널 글 · DM 맨 위 글 · 승인 카드는 그대로입니다. 링크 줄을 끄려면 다리 설정(.env)에 `SLACK_DM_SELF_LINK=0`, 예전처럼 DM 본문에도 띄우려면 `SLACK_DM_REPLY_BROADCAST=1`. ([설정 설명](slackmod/app/channel-server/.env.example))
- **2026-11-12** · km 1.8.13: km:search runs the Obsidian CLI steps as one script so none get skipped — vault= first, CLI timeouts, CLI-first backlinks, tag map script — 무엇이 바뀌었나: `/km:search` 의 Tier 2(볼트 확인 · 구조 문서 3개와 MOC-Map 경로 점수 · VAULT-STRUCTURE 폴더 줄 · 추천 태그 · CLI 글자 검색 · 1단 확장 = 속성… ([릴리스 노트](https://github.com/treylom/knowledge-manager/releases/tag/v1.8.13))
- **2026-11-08** · km 1.8.12 — kepano/obsidian-skills 를 통째로 설치하지 않고, km 에 필요한 세 조각만 가져왔습니다: 설명서를 실제로 도는 순서에 맞춤 · 노트 문법 경고 검사 · 폴더 노트 표(.base) 검사기. ([릴리스 노트](https://github.com/treylom/knowledge-manager/releases/tag/v1.8.12))
- **2026-11-08** · 화면 맨 아래 알림 줄 앞머리도 mod-for-slack 으로 바뀌었습니다(Claude Code 가 플러그인 이름을 붙이는 자리). 이번 판은 이미 쓰는 분도 한 번 손이 갑니다 — 새 판을 받아 `bash install.sh` 를 다시 돌린 뒤, 켜져 있던 봇을 한 번 껐다 켜 주세요(`slackmod stop all` → `slackmod start all`). 설정·열쇠·기록은 그대로 이어집니다. ([개발자 안내](docs/developers.md))
- **2026-11-08** · 이름을 SlackMod 에서 mod-for-slack 으로 바꿨습니다(저장소 주소도 · 옛 주소로 들어와도 새 주소로 넘어갑니다). 이미 설치한 분은 그대로 쓰면 됩니다 — 명령 `slackmod` 와 설치 폴더 `~/.slackmod` 는 옛 이름 그대로입니다. 영어 안내(README.en.md)도 새로 붙였습니다. ([README](README.md))
- **2026-11-08** · SlackMod 설치 마법사 — 이 컴퓨터에 브라우저 도구 Aside 가 있으면 Slack 앱 만들기부터 워크스페이스 설치, 열쇠(토큰) 두 개 저장까지 마법사가 브라우저로 대신합니다. 사람은 워크스페이스를 고르고 Next 를 누르면 됩니다(로그인이 안 돼 있으면 로그인도). 열쇠 값은 AI 대화와 출력에 나오지 않습니다(브라우저 탭에는 Slack 이 평소처럼 잠깐 띄웁니다). «앱 만들기만 대신»과 «안내서 보고 직접»도 고를 수 있습니다. ([안내서](docs/slack-app.md))
- **2026-11-07** · km 1.8.11 — 검색 명령 설명서를 정리하고, 검색 기록을 남기는 도구를 특정 사용자 폴더가 아니라 볼트(Obsidian 노트 폴더) 또는 지금 폴더의 git 저장소에서 찾게 했습니다. 검색 동작은 바뀌지 않습니다. ([릴리스 노트](https://github.com/treylom/knowledge-manager/releases/tag/v1.8.11))
- **2026-11-07** · km 1.8.10 — 지식 검색(km:search)이 글자 점수만으로 고르기 애매할 때(시험에선 대부분), AI가 볼트의 주제 지도 노트(MOC)에 적힌 한 줄 설명을 읽고 골라 내려가게 바꿨습니다. 시험 질문 30개 중 정답이 상위 5개 안에 든 질문이 9개에서 15개로 늘었고, 대신 질문마다 약 6초가 더 걸립니다(사람 검수 전 시험 질문 기준). ([릴리스 노트](https://github.com/treylom/knowledge-manager/releases/tag/v1.8.10))
- **2026-10-31** · km 1.8.5 — km:search 가 메모리뱅크(지난 대화 기억)에서 `--limit 3` 으로 3건만 달라고 해도 6건을 내던 문제를 고쳤습니다. ([릴리스 노트](https://github.com/treylom/knowledge-manager/releases/tag/v1.8.5))
