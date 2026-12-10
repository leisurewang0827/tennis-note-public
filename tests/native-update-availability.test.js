import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const updaterSource = readFileSync(join(root, "app/shared/tennisnote-release-updater.js"), "utf8");

function updater() {
  const window = {
    TENNIS_NOTE_RELEASE: {
      nativeShell: { iosVersion: "1.0.405", iosBuild: 97, androidVersion: "1.0.404", androidBuild: 98 },
    },
    addEventListener() {},
  };
  const document = {
    readyState: "loading",
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    body: { classList: { add() {}, remove() {} } },
  };
  const context = {
    window,
    document,
    navigator: {},
    location: { pathname: "/", href: "https://example.test/" },
    URL,
    URLSearchParams,
    fetch: async () => ({ ok: false }),
    setInterval() {},
    clearInterval() {},
    setTimeout() {},
    console,
  };
  vm.runInNewContext(updaterSource, context);
  return window.TennisNoteReleaseUpdater;
}

const installed = { platform: "ios", version: "1.0.405", build: 97 };
const productionCandidate = JSON.parse(readFileSync(join(root, "app/release.json"), "utf8"));

test("Android는 현재 선언된 공개판을 업데이트 대상으로 사용한다", () => {
  const { android } = productionCandidate.nativePlatforms;
  const info = { platform: "android", version: android.latestVersion, build: android.latestBuild };
  const result = updater().evaluateNativeUpdate(productionCandidate, info);
  assert.equal(result.status, "current");
  assert.equal(result.policy.storeAvailable, android.availability === "available");
  if (android.availability !== "available") return;
  assert.match(android.latestVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(result.policy.latestVersion, android.latestVersion);
  assert.equal(result.policy.latestBuild, android.latestBuild);
  assert.equal(result.policy.storeUrl, "https://play.google.com/store/apps/details?id=com.tennisclubhouse.tennisnote");
});

test("공개 Android 버전보다 이전인 빌드만 안내하고 더 높은 준비본은 무시한다", () => {
  const candidate = structuredClone(productionCandidate);
  Object.assign(candidate.nativePlatforms.android, {
    availability: "available", latestVersion: "2.0.5", latestBuild: 150,
    minimumVersion: "2.0.0", minimumBuild: 100,
    preparedVersion: "2.0.6", preparedBuild: 151, preparedAvailability: "under_review",
  });
  const result = updater().evaluateNativeUpdate(candidate, {
    platform: "android", version: "2.0.5", build: 149,
  });
  assert.equal(result.status, "optional");
  assert.equal(result.policy.latestVersion, "2.0.5");
  assert.equal(result.policy.latestBuild, 150);
  for (const app of [{ version: "2.0.5", build: 150 }, { version: "2.0.6", build: 151 }]) {
    assert.equal(updater().evaluateNativeUpdate(candidate, { platform: "android", ...app }).status, "current");
  }
});

test("공개 상태가 미확인으로 바뀌면 Android store 안내는 fail closed한다", () => {
  for (const availability of ["unknown", "prepared", "under_review", ""]) {
    const candidate = structuredClone(productionCandidate);
    candidate.nativePlatforms.android.availability = availability;
    assert.equal(updater().evaluateNativeUpdate(candidate, { platform: "android", version: "1.0.428", build: 101 }).status, "current");
  }
});

test("iOS 공개 버전은 확인값을 사용하고 빌드 번호는 추정하지 않는다", () => {
  assert.deepEqual(productionCandidate.nativePlatforms.ios, {
    minimumVersion: "1.0.260", minimumBuild: 59,
    latestVersion: "1.0.619", latestBuild: null,
    availability: "available", latestBuildVerification: "not_verified",
    preparedVersion: null, preparedBuild: null, preparedAvailability: "not_verified",
    storeUrl: "https://apps.apple.com/app/id6790994818",
  });
  assert.equal(updater().evaluateNativeUpdate(productionCandidate, { platform: "ios", version: "1.0.428", build: 101 }).status, "optional");
  const former = updater().evaluateNativeUpdate(productionCandidate, { platform: "ios", version: "1.0.474", build: 101 });
  assert.equal(former.status, "optional");
  assert.equal(former.policy.storeUrl, "https://apps.apple.com/app/id6790994818");
  assert.equal(updater().evaluateNativeUpdate(productionCandidate, { platform: "ios", version: "1.0.600", build: 157 }).status, "optional");
  for (const app of [{ version: "1.0.619", build: 1 }, { version: "1.0.620", build: 162 }]) {
    assert.equal(updater().evaluateNativeUpdate(productionCandidate, { platform: "ios", ...app }).status, "current");
  }
});

test("공개 619 안내는 610~618에서 선택형이고 162에서는 사라지며 기존 필수 경계를 보존한다", () => {
  const api = updater();
  for (const [platform, minimumVersion, minimumBuild] of [["android", "1.0.245", 55], ["ios", "1.0.260", 59]]) {
    const policy = productionCandidate.nativePlatforms[platform];
    assert.equal(policy.latestVersion, "1.0.619");
    assert.equal(policy.availability, "available");
    assert.equal(policy.minimumVersion, minimumVersion);
    assert.equal(policy.minimumBuild, minimumBuild);
    for (let patch = 610; patch <= 618; patch += 1) {
      const result = api.evaluateNativeUpdate(productionCandidate, { platform, version: `1.0.${patch}`, build: 161 });
      assert.equal(result.status, "optional", `${platform} ${patch}`);
      assert.equal(result.policy.storeUrl, policy.storeUrl);
    }
    assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform, version: "1.0.619", build: 162 }).status, "current");
    assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform, version: "1.0.620", build: 163 }).status, "current");
    assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform, version: minimumVersion, build: minimumBuild - 1 }).status, "required");
    assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform, version: minimumVersion, build: minimumBuild }).status, "optional");
    assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform, version: "1.0.1", build: 1 }).status, "required");
    const unverified = structuredClone(productionCandidate);
    Object.assign(unverified.nativePlatforms[platform], { availability: "under_review", preparedVersion: "9.9.999", preparedBuild: 9999 });
    assert.equal(api.evaluateNativeUpdate(unverified, { platform, version: "1.0.610", build: 161 }).status, "current");
  }
  assert.equal(productionCandidate.nativePlatforms.android.latestBuild, 162);
  assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform: "android", version: "1.0.619", build: 161 }).status, "optional");
  // iOS 공개 버전과 빌드의 현재 콘솔 연결은 미확인이다. 임의 빌드 차단을 만들지 않는다.
  assert.equal(productionCandidate.nativePlatforms.ios.latestBuild, null);
  assert.equal(api.evaluateNativeUpdate(productionCandidate, { platform: "ios", version: "1.0.619", build: 161 }).status, "current");
});

test("공개 버전이 없거나 준비본만 있으면 설치 셸 값으로 추정하지 않는다", () => {
  for (const platform of ["android", "ios"]) {
    const candidate = structuredClone(productionCandidate);
    delete candidate.nativePlatforms[platform].latestVersion;
    Object.assign(candidate.nativePlatforms[platform], { preparedVersion: "9.9.999", preparedBuild: 9999 });
    assert.equal(updater().evaluateNativeUpdate(candidate, { platform, version: "1.0.1", build: 1 }).status, "current");
  }
});

test("심사 중이거나 준비만 된 빌드는 업데이트로 안내하지 않는다", () => {
  for (const availability of ["prepared", "under_review", "unknown", ""]) {
    const decision = updater().evaluateNativeUpdate({
      nativePlatforms: {
        ios: {
          availability,
          availableVersion: "1.0.419",
          availableBuild: 99,
          minimumVersion: "1.0.419",
          minimumBuild: 99,
        },
      },
    }, installed);
    assert.equal(decision.status, "current");
  }
});

test("스토어에서 실제 다운로드 가능한 새 빌드만 업데이트로 안내한다", () => {
  const optional = updater().evaluateNativeUpdate({
    nativePlatforms: {
      ios: {
        availability: "available",
        availableVersion: "1.0.419",
        availableBuild: 99,
        minimumVersion: "1.0.405",
        minimumBuild: 97,
      },
    },
  }, installed);
  assert.equal(optional.status, "optional");

  const required = updater().evaluateNativeUpdate({
    nativePlatforms: {
      ios: {
        availability: "available",
        availableVersion: "1.0.419",
        availableBuild: 99,
        minimumVersion: "1.0.410",
        minimumBuild: 98,
      },
    },
  }, installed);
  assert.equal(required.status, "required");
});

test("스토어의 다운로드 가능 버전과 설치 버전이 같으면 최신 상태다", () => {
  const decision = updater().evaluateNativeUpdate({
    nativePlatforms: {
      ios: {
        availability: "available",
        availableVersion: "1.0.405",
        availableBuild: 97,
        minimumVersion: "1.0.405",
        minimumBuild: 97,
      },
    },
  }, installed);
  assert.equal(decision.status, "current");
});
