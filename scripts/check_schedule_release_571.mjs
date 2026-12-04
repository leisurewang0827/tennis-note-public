import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const repository = "leisurewang0827/tennis-note-public";
const base = "dfee6f9324d12e914c65acf4ea4582bf807a839b";
const webCommit = "8a59c027766403336321800b998bd95cf3c36fa2";
const webTree = "52131b9e1e3c4e739fc82d13c95a0270db1295e2";
const branch = "codex/tennisnote-ux-release-20261204";
const subject = "release(tennisnote): schedule and receipt 571";
const workflows = {
  "Tennis Note Public PWA CI": ".github/workflows/tennisnote-public-ci.yml",
  "Deploy Tennis Note short URLs": ".github/workflows/deploy-cloudflare-pages.yml",
  "Deploy Tennis Note web beta": ".github/workflows/deploy-pages.yml",
};
const supportChanges = [
  "M\tscripts/check_r3_purchase_identity_admission.mjs",
  "A\tscripts/check_schedule_release_571.mjs",
].sort();

const git = (...args) => execFileSync("git", args, {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000,
}).trim();
const parents = (commit) => git("show", "-s", "--format=%P", commit).split(" ");
const equals = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const requireCondition = (condition, code) => {
  if (!condition) throw new Error(`SCHEDULE571_${code}`);
};

export function requestsScheduleRelease571(mode, event, env) {
  if (mode !== "--ci-route" && mode !== "--production-source") return false;
  return env.GITHUB_EVENT_NAME === "pull_request"
    ? event.pull_request?.head?.ref === branch && event.pull_request?.base?.ref === "main"
    : env.GITHUB_EVENT_NAME === "push" && event.before === base
      && event.head_commit?.message?.split("\n", 1)[0] === subject;
}

export function verifyScheduleRelease571(mode, event, env = process.env) {
  requireCondition(requestsScheduleRelease571(mode, event, env), "ROUTE");
  const workflow = workflows[env.GITHUB_WORKFLOW];
  const ci = env.GITHUB_WORKFLOW === "Tennis Note Public PWA CI";
  const checkout = git("rev-parse", "HEAD");
  requireCondition(workflow && ci === (mode === "--ci-route"), "WORKFLOW");
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_RUN_ATTEMPT === "1"
    && env.GITHUB_WORKFLOW_REF === `${repository}/${workflow}@${env.GITHUB_REF}`
    && env.GITHUB_SHA === checkout && env.GITHUB_WORKFLOW_SHA === checkout
    && !git("status", "--porcelain", "--untracked-files=all"), "CONTEXT");

  let revision = checkout;
  if (env.GITHUB_EVENT_NAME === "pull_request") {
    const pr = event.pull_request;
    revision = pr.head.sha;
    requireCondition(ci && pr.base.sha === base && pr.head.repo?.full_name === repository
      && env.GITHUB_REF === `refs/pull/${event.number}/merge`
      && /^[a-f0-9]{40}$/.test(revision)
      && equals(parents(revision), [webCommit])
      && equals(parents(checkout), [base, revision]), "PULL_REQUEST");
  } else {
    requireCondition(env.GITHUB_REF === "refs/heads/main" && env.GITHUB_REF_TYPE === "branch"
      && env.GITHUB_SHA === event.after && equals(parents(checkout), [base]), "MAIN");
  }
  const app = (commit) => git("rev-parse", `${commit}:app`);
  const changes = git("diff", "--no-renames", "--name-status", webCommit, revision).split("\n").sort();
  requireCondition(app(webCommit) === webTree && app(revision) === webTree
    && app(checkout) === webTree && equals(changes, supportChanges)
    && git("rev-parse", `${checkout}^{tree}`) === git("rev-parse", `${revision}^{tree}`), "SOURCE");
  const release = JSON.parse(readFileSync("app/release.json", "utf8"));
  requireCondition(release.version === "1.0.571" && release.releaseId === "2026.12.04.04", "RELEASE");
  if (ci) appendFileSync(env.GITHUB_OUTPUT, "scoped=true\n");
  console.log(JSON.stringify({ status: "SOURCE_PROVEN", release: release.version, webCommit, webTree, checkout }));
}
