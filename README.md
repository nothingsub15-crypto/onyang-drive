# 온양 드라이브

아산시 온양동(온양)의 실제 도로·건물 위치를 옮겨 만든 브라우저 운전 게임이에요. 파일 하나(`index.html`)로 돌아가고, 실행에 인터넷 연결이 필요 없어요.

- **사이트**: https://nothingsub15-crypto.github.io/onyang-drive/ — 3D 판(three.js)
- **이전 판(평면 그림)**: https://nothingsub15-crypto.github.io/onyang-drive/2d/

## 실행

- **컴퓨터**: `index.html`(또는 `onyang-drive-3d.html`)를 더블클릭해 브라우저로 열어요. 시작 화면에서 자유 주행 또는 배달 미션을 골라요.
- **휴대폰**: 같은 파일을 브라우저로 열면 화면 아래 터치 버튼으로 조작해요.
- 3D 판은 그래픽카드가 있는 컴퓨터에서 가장 부드러워요. 그림자와 빛 효과는 시작 화면에서 끌 수 있어요.

## 조작 (키보드)

| 키 | 하는 일 |
| --- | --- |
| ↑ · ↓ | 가속 · 브레이크/후진 |
| ← · → | 조향 |
| Space | 핸드브레이크 |
| C | 시점 바꾸기 (후드 → 운전석 → 뒤에서 보기) |
| M | 미니맵 켜기/끄기 |
| N | 낮/밤 바꾸기 |
| P | 일시정지 |
| R | 도로 위로 복귀 |

시작 화면에서 지도에 없는 집·아파트 같은 근사 건물을 끄고 켤 수 있어요.

## 무엇이 실제이고 무엇이 근사인가

- **실제 위치**: 도로, 건물의 평면 모양과 이름, 하천, 철도, 신호등, 횡단보도, 버스 정류장, 상점과 관광지 이름. 출처는 OpenStreetMap이에요.
- **근사**: 건물의 색·창·간판과 지도에 층 수가 없는 건물의 높이, 지도에 없는 주택과 아파트와 담장, 가로수와 전봇대, 걸어 다니는 사람, 다니는 차의 경로. 모양이 비슷하게 만든 것이지 실제 모습이 아니에요.
- **없는 것**: 실제 로드뷰 사진이나 상표는 쓰지 않았어요. 입체로 만들어 그린 3D 화면이에요.

## 지도 데이터 출처

지도 데이터 © OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright). 이 저장소의 지도 부분도 같은 라이선스를 따라요.

## 소스와 빌드

- 3D 판: `src3d/`(분할 소스), `tools/build_single.py`와 `tools/shot3d.py`·`verify_browser.py`·`test_logic3d.py`, 기록 `NOTES-3D.md`. 3D 판에는 three.js 0.170(MIT, 파일 안에 포함)이 들어 있어요.
- 이전 판(평면 그림): `src/`, `2d/index.html`, 기록 `NOTES.md`
- `tools/build_data.py`: OpenStreetMap 지도 데이터(`data.js`)를 만드는 스크립트

## GitHub에서 화면 검사하기 (선택)

`tools/github-shots.yml.txt`를 GitHub 웹에서 `.github/workflows/shots.yml`로 추가하면, 올릴 때마다 GitHub의 컴퓨터에 있는 Chrome이 게임을 열어 시작 화면 사진을 `shots` 결과물로 남겨요. 이 워크플로는 아직 GitHub에서 실행해 보지 않았어요.
