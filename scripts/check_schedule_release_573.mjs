import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const repository = "leisurewang0827/tennis-note-public";
const base = "dfee6f9324d12e914c65acf4ea4582bf807a839b";
const webCommit = "f0e10d33958e128643a69c8e2a6dc6d8f6c73a94";
const webTree = "6e626a68cc624453cb14fa00aaa287f58391d3f0";
const branch = "codex/tennisnote-ux-release-20261204";
const subject = "release(tennisnote): schedule and payment 573";
const recoveryBase = "de064a0995fbf87740d02f6088eb39b5666cd737";
const recoveryAnchor = "32656fed1ba1eae291963608f0e5ffd9a4e8bf4a";
const recoverySubject = "release(tennisnote): reconcile Cloudflare 573 baseline";
const recoveryChanges = [
  "M\t.github/workflows/deploy-pages.yml",
  "M\tscripts/check_production_release_order.py",
  "M\tscripts/check_schedule_release_573.mjs",
  "M\ttests/r3-production-runtime-order.test.py",
].sort();
const workflows = {
  "Tennis Note Public PWA CI": ".github/workflows/tennisnote-public-ci.yml",
  "Deploy Tennis Note short URLs": ".github/workflows/deploy-cloudflare-pages.yml",
  "Deploy Tennis Note web beta": ".github/workflows/deploy-pages.yml",
};
const supportChanges = [
  "M\tscripts/check_r3_purchase_identity_admission.mjs",
  "A\tscripts/check_schedule_release_571.mjs",
  "A\tscripts/check_schedule_release_573.mjs",
].sort();

const git = (...args) => execFileSync("git", args, {
  encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 15000,
}).trim();
const parents = (commit) => git("show", "-s", "--format=%P", commit).split(" ");
const equals = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const requireCondition = (condition, code) => {
  if (!condition) throw new Error(`SCHEDULE573_${code}`);
};

export function requestsScheduleRelease573(mode, event, env) {
  if (mode !== "--ci-route" && mode !== "--production-source") return false;
  return env.GITHUB_EVENT_NAME === "pull_request"
    ? event.pull_request?.head?.ref === branch && event.pull_request?.base?.ref === "main"
      && [subject, recoverySubject].includes(event.pull_request?.title)
    : env.GITHUB_EVENT_NAME === "push"
      && ((event.before === base && event.head_commit?.message?.split("\n", 1)[0] === subject)
        || (event.before === recoveryBase && event.head_commit?.message?.split("\n", 1)[0] === recoverySubject));
}

export function verifyScheduleRelease573(mode, event, env = process.env) {
  requireCondition(requestsScheduleRelease573(mode, event, env), "ROUTE");
  const workflow = workflows[env.GITHUB_WORKFLOW];
  const ci = env.GITHUB_WORKFLOW === "Tennis Note Public PWA CI";
  const checkout = git("rev-parse", "HEAD");
  requireCondition(workflow && ci === (mode === "--ci-route"), "WORKFLOW");
  requireCondition(env.GITHUB_REPOSITORY === repository && env.GITHUB_RUN_ATTEMPT === "1"
    && env.GITHUB_WORKFLOW_REF === `${repository}/${workflow}@${env.GITHUB_REF}`
    && env.GITHUB_SHA === checkout && env.GITHUB_WORKFLOW_SHA === checkout
    && !git("status", "--porcelain", "--untracked-files=all"), "CONTEXT");

  const recovery = env.GITHUB_EVENT_NAME === "pull_request"
    ? event.pull_request?.title === recoverySubject : event.before === recoveryBase;
  const parentBase = recovery ? recoveryBase : base;
  const candidateParent = recovery ? recoveryAnchor : webCommit;
  const diffBase = recovery ? recoveryBase : webCommit;
  const allowedChanges = recovery ? recoveryChanges : supportChanges;
  let revision = checkout;
  if (env.GITHUB_EVENT_NAME === "pull_request") {
    const pr = event.pull_request;
    revision = pr.head.sha;
    requireCondition(ci && pr.base.sha === parentBase && pr.head.repo?.full_name === repository
      && env.GITHUB_REF === `refs/pull/${event.number}/merge`
      && /^[a-f0-9]{40}$/.test(revision)
      && equals(parents(revision), [candidateParent])
      && equals(parents(checkout), [parentBase, revision]), "PULL_REQUEST");
  } else {
    requireCondition(env.GITHUB_REF === "refs/heads/main" && env.GITHUB_REF_TYPE === "branch"
      && env.GITHUB_SHA === event.after && equals(parents(checkout), [parentBase]), "MAIN");
  }
  const app = (commit) => git("rev-parse", `${commit}:app`);
  const changes = git("diff", "--no-renames", "--name-status", diffBase, revision).split("\n").sort();
  requireCondition(app(webCommit) === webTree && app(revision) === webTree
    && app(checkout) === webTree && equals(changes, allowedChanges)
    && git("rev-parse", `${checkout}^{tree}`) === git("rev-parse", `${revision}^{tree}`), "SOURCE");
  const release = JSON.parse(readFileSync("app/release.json", "utf8"));
  requireCondition(release.version === "1.0.573" && release.releaseId === "2026.12.05.02", "RELEASE");
  if (ci && env.GITHUB_EVENT_NAME === "push") appendFileSync(env.GITHUB_OUTPUT, "scoped=true\n");
  console.log(JSON.stringify({ status: "SOURCE_PROVEN", release: release.version, webCommit, webTree, checkout, recovery }));
}
