# ♞ 마법사 체스 3D (Wizard Chess 3D)

> **Three.js + Google AI Studio · Gemini API**로 만든 무료 3D 체스 게임
> 고딕 성당 안, 조각된 돌 기물로 브라우저 체스 AI와 1인용 대국을 둡니다. 잡힌 기물은 산산이 부서지고, 해설 마법사가 수마다 대국을 풀어 줍니다.

**🔗 바로 플레이:** https://djai32521.github.io/Wizard_Chess_3D/
**🧪 데모(진행된 대국에서 시작):** https://djai32521.github.io/Wizard_Chess_3D/?demo

![마법사 체스 3D 화면](docs/demo_ko.png)

## 주요 기능

| 기능 | 설명 |
|---|---|
| 🏰 고딕 성당 3D | 기둥·스테인드글라스·장미창·촛대·떠다니는 마력 입자, 달빛 그림자 (Three.js) |
| 🗿 조각된 돌 기물 | Lathe·Extrude 지오메트리 + 캔버스로 만든 대리석/현무암 텍스처 (외부 3D 모델 없음) |
| 💥 부서지는 연출 | 기물이 잡히면 수십 개의 돌 파편으로 산산조각 + 마력 섬광 |
| 🪄 공중부양 이동 | 기물이 떠올라 날아가 착지, 선택하면 회전하는 룬 마법진 |
| ♟️ 완전한 체스 규칙 | 캐슬링·앙파상·승격(선택)·체크메이트·스테일메이트·50수·3회 반복·기물 부족 |
| 🤖 1인용 AI | 자체 알파베타 탐색 엔진, 견습생/마법사/대마법사 3단계, 백·흑 선택 |
| 🧙 Gemini 해설 | 해설 마법사 '아르카누스'가 수마다 해설 + 다음 수 조언 (구조화 출력) |
| 🔮 마법사의 조언 | 엔진이 찾은 최선의 수를 판 위에 표시하고 Gemini가 이유를 설명 |
| 🔑 키 없이 플레이 | API 키 없이도 대국·로컬 해설·조언 모두 동작 |
| 🌐 한국어 / English | 기본 한국어, 상단 버튼으로 전환 (`?lang=en`) |

![기물이 부서지는 순간](docs/capture_ko.png)

## 조작

- 기물을 **클릭(탭)** → 둘 수 있는 칸이 빛남(파랑 = 이동, 빨강 = 잡기) → 칸을 클릭
- **드래그**로 시점 회전, **휠/핀치**로 확대·축소, **시점 전환** 버튼으로 반대편 보기
- **무르기**: 내 수와 AI 수를 함께 되돌림

## Gemini 해설 켜기

1. [Google AI Studio](https://aistudio.google.com/apikey)에서 **Get API key** → 무료 키 발급
2. 오른쪽 위 **API 키** 버튼 → 붙여넣기 → 저장 (기본 모델 `gemini-2.5-flash`)
3. 해설 패널의 **수마다 Gemini 해설**이 켜져 있으면 AI가 둘 때마다 해설이 갱신됩니다.

## 핵심 코드 — 엔진은 브라우저, 해설은 Gemini

체스 규칙과 AI 탐색은 정확해야 하므로 브라우저의 자체 엔진(`engine.js`, perft 검증 통과)이 담당하고, Gemini에는 **현재 국면(FEN)·최근 기보·엔진 평가값**을 주고 해설만 구조화 출력으로 받습니다.

```js
const CM_SCHEMA = {
  type: "OBJECT",
  properties: {
    comment: { type: "STRING", description: "1~3문장 해설" },
    tip:     { type: "STRING", description: "플레이어에게 주는 다음 수 조언 1문장" },
    mood:    { type: "STRING", enum: ["calm", "tense", "triumphant", "worried"] }
  },
  required: ["comment", "mood"]
};
const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
  body: JSON.stringify({
    contents: [{ role: "user", parts: [{ text: `${persona}\n현재 FEN: ${fen}\n최근 기보: ${sanList}\n엔진 평가: ${evalPawns}` }] }],
    generationConfig: { temperature: 0.8, responseMimeType: "application/json", responseSchema: CM_SCHEMA }
  })
});
```

## 로컬 실행

ES 모듈을 쓰므로 `file://`이 아니라 로컬 서버로 여세요. 빌드 과정은 없습니다.

```bash
git clone https://github.com/djai32521/Wizard_Chess_3D.git
cd Wizard_Chess_3D
npx serve .        # 또는 python -m http.server 8080
```

## 파일 구조

```
index.html   화면 구조 + SEO 메타태그 + JSON-LD + three.js importmap (0.170.0 고정)
app.js       3D 성당·체스판·기물, 애니메이션(이동·파편), 입력, 해설(Gemini/로컬)
engine.js    체스 규칙·합법 수 생성·SAN·평가 함수·알파베타 탐색
i18n.js      한국어/영어 문구
styles.css   스타일 (반응형)
```

## 시리즈: Google AI Studio 앱 17선

1. AI 영수증 분석기 · 2. AI 재무 리포트 탐색기 · 3. AI 낭독 동화책 메이커 · 4. CSV와 대화하기 · **5. 마법사 체스 3D** ← 지금 보는 앱 · 6. 데스크 레이서 · 7. 3D 털 시뮬레이션 · 8. AI 아케이드 게임 생성기 · 9. 웹사이트 접근성·성능 점검기 · 10. 펠리컨 캠퍼스 퀘스트 · 11. AI 굿즈 스토어 · 12. 포르테피아노 콘서트홀 음향 · 13. 알파인 피크 · 14. 쿠리어 필드 · 15. 참새 시뮬레이터 · 16. 시계태엽 성소 · 17. 에펠탑 3D

## 라이선스

MIT (three.js는 MIT 라이선스, CDN에서 불러옵니다)

---

### English

**Wizard Chess 3D** — a free 3D chess game built with Three.js and Google AI Studio (Gemini API). Play a single-player game against an in-browser alpha-beta engine (3 levels, white or black) inside a gothic cathedral with carved stone pieces that shatter when captured. The wizard commentator *Arcanus* explains every move with Gemini structured output; without an API key the game, local commentary and hints still work. Korean by default, English via the top-right toggle.
