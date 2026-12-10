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
BASELINE = {"admin": "4ccfd3fa", "member": "cf4b6658-a18d-47f4-9d15-06607c6d8b5a"}
COUNTS = {"admin": 175, "member": 254}
ORDER = ("member", "admin")
VERSION = "1.0.622"
RELEASE = "2026.12.10.02"
BASE_VERSION = "1.0.620"
BASE_RELEASE = "2026.12.08.04"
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


def download_bases(sites):
    sources = {}
    for site in ORDER:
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
    for site, spec in sites.items():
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


def changed_release(site, baseline, change_digests, new, overlay, *, check_delta=True):
    metadata = json.loads(baseline["release.json"])
    require((metadata["version"], metadata["appSurfaceVersion"], metadata["releaseId"]) ==
            (BASE_VERSION, BASE_VERSION, BASE_RELEASE), "baseline_release_mismatch")
    changed = baseline.copy()
    require(not overlay, "unexpected_product_overlay")
    before_policy = json.loads(json.dumps(metadata["nativePlatforms"]))
    expected_policy = json.loads(json.dumps(before_policy))
    expected_policy["android"].update(latestVersion="1.0.619", latestBuild=162)
    expected_policy["ios"]["latestVersion"] = "1.0.619"
    require(expected_policy == {'android': {'minimumVersion': '1.0.245', 'minimumBuild': 55, 'latestVersion': '1.0.619', 'latestBuild': 162, 'availability': 'available', 'preparedVersion': None, 'preparedBuild': None, 'preparedAvailability': 'not_verified', 'storeUrl': 'https://play.google.com/store/apps/details?id=com.tennisclubhouse.tennisnote'}, 'ios': {'minimumVersion': '1.0.260', 'minimumBuild': 59, 'latestVersion': '1.0.619', 'latestBuild': None, 'availability': 'available', 'latestBuildVerification': 'not_verified', 'preparedVersion': None, 'preparedBuild': None, 'preparedAvailability': 'not_verified', 'storeUrl': 'https://apps.apple.com/app/id6790994818'}}, "unexpected_native_policy_baseline")
    metadata["nativePlatforms"] = expected_policy
    changed["release.json"] = (json.dumps({
        **metadata, "version": VERSION, "appSurfaceVersion": VERSION, "releaseId": RELEASE, "deployedAt": new["preparedAt"],
    }, ensure_ascii=False, indent=2) + "\n").encode()

    release_js = baseline["shared/tennisnote-release.js"]
    for field, old, value in (("version", BASE_VERSION, VERSION), ("appSurfaceVersion", BASE_VERSION, VERSION),
                              ("releaseId", BASE_RELEASE, RELEASE), ("deployedAt", metadata["deployedAt"], new["preparedAt"])):
        release_js = replace_one(release_js, field, old, value)
    store_start = release_js.index(b"    store: {")
    store_end = release_js.index(b"    prepared:", store_start)
    store = release_js[store_start:store_end]
    for old, value in ((b'androidVersion: "1.0.474"', b'androidVersion: "1.0.619"'),
                       (b'androidBuild: 103', b'androidBuild: 162'),
                       (b'iosVersion: "1.0.610"', b'iosVersion: "1.0.619"')):
        require(store.count(old) == 1, "store_baseline_mismatch")
        store = store.replace(old, value)
    release_js = release_js[:store_start] + store + release_js[store_end:]
    changed["shared/tennisnote-release.js"] = release_js

    html = ["index.html"] if site == "admin" else ["index.html", "tennis-note-coach-app/index.html"]
    for path in html:
        result, count = re.subn(rb'(tennisnote-release\.js)\?v=[a-zA-Z0-9.\-]+', rb'\g<1>?v=1.0.622', changed[path])
        require(count == 1, "html_metadata_reference_mismatch")
        changed[path] = result

    for path in (() if site == "admin" else ("service-worker.js", "tennis-note-coach-app/service-worker.js")):
        result, count = re.subn(rb'(?m)^(const CACHE_NAME = "[^"\r\n]+)(")',
                                lambda match: match[1] + b"-dev622-2026121002" + match[2], baseline[path])
        require(count == 1, "cache_key_mismatch")
        changed[path] = result

    computed = {name: digest(body) for name, body in changed.items() if body != baseline[name]}
    require(not check_delta or computed == change_digests, "candidate_delta_changed")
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

    def read(site):
        response = cloudflare_get(account, token, "pages/projects/" + PROJECT[site])["result"]
        host = PROJECT[site] + ".pages.dev"
        require(response["name"] == PROJECT[site] and response["subdomain"] == host and
                response["production_branch"] == "dev", "project_identity_mismatch")
        require(not {"tennisnote-admin.pages.dev", "tennisnote-app.pages.dev"}.intersection(response["domains"]),
                "production_domain_match")
        canonical = response["canonical_deployment"]
        require(canonical["environment"] == "production" and
                canonical["deployment_trigger"]["metadata"]["branch"] == "dev", "canonical_target_mismatch")
        return canonical["id"] if len(BASELINE[site]) > 8 else canonical["id"][:8]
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
            os.environ["GITHUB_REF"] == "refs/heads/codex/tennisnote-dev-622-update-notice-162-20261210" and
            os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch" and os.environ["GITHUB_RUN_ATTEMPT"] == "1" and
            os.environ["EXPECTED_INVENTORY_SHA"] == os.environ["REQUESTED_INVENTORY_SHA"], "workflow_context_mismatch")
    data = load_inventory()
    sites = data["sites"]
    read_deployment = deployment_reader()
    for site in ORDER:
        require(read_deployment(site) == BASELINE[site], "beginning_canonical_target_moved:" + site)

    baseline = download_bases(sites)
    candidate = {site: changed_release(site, baseline[site], sites[site]["changes"], data["new"], sites[site]["overlay"]) for site in ORDER}
    require(candidate["admin"]["release.json"] == candidate["member"]["release.json"], "candidate_pair_mismatch")
    root = Path(os.environ["RUNNER_TEMP"]) / "tennisnote-dev622"
    for site in ORDER:
        for name, body in candidate[site].items():
            target = root / site / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(body)
        confirm_before(site, read_deployment, baseline[site])
    print(json.dumps({"baselinePairVerified": BASELINE, "assetCounts": COUNTS, "changes": {site: len(sites[site]["changes"]) for site in ORDER}}), flush=True)

    for site in ORDER:
        confirm_before(site, read_deployment, baseline[site])
        # There is one publish invocation per project. A failure requires state
        # reconciliation before any additional attempt.
        subprocess.run(["npx", "--yes", "wrangler@3.90.0", "pages", "deploy", str(root / site),
                        "--project-name=" + PROJECT[site], "--branch=dev",
                        "--commit-hash=" + os.environ["GITHUB_SHA"]], cwd=ROOT, check=True)
        current = latest_deployment(site, read_deployment, candidate[site])
        checks = {**sites[site]["changes"], "shared/config.local.js": sites[site]["checksums"]["shared/config.local.js"]}
        verify_published(site, current, checks)
        print(json.dumps({"project": PROJECT[site], "previous": BASELINE[site], "canonicalDeployment": current,
                          "version": VERSION, "releaseId": RELEASE, "verifiedPaths": len(sites[site]["changes"]) + 1}), flush=True)


if __name__ == "__main__":
    main()
