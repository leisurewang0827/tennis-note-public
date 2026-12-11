"""Bind only the explicit R4 environment manifest. Product index/JS stay identical.
Run after the standard Cloudflare builder. No build, Git, network or deploy calls.
"""
from __future__ import annotations
import argparse,hashlib,json,shutil,os
from tennisnote_development_email_signin import development_signin_config
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
DEV_FP="63350140ffe50d07136f3e5a27f66a20266c84ebf02987f536949c9a400ebcba"
PROD_FP="3b5646933760625e785b2bffbb463032add55c53f7ae85a98eb58ba9550e0a9a"
def overlay(output,site,environment):
 output=output.resolve()
 if ROOT not in output.parents: raise ValueError("artifact_must_stay_in_repository")
 raw=(output/"shared/config.local.js").read_text(encoding="utf-8");prefix="window.TENNISNOTE_CONFIG = "
 if not raw.startswith(prefix): raise ValueError("config_format")
 cfg,end=json.JSONDecoder().raw_decode(raw[len(prefix):])
 expected=("https://udjmiezroipctytmztwz.supabase.co",DEV_FP) if environment=="development" else ("https://cnympiwrwgouuvhaivbc.supabase.co",PROD_FP)
 if environment not in ("development","production") or (cfg.get("supabaseUrl"),cfg.get("projectFingerprint"))!=expected or cfg.get("environment")!=environment: raise ValueError("environment_config_mismatch")
 signin=development_signin_config(environment,cfg["supabaseUrl"],environment=="development" and os.environ.get("TENNISNOTE_DEVELOPMENT_EMAIL_SIGNIN_ENABLED","").lower()=="true")
 cfg["featureFlags"]={**cfg.get("featureFlags",{}),**signin.pop("featureFlags")}
 cfg.update(signin)
 # Preserve payment/runtime configuration after the first JSON object byte for byte.
 (output/"shared/config.local.js").write_text(prefix+json.dumps(cfg,ensure_ascii=False,indent=2)+raw[len(prefix)+end:],encoding="utf-8",newline="\n")
 flag={"schema":"r4-preserved/1","enabled":environment=="development","environment":environment,"projectFingerprint":expected[1],"allowedOrigins":["https://tennisnote-admin-dev.pages.dev","https://tennisnote-app-dev.pages.dev"] if environment=="development" else []}
 body=('window.TENNIS_NOTE_R4_ENVIRONMENT = Object.freeze('+json.dumps(flag,separators=(",",":"))+');\n').encode()
 # Two standalone QA tools are intentionally excluded from production bundles.
 excluded=[]
 if environment=="production" and site=="admin":
  for name in ("qa-sample-excel.html","qa-sample-excel.js","admin-dev.webmanifest"):
   p=output/name
   if p.is_file(): p.unlink();excluded.append(name)
 if environment=="development" and site=="admin":
  icon=output/"tennis-note-member-app/assets/brand/app-icon-512.png"
  target=output/"assets/brand/app-icon-512.png"
  if not icon.is_file(): raise ValueError("existing_member_512_icon_missing")
  shutil.copy2(icon,target)
 (output/"shared/tennisnote-r4-environment.js").write_bytes(body)
 headers=output/"_headers";h=headers.read_text(encoding="utf-8");rule="\n/shared/tennisnote-r4-environment.js\n  Cache-Control: no-store\n"
 if rule not in h: headers.write_text(h+rule,encoding="utf-8",newline="\n")
 return {"site":site,"environment":environment,"productIndexUnchanged":True,"environmentManifestSha256":hashlib.sha256(body).hexdigest(),"excludedTestTools":excluded}
def main():
 p=argparse.ArgumentParser();p.add_argument("--output",type=Path,required=True);p.add_argument("--site",choices=("member","admin"),required=True);p.add_argument("--environment",choices=("development","production"),required=True);p.add_argument("--receipt",type=Path);a=p.parse_args();r=overlay(a.output,a.site,a.environment)
 if a.receipt:a.receipt.write_text(json.dumps(r,indent=2),encoding="utf-8")
 print(json.dumps(r))
if __name__=="__main__": main()
