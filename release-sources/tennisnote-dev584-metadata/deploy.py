from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TRANSPORT = {"_headers", "_redirects", "_worker.js"}
PROJECT = {"admin": "tennisnote-admin-dev", "member": "tennisnote-app-dev"}
BASELINE = {"admin": "d3f17655-e5fe-4c08-9a4a-848754460b3e", "member": "bd69850e-e6d7-48a8-b154-7f4003d616dd"}
COUNTS = {"admin": 175, "member": 254}
MEMBER_PUBLISHED_PREFIX = "986bd599"
MEMBER_PUBLISHED_SOURCE = "01063b694f1595e5f94a3d19a2ca1663cf5fee5a"
VERSION = "1.0.584"
RELEASE = "2026.12.05.13"
BASE_VERSION = "1.0.583"
BASE_RELEASE = "2026.11.05.07"
DEV_PROJECT = "63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(data):
    return sha256(data).hexdigest()


class SameOriginRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, newurl):
        target = urlparse(newurl)
        require(target.scheme == "https" and target.netloc == urlparse(request.full_url).netloc, "foreign_asset_redirect")
        return super().redirect_request(request, fp, code, message, headers, newurl)


def url_for(site, name, *, canonical=False):
    root = PROJECT[site] + ".pages.dev"
    host = root if canonical else BASELINE[site][:8] + "." + root
    path = "/" if name == "index.html" else "/" + quote(name, safe="/-._~")
    return f"https://{host}{path}"


def read_bytes(url):
    request = Request(url, headers={"Accept": "*/*", "Cache-Control": "no-cache", "User-Agent": USER_AGENT})
    for attempt in range(2):
        try:
            with build_opener(SameOriginRedirect).open(request, timeout=24) as response:
                require(response.status == 200 and urlparse(response.geturl()).netloc == urlparse(url).netloc, "asset_response_invalid")
                content = response.read(5_000_001)
                require(len(content) <= 5_000_000, "asset_size_invalid")
                return content
        except HTTPError as error:
            if attempt or error.code not in (429, 502, 503, 504):
                raise
        except (TimeoutError, URLError):
            if attempt:
                raise
        sleep(1)


def load_inventory():
    payload = (HERE / "asset-inventory.json").read_bytes()
    require(digest(payload) == os.environ["EXPECTED_INVENTORY_SHA"], "inventory_hash_changed")
    inventory = json.loads(payload)
    require(inventory["new"]["version"] == VERSION and inventory["new"]["releaseId"] == RELEASE, "metadata_scope_changed")
    require(set(inventory["sites"]) == set(PROJECT), "project_inventory_changed")
    result = inventory["sites"]
    for site, row in result.items():
        require(row["project"] == PROJECT[site] and row["deployment"] == BASELINE[site], "deployment_inventory_changed")
        require(len(row["checksums"]) == COUNTS[site] and set(row["transport"]) == TRANSPORT, "asset_inventory_changed")
        for path, expected in row["checksums"].items():
            entry = PurePosixPath(path)
            require(not entry.is_absolute() and ".." not in entry.parts and "\\" not in path and re.fullmatch(r"[a-f0-9]{64}", expected), "invalid_asset_entry")
    return inventory


def download_bases(sites, selected):
    sources = {}
    for site in selected:
        spec = sites[site]
        for name, expected in spec["checksums"].items():
            if name in TRANSPORT:
                continue
            origin = site
            if site == "admin" and name.startswith("tennis-note-member-app/assets/"):
                require(sites["member"]["checksums"].get(name) == expected, "shared_brand_hash_mismatch")
                origin = "member"
            sources.setdefault(expected, url_for(origin, name))

    def read(entry):
        expected, url = entry
        body = read_bytes(url)
        require(digest(body) == expected, "immutable_asset_changed:" + urlparse(url).path)
        return expected, body

    with ThreadPoolExecutor(max_workers=12) as pool:
        content = dict(pool.map(read, sources.items()))
    result = {}
    for site in selected:
        spec = sites[site]
        files = {}
        for name, expected in spec["checksums"].items():
            data = b64decode(spec["transport"][name], validate=True) if name in TRANSPORT else content[expected]
            require(digest(data) == expected, "baseline_asset_hash_changed")
            files[name] = data
        result[site] = files
    return result


def replace_one(content, field, old, new):
    pattern = re.compile(rb'(?m)(^[ ]{4}' + field.encode() + rb': ")' + re.escape(old.encode()) + rb'(")')
    result, count = pattern.subn(lambda match: match[1] + new.encode() + match[2], content)
    require(count == 1, "runtime_release_field_changed:" + field)
    return result


def changed_release(site, baseline, change_digests, new):
    metadata = json.loads(baseline["release.json"])
    require((metadata["version"], metadata["appSurfaceVersion"], metadata["releaseId"]) ==
            (BASE_VERSION, BASE_VERSION, BASE_RELEASE), "baseline_release_mismatch")
    changed = baseline.copy()
    changed["release.json"] = (json.dumps({
        **metadata, "version": VERSION, "appSurfaceVersion": VERSION, "releaseId": RELEASE, "deployedAt": new["preparedAt"],
    }, ensure_ascii=False, indent=2) + "\n").encode()

    release_js = baseline["shared/tennisnote-release.js"]
    for field, old, value in (("version", BASE_VERSION, VERSION), ("appSurfaceVersion", BASE_VERSION, VERSION),
                              ("releaseId", BASE_RELEASE, RELEASE), ("deployedAt", metadata["deployedAt"], new["preparedAt"])):
        release_js = replace_one(release_js, field, old, value)
    changed["shared/tennisnote-release.js"] = release_js

    html = ["index.html"] if site == "admin" else ["index.html", "tennis-note-coach-app/index.html"]
    for path in html:
        result, count = re.subn(rb'(tennisnote-release\.js)\?v=[a-zA-Z0-9.\-]+', rb'\g<1>?v=1.0.584', baseline[path])
        require(count == 1, "html_metadata_reference_mismatch")
        changed[path] = result

    for path in (() if site == "admin" else ("service-worker.js", "tennis-note-coach-app/service-worker.js")):
        result, count = re.subn(rb'(?m)^(const CACHE_NAME = "[^"\r\n]+)(")',
                                lambda match: match[1] + b"-dev584-2026120513" + match[2], baseline[path])
        require(count == 1, "cache_key_mismatch")
        changed[path] = result

    computed = {name: digest(body) for name, body in changed.items() if body != baseline[name]}
    require(computed == change_digests, "candidate_delta_changed")
    check = changed["shared/config.local.js"].decode()
    require(re.search(r'"environment"\s*:\s*"development"', check) and
            re.search(r'"projectFingerprint"\s*:\s*"' + DEV_PROJECT + '"', check) and
            re.search(r'"enabled"\s*:\s*false', check), "development_runtime_config_mismatch")
    return changed


def deployment_reader():
    sys.path.insert(0, str(ROOT / "scripts"))
    from check_r3_dev_deployment import cloudflare_get

    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    token = os.environ["CLOUDFLARE_API_TOKEN"]
    require(bool(re.fullmatch(r"[a-f0-9]{32}", account)) and bool(token) and
            digest(account.encode()) == os.environ["EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT"], "account_mismatch")

    def read(site, *, member_receipt=False):
        response = cloudflare_get(account, token, "pages/projects/" + PROJECT[site])["result"]
        host = PROJECT[site] + ".pages.dev"
        require(response["name"] == PROJECT[site] and response["subdomain"] == host and
                response["production_branch"] == "dev", "project_identity_mismatch")
        require(not {"tennisnote-admin.pages.dev", "tennisnote-app.pages.dev"}.intersection(response["domains"]),
                "production_domain_match")
        canonical = response["canonical_deployment"]
        metadata = canonical["deployment_trigger"]["metadata"]
        require(canonical["environment"] == "production" and metadata["branch"] == "dev", "canonical_target_mismatch")
        if member_receipt:
            require(site == "member" and canonical["id"].startswith(MEMBER_PUBLISHED_PREFIX + "-") and
                    metadata["commit_hash"] == MEMBER_PUBLISHED_SOURCE, "member_completed_deployment_mismatch")
        return canonical["id"]
    return read


def confirm_before(site, read_deployment, baseline):
    require(read_deployment(site) == BASELINE[site], "canonical_deployment_moved:" + site)
    for path in ("release.json", "index.html", "shared/config.local.js"):
        require(read_bytes(url_for(site, path, canonical=True)) == baseline[path], "canonical_baseline_moved:" + site)


def latest_deployment(site, read_deployment, files):
    previous = BASELINE[site]
    last = None
    for _ in range(9):
        try:
            current = read_deployment(site)
            if current != previous and read_bytes(url_for(site, "release.json", canonical=True)) == files["release.json"]:
                return current
        except (URLError, TimeoutError) as error:
            last = error
        sleep(2)
    raise RuntimeError("canonical_publish_unconfirmed:" + site) from last


def verify_published(site, current, checksums):
    immutable = current[:8] + "." + PROJECT[site] + ".pages.dev"
    aliases = (PROJECT[site] + ".pages.dev", immutable)
    for path, checksum in checksums.items():
        suffix = "/" if path == "index.html" else "/" + quote(path, safe="/-._~")
        for host in aliases:
            for attempt in range(7):
                try:
                    if digest(read_bytes(f"https://{host}{suffix}")) == checksum:
                        break
                except (URLError, TimeoutError):
                    pass
                if attempt == 6:
                    raise RuntimeError("live_asset_readback_failed:" + site + "/" + path)
                sleep(2)


def main():
    require(os.environ["GITHUB_REPOSITORY"] == "leisurewang0827/tennis-note-public" and
            os.environ["GITHUB_REF"] == "refs/heads/codex/tennisnote-dev-584-metadata-preserve-20261205" and
            os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch" and os.environ["GITHUB_RUN_ATTEMPT"] == "1" and
            os.environ["EXPECTED_INVENTORY_SHA"] == os.environ["REQUESTED_INVENTORY_SHA"], "workflow_context_mismatch")
    data = load_inventory()
    sites = data["sites"]
    read_deployment = deployment_reader()
    require(read_deployment("admin") == BASELINE["admin"], "beginning_canonical_target_moved:admin")
    member_current = read_deployment("member", member_receipt=True)
    member_checks = {**sites["member"]["changes"], "shared/config.local.js": sites["member"]["checksums"]["shared/config.local.js"]}
    verify_published("member", member_current, member_checks)

    baseline = download_bases(sites, ("admin",))["admin"]
    candidate = changed_release("admin", baseline, sites["admin"]["changes"], data["new"])
    require(digest(candidate["release.json"]) == member_checks["release.json"], "candidate_pair_mismatch")
    root = Path(os.environ["RUNNER_TEMP"]) / "tennisnote-dev584"
    for name, body in candidate.items():
        target = root / "admin" / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    confirm_before("admin", read_deployment, baseline)
    require(read_deployment("member", member_receipt=True) == member_current, "member_deployment_moved_during_prepare")
    print(json.dumps({"adminBaselineVerified": BASELINE["admin"], "memberPreserved": member_current,
                      "adminAssets": COUNTS["admin"], "adminChangedAssets": 3}), flush=True)

    # The member site is already published. Only the administrator target is sent.
    subprocess.run(["npx", "--yes", "wrangler@3.90.0", "pages", "deploy", str(root / "admin"),
                    "--project-name=" + PROJECT["admin"], "--branch=dev",
                    "--commit-hash=" + os.environ["GITHUB_SHA"]], cwd=ROOT, check=True)
    admin_current = latest_deployment("admin", read_deployment, candidate)
    admin_checks = {**sites["admin"]["changes"], "shared/config.local.js": sites["admin"]["checksums"]["shared/config.local.js"]}
    verify_published("admin", admin_current, admin_checks)
    require(read_deployment("member", member_receipt=True) == member_current, "member_deployment_moved_after_admin_publish")
    print(json.dumps({"version": VERSION, "releaseId": RELEASE, "adminCanonicalDeployment": admin_current,
                      "memberCanonicalDeployment": member_current, "versionOnly": True}), flush=True)


if __name__ == "__main__":
    main()
