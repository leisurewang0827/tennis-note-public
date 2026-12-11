#!/usr/bin/env bash
# Exact repair continuation: prior Core497 PASS +2 SKIP are reused, never rerun.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
[[ $# -eq 0 && "${CROSS_DEVICE_REPAIR_ADMITTED:-}" =~ ^[0-9a-f]{64}$ ]] || exit 2
: "${TENNISNOTE_SUPABASE_URL:=https://example.supabase.co}"
: "${TENNISNOTE_SUPABASE_PUBLISHABLE_KEY:=test-publishable-key-for-ci-only}"
: "${TENNISNOTE_PORTONE_STORE_ID:=test-store-id}"
: "${TENNISNOTE_PORTONE_TOSSPAY_CHANNEL_KEY:=test-tosspay-channel}"
: "${TENNISNOTE_PORTONE_KAKAOPAY_CHANNEL_KEY:=test-kakaopay-channel}"
: "${TENNISNOTE_PAYMENT_MODE:=multi}"
: "${TENNISNOTE_ALLOWED_PAYMENT_METHODS:=tosspay,kakaopay}"
: "${TENNISNOTE_BANK_TRANSFER_ENABLED:=true}"
export TENNISNOTE_SUPABASE_URL TENNISNOTE_SUPABASE_PUBLISHABLE_KEY \
  TENNISNOTE_PORTONE_STORE_ID TENNISNOTE_PORTONE_TOSSPAY_CHANNEL_KEY \
  TENNISNOTE_PORTONE_KAKAOPAY_CHANNEL_KEY \
  TENNISNOTE_PAYMENT_MODE TENNISNOTE_ALLOWED_PAYMENT_METHODS \
  TENNISNOTE_BANK_TRANSFER_ENABLED

APP_SCRIPTS=(
  app/admin/app.js
  app/admin/schedule-v2-admin.js
  app/tennis-note-member-app/app.js
  app/tennis-note-coach-app/app.js
)

step() { printf "\n\033[1m▶ %s\033[0m\n" "$1"; }
fail() { printf "\n\033[31m✖ %s\033[0m\n" "$1" >&2; exit 1; }

command -v node >/dev/null || fail "node 가 필요합니다. Node 22 이상을 설치하세요."

if [[ -n "${TENNISNOTE_PYTHON:-}" ]]; then
  PYTHON_BIN="$TENNISNOTE_PYTHON"
elif command -v python3 >/dev/null && python3 -c "import sys" >/dev/null 2>&1; then
  PYTHON_BIN="python3"
elif command -v python >/dev/null && python -c "import sys" >/dev/null 2>&1; then
  PYTHON_BIN="python"
else
  fail "Python 3 이 필요합니다. Windows 에서는 python, Linux/macOS 에서는 python3 을 확인하세요."
fi
export PYTHONUTF8="${PYTHONUTF8:-1}"
export PYTHONIOENCODING="${PYTHONIOENCODING:-utf-8}"

step "테스트"
node --test --test-name-pattern='^app/(admin|tennis-note-coach-app)/domain' tests/layer-boundaries.test.js
node --test --test-name-pattern='^preserved booking card uses readable dark and light tokens in actual parent modal$' tests/r4-compatibility.test.js
node --test --test-name-pattern='^(관리자|코치앱) — 스크립트가 로드 시점에 터지지 않는다$' tests/script-load.test.js
node --test --test-name-pattern='purchase-booking\.js|normal-workflows\.js' tests/seam-scope.test.js
node --test tests/seam-callback.test.js
node --test tests/verify-env.test.js
node --check app/admin/data/purchase-booking.js
node --check app/tennis-note-coach-app/data/normal-workflows.js
node --test tests/admin-dashboard-summary.test.cjs
node --test tests/admin-dashboard-task-label.test.cjs tests/admin-dashboard-repair-context.test.cjs
node --test tests/admin-responsive.test.mjs
"$PYTHON_BIN" -B tests/admin-brand-assets.test.py
TENNISNOTE_HOME_BROWSER=true node --test --test-name-pattern="Chromium/WebKit|실제 modular entry" tests/member-home-source.test.js tests/member-home-entry.test.js
TENNISNOTE_ROUND_BROWSER=true node --test --test-name-pattern="modular Chromium/WebKit" tests/coach-future-round.test.js

step "충돌 마커 검사"
# 병합 충돌을 9곳 세고 8곳만 푼 적이 있다. 남은 마커가 커밋까지 갔고,
# verify.sh 를 파이프 뒤에서 돌리는 바람에 실패가 가려졌다.
if git grep -nE "^(<{7} |={7}$|>{7} )" -- . >/dev/null 2>&1; then
  git grep -nE "^(<{7} |={7}$|>{7} )" -- . | head -5
  echo "✘ 충돌 마커가 남아 있습니다. 병합 충돌 목록(git diff --name-only --diff-filter=U)을 다시 보세요." >&2
  exit 1
fi
echo "  ok  마커 없음"

step "문법 검사"
for script in "${APP_SCRIPTS[@]}"; do
  node --check "$script"
  echo "  ok  $script"
done

step "코치 권한 회귀 검사"
# origin/main 에서 온 검사다. 코치가 남의 수업을 보게 되던 회귀를 막는다.
# 저쪽은 CI 워크플로에 직접 적었지만, 여기서는 검증 명령을 이 파일 한 곳에만 둔다.
node --check scripts/check_tennisnote_coach_scope_runtime.cjs
node scripts/check_tennisnote_coach_scope_runtime.cjs

step "한 장 엑셀 등록 계약 검사"
"$PYTHON_BIN" scripts/check_tennisnote_single_sheet_preview.py
TENNISNOTE_EXCEL_REFRESH_RACE_ONLY=1 node scripts/check_tennisnote_single_sheet_preview_browser.cjs
TENNISNOTE_EXCEL_RETRY_FIX_ONLY=1 node scripts/check_tennisnote_single_sheet_preview_browser.cjs

step "과거 운영판 검사와 개발·운영 제품 정렬 재현"
"$PYTHON_BIN" -B scripts/check_tennisnote_release_tests.py historical

step "배포본 빌드"
"$PYTHON_BIN" scripts/build_cloudflare_pages.py --target member --output dist/member
"$PYTHON_BIN" scripts/build_cloudflare_pages.py --target admin --output dist/admin

step "배포본 검사"
"$PYTHON_BIN" scripts/check_cloudflare_build.py

printf "\n\033[32m✔ 전부 통과했습니다.\033[0m\n"
printf "  배포본을 띄워보려면: cd dist/member && %s -m http.server 8000\n" "$PYTHON_BIN"
