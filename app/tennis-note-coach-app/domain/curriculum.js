// 커리큘럼 단계를 고르고 걸러내는 함수들.
//
// 화면(DOM)을 직접 만지지 않고 서버도 부르지 않는다. 값을 받아 판정해 돌려준다.
// 일부는 app.js 에 남은 읽기 도우미를 부른다. 그 이름은 호출 시점에 해석되므로
// 동작에는 문제가 없다.
// app.js 에서 본문 그대로 옮겨왔고 전역 함수 선언이라 호출부는 예전과 같다.

function selectedCurriculum(id) {
  const canonicalId = canonicalCurriculumId(id);
  return curriculumSteps.find((step) => step.id === canonicalId) || curriculumSteps[0];
}

function canonicalCurriculumId(id = "") {
  return curriculumCatalog.aliases?.[id] || id || "";
}

function curriculumNotionUrl(step) {
  return step?.notionUrl || notionCurriculumDetailUrl;
}

function curriculumFilterOptions() {
  return [
    { id: "all", label: "전체" },
    { id: "favorite", label: "즐겨찾기" },
    { id: "기초", label: "기초" },
    ...(Array.isArray(curriculumSteps) && curriculumSteps.some(step => coachCurriculumMatches(step, "기타")) ? [{ id: "기타", label: "기타" }] : []),
    { id: "포핸드", label: "포핸드" },
    { id: "백핸드", label: "백핸드" },
    { id: "네트플레이", label: "네트" },
    { id: "전술전환", label: "전술" },
    { id: "풋워크", label: "풋워크" },
    { id: "서브", label: "서브" },
  ];
}

function coachCurriculumMatches(step, filter) {
  if (!step?.id || !step.title) return false;
  if (filter === "기초" || filter === "foundation") return ["기초", "풋워크", "서브"].includes(step.category);
  if (filter === "기타") return !["기초", "풋워크", "서브", "포핸드", "백핸드", "네트플레이", "전술전환"].includes(step.category);
  return step.category === filter || step.level === filter;
}

function coachLibraryFavorite(id) {
  return (state.favoriteCurriculums || []).some(saved => canonicalCurriculumId(saved) === id);
}

function filteredCurriculumSteps() {
  const query = (state.curriculumQuery || "").trim().toLowerCase();
  const filter = state.curriculumFilter || "all";
  return curriculumSteps.filter((step) => {
    const text = `${step.id} ${step.title} ${step.level || ""} ${step.category || ""} ${step.trackTitle || ""} ${coachCurriculumMatches(step, "기초") ? "기초" : ""} ${step.focus} ${step.guide}`.toLowerCase();
    const matchesQuery = !query || text.includes(query);
    const matchesFilter =
      filter === "all" ||
      (filter === "favorite" && coachLibraryFavorite(step.id)) ||
      coachCurriculumMatches(step, filter);
    return matchesQuery && matchesFilter;
  });
}

function curriculumLibraryMarkup() {
  const catalog = window.TennisNoteCurriculumCatalog;
  const invalid = !Array.isArray(catalog?.steps) || catalog.steps.some(step => !step?.id || !step.title);
  if (invalid || !catalog.steps.length) {
    const message = invalid ? "교재를 불러오지 못했습니다." : "등록된 교재가 없습니다.";
    return `<p role="status" class="empty-text">${message}</p><button type="button" class="small-button" data-retry-coach-library>다시 불러오기</button>`;
  }
  const steps = filteredCurriculumSteps();
  if (!steps.length) return '<p class="empty-text" role="status">조건에 맞는 교재가 없습니다.</p><button type="button" class="small-button" data-reset-coach-library>전체 교재 보기</button>';
  const groups = new Map();
  steps.forEach((step) => {
    const groupId = step.trackId || step.category || "기타";
    if (!groups.has(groupId)) groups.set(groupId, { title: step.trackTitle || step.category || "기타", steps: [] });
    groups.get(groupId).steps.push(step);
  });
  const expandGroups = Boolean((state.curriculumQuery || "").trim()) || state.curriculumFilter !== "all";
  return [...groups.values()]
    .map(
      (group) => `
        <details class="curriculum-track-group" ${expandGroups ? "open" : ""}>
          <summary>
            <strong>${escapeHtml(group.title)}</strong>
            <span>${group.steps.length}개 단계</span>
          </summary>
          <div class="curriculum-library-grid">
            ${group.steps
              .map(
                (step) => `
                  <article class="curriculum-card">
                    <div class="curriculum-card-head">
                      <strong>${escapeHtml(step.title)}</strong>
                      <button class="favorite-button ${coachLibraryFavorite(step.id) ? "is-active" : ""}" type="button" data-toggle-curriculum-favorite="${escapeHtml(step.id)}" aria-pressed="${coachLibraryFavorite(step.id)}" aria-label="즐겨찾기">★</button>
                    </div>
                    <div class="curriculum-meta">
                      <b>${escapeHtml([step.level, step.stageLabel].filter(Boolean).join(" · ") || "단계")}</b>
                      <b>${escapeHtml(step.category || "기술")}</b>
                      <small>${escapeHtml(step.id)}</small>
                    </div>
                    <span>${escapeHtml(step.focus)}</span>
                    ${step.environmentNote ? `<p class="curriculum-environment-note">${escapeHtml(step.environmentNote)}</p>` : `<p>${escapeHtml(step.checklist || step.guide)}</p>`}
                    <div class="actions">
                      ${/^https:\/\/(?:(?:www\.)?notion\.(?:so|site)|app\.notion\.com)\//.test(step.notionUrl || "")
                        ? `<a class="small-button" href="${escapeHtml(step.notionUrl)}" target="_blank" rel="noopener noreferrer">자세히 보기</a>`
                        : '<button class="small-button" type="button" disabled>자료 준비 중</button>'}
                    </div>
                  </article>`,
              )
              .join("")}
          </div>
        </details>`,
    )
    .join("");
}
