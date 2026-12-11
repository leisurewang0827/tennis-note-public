#!/usr/bin/env python3
"""Exact DEV publication reconciliation: provider GET only; no upload/import of deploy."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.request

REPO = "leisurewang0827/tennis-note-public"
CARRIER = "7a639880cc14d6ca233dc773fdb10c4d2129d200"
SOURCE = "82b97e85f86b5c6ddb14a89cdde5e9680d766a36"
BRANCH = "codex/tennisnote-cross-device-remediation-dev624-20261211"
CI_RUN = 48728135475
DEPLOY_RUN = 48731329144
INVENTORY = "6fc5dffe9ed095d860d2116fb26085fad997fb8f4be4124b18e4750422ef7022"
PROJECT = "tennisnote-admin-dev"
OLD_ADMIN = "26350d0e-7c23-4138-bca3-3e9308506980"
PATHS = {".github/workflows/deploy-cloudflare-pages-dev.yml", "scripts/read_cross_device_dev_metadata.py"}

def need(value, tag):
    if not value:
        raise ValueError(tag)

def command(args):
    result = subprocess.run(args, capture_output=True)
    need(result.returncode == 0, "metadata_public_reader_failed")
    return result.stdout.decode("utf-8").strip()

def git(*args):
    return command(["git", *args])

def api(path):
    return json.loads(command(["gh", "api", "repos/" + REPO + "/" + path]))

def validate_run(row, run_id, head, conclusion, workflow):
    need(row.get("id") == run_id and row.get("head_sha") == head
         and row.get("run_attempt") == 1 and row.get("status") == "completed"
         and row.get("conclusion") == conclusion and row.get("path") == workflow,
         "metadata_bound_run_changed")

def cloudflare_get(account, token):
    # One fixed GET endpoint; no caller-controlled path, method, body, or redirect.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    request = urllib.request.Request(
        "https://api.cloudflare.com/client/v4/accounts/" + account + "/pages/projects/" + PROJECT,
        headers={"Authorization": "Bearer " + token, "Accept": "application/json"}, method="GET")
    with urllib.request.build_opener(NoRedirect).open(request, timeout=25) as response:
        data = response.read(2000001)
    need(len(data) <= 2000000, "metadata_response_too_large")
    obj = json.loads(data)
    need(obj.get("success") is True, "metadata_provider_rejected")
    return obj["result"]

def main():
    env = os.environ
    need(env.get("GITHUB_EVENT_NAME") == "workflow_dispatch"
         and env.get("GITHUB_RUN_ATTEMPT") == "1"
         and env.get("GITHUB_REPOSITORY") == REPO
         and env.get("GITHUB_REF") == "refs/heads/" + BRANCH,
         "metadata_execution_context")
    head = git("rev-parse", "HEAD")
    tree = git("rev-parse", "HEAD^{tree}")
    need(re.fullmatch(r"[a-f0-9]{40}", head) and head == env.get("GITHUB_SHA"), "metadata_head_changed")
    expected_tree = env.get("EXPECTED_SUPPORT_TREE", "")
    need(re.fullmatch(r"[a-f0-9]{40}", expected_tree) and tree == expected_tree, "metadata_tree_changed")
    need(git("show", "-s", "--format=%P", head) == CARRIER, "metadata_parent_changed")
    need(set(git("diff", "--name-only", "--no-renames", CARRIER, head).splitlines()) == PATHS,
         "metadata_scope_changed")
    need(env.get("REQUESTED_CANDIDATE_SHA") == SOURCE and env.get("REQUESTED_INVENTORY_SHA") == INVENTORY,
         "metadata_requested_binding")
    inventory_path = Path("release-sources/tennisnote-cross-device-remediation/asset-inventory.json")
    need(hashlib.sha256(inventory_path.read_bytes()).hexdigest() == INVENTORY, "metadata_inventory_changed")
    validate_run(api("actions/runs/" + str(CI_RUN)), CI_RUN, SOURCE, "success", ".github/workflows/tennisnote-public-ci.yml")
    validate_run(api("actions/runs/" + str(DEPLOY_RUN)), DEPLOY_RUN, CARRIER, "failure", ".github/workflows/deploy-cloudflare-pages-dev.yml")
    account = env.get("CLOUDFLARE_ACCOUNT_ID", "")
    token = env.get("CLOUDFLARE_API_TOKEN", "")
    need(re.fullmatch(r"[a-f0-9]{32}", account) and token
         and hashlib.sha256(account.encode()).hexdigest() == env.get("EXPECTED_CLOUDFLARE_ACCOUNT_FINGERPRINT"),
         "metadata_account_mismatch")
    project = cloudflare_get(account, token)
    domain = PROJECT + ".pages.dev"
    need(project.get("name") == PROJECT and project.get("subdomain") == domain
         and project.get("production_branch") == "dev" and domain in project.get("domains", [])
         and not set(project.get("domains", [])) & {"tennisnote-app.pages.dev", "tennisnote-admin.pages.dev"},
         "metadata_project_changed")
    deployment = project.get("canonical_deployment") or {}
    metadata = (deployment.get("deployment_trigger") or {}).get("metadata") or {}
    deployment_id = deployment.get("id", "")
    need(re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}", deployment_id)
         and deployment_id != OLD_ADMIN and metadata.get("commit_hash") == SOURCE
         and metadata.get("branch") == "dev" and deployment.get("environment") == "production"
         and (deployment.get("latest_stage") or {}).get("status") == "success", "metadata_deployment_changed")
    immutable = "https://" + deployment_id[:8] + "." + domain
    need(deployment.get("url", "").rstrip("/") == immutable, "metadata_url_changed")
    receipt = {"schema": "dev-metadata-reconciliation/1", "mode": "metadata-only", "uploadCommands": 0,
               "sourceCommit": SOURCE, "carrierCommit": CARRIER, "metadataSupportCommit": head,
               "supportTree": tree, "successfulCiRun": CI_RUN, "existingDeploymentRun": DEPLOY_RUN,
               "inventorySha256": INVENTORY, "project": PROJECT, "deploymentId": deployment_id,
               "canonicalUrl": "https://" + domain + "/", "immutableUrl": immutable + "/",
               "commit": metadata["commit_hash"], "createdOn": deployment.get("created_on"),
               "assetsRequeried": 0, "providerProjectGetCount": 1}
    print(json.dumps(receipt, sort_keys=True))

if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        tag = str(error) if isinstance(error, ValueError) and re.fullmatch(r"metadata_[a-z_]+", str(error)) else "metadata_read_failed"
        print("DEV_METADATA_HOLD:" + tag, file=sys.stderr)
        sys.exit(1)
