#!/usr/bin/env bash
# install-tools-linux.sh — arm a Linux/WSL2 workstation with the T3MP3ST arsenal.
#
# Linux counterpart to install-tools.sh (macOS/Homebrew). Uses apt, pipx, npm,
# and pre-built GitHub release binaries. Idempotent: skips anything already on PATH.
#
# Usage:
#   scripts/install-tools-linux.sh              # default: recon + web + secrets
#   scripts/install-tools-linux.sh --web        # recon + web pressure tools only
#   scripts/install-tools-linux.sh --min        # minimum useful workstation
#   scripts/install-tools-linux.sh --all        # everything
#   scripts/install-tools-linux.sh --list       # dry-run: show what WOULD be installed
#   scripts/install-tools-linux.sh --recon|--crypto|--re|--cloud|--ai|--contract|--secrets
#
set -uo pipefail

GROUP="default"; LIST=""
for a in "$@"; do case "$a" in
  --web) GROUP="web";; --min) GROUP="min";; --all) GROUP="all";;
  --recon) GROUP="recon";; --web-only) GROUP="webonly";;
  --crypto) GROUP="crypto";; --re) GROUP="re";; --cloud) GROUP="cloud";;
  --ai) GROUP="ai";; --contract) GROUP="contract";; --secrets) GROUP="secrets";;
  --list|-n) LIST=1;;
  -h|--help) sed -n '2,14p' "$0"; exit 0;;
  *) echo "unknown flag: $a (try --help)"; exit 2;;
esac; done

have(){ command -v "$1" >/dev/null 2>&1; }
ARCH=$(uname -m)
case "$ARCH" in x86_64) GOARCH=amd64;; aarch64) GOARCH=arm64;; *) GOARCH=amd64;; esac

HAS_SUDO=false
sudo -n true 2>/dev/null && HAS_SUDO=true

# --- Install helpers ---

need_apt(){
  local bin="$1" pkg="$2"
  if have "$bin"; then echo "  ✓ $bin"; return 0; fi
  if [ -n "$LIST" ]; then echo "  + $bin  ←  sudo apt install $pkg"; return 0; fi
  if ! $HAS_SUDO; then echo "  ⚠ $bin: needs sudo (apt install $pkg)"; return 1; fi
  echo "  → $bin : sudo apt install -y $pkg"
  sudo apt-get install -y -qq "$pkg" && echo "    ok" || echo "    FAIL"
}

need_pipx(){
  local bin="$1" pkg="$2"
  if have "$bin"; then echo "  ✓ $bin"; return 0; fi
  if [ -n "$LIST" ]; then echo "  + $bin  ←  pipx install $pkg"; return 0; fi
  if ! have pipx; then
    echo "  → installing pipx first"
    pip3 install --user --break-system-packages pipx 2>/dev/null || pip3 install --user pipx 2>/dev/null
    export PATH="$HOME/.local/bin:$PATH"
  fi
  echo "  → $bin : pipx install $pkg"
  pipx install "$pkg" && echo "    ok" || echo "    FAIL ($bin)"
}

need_npm(){
  local bin="$1" pkg="$2"
  if have "$bin"; then echo "  ✓ $bin"; return 0; fi
  if [ -n "$LIST" ]; then echo "  + $bin  ←  npm install -g $pkg"; return 0; fi
  echo "  → $bin : npm install -g $pkg"
  npm install -g "$pkg" && echo "    ok" || echo "    FAIL ($bin)"
}

# Download a pre-built Go binary from GitHub releases (zip format)
need_gh_zip(){
  local bin="$1" repo="$2" pattern="$3"
  if have "$bin"; then echo "  ✓ $bin"; return 0; fi
  if [ -n "$LIST" ]; then echo "  + $bin  ←  github.com/$repo (binary)"; return 0; fi
  echo "  → $bin : downloading from github.com/$repo"
  local url
  url=$(curl -sL "https://api.github.com/repos/$repo/releases/latest" | \
    python3 -c "import json,sys;d=json.load(sys.stdin);[print(a['browser_download_url']) for a in d.get('assets',[]) if '$pattern' in a['name'].lower() and a['name'].endswith('.zip')]" 2>/dev/null | head -1)
  if [ -z "$url" ]; then echo "    FAIL (no matching release asset)"; return 1; fi
  curl -sL "$url" -o "/tmp/$bin.zip"
  python3 -c "
import zipfile,sys,os
z=zipfile.ZipFile(sys.argv[1])
for n in z.namelist():
  if os.path.basename(n)==sys.argv[2]:
    d=z.read(n); p=os.path.expanduser('~/bin/'+sys.argv[2])
    open(p,'wb').write(d); os.chmod(p,0o755); print('    ok: '+p); sys.exit(0)
print('    FAIL (binary not in zip: '+str(z.namelist())[:200]+')')
" "/tmp/$bin.zip" "$bin"
  rm -f "/tmp/$bin.zip"
}

# Download a pre-built binary from GitHub releases (tar.gz format)
need_gh_tar(){
  local bin="$1" repo="$2" pattern="$3"
  if have "$bin"; then echo "  ✓ $bin"; return 0; fi
  if [ -n "$LIST" ]; then echo "  + $bin  ←  github.com/$repo (binary)"; return 0; fi
  echo "  → $bin : downloading from github.com/$repo"
  local url
  url=$(curl -sL "https://api.github.com/repos/$repo/releases/latest" | \
    python3 -c "import json,sys;d=json.load(sys.stdin);[print(a['browser_download_url']) for a in d.get('assets',[]) if '$pattern' in a['name'].lower() and a['name'].endswith('.tar.gz')]" 2>/dev/null | head -1)
  if [ -z "$url" ]; then echo "    FAIL (no matching release asset)"; return 1; fi
  curl -sL "$url" -o "/tmp/$bin.tar.gz"
  tar xzf "/tmp/$bin.tar.gz" -C /tmp/ 2>/dev/null
  if [ -f "/tmp/$bin" ]; then
    mkdir -p ~/bin && mv "/tmp/$bin" ~/bin/ && chmod +x ~/bin/$bin && echo "    ok"
  else
    echo "    FAIL (binary not in tar)"
  fi
  rm -f "/tmp/$bin.tar.gz"
}

export PATH="$HOME/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$PATH"
mkdir -p ~/bin

# --- Tool groups ---

recon(){    echo "── 🔍 recon/osint ──"
  have nmap     && echo "  ✓ nmap" || need_apt nmap nmap
  need_gh_zip httpx       projectdiscovery/httpx       "linux_$GOARCH"
  need_gh_zip naabu       projectdiscovery/naabu       "linux_$GOARCH"
  need_gh_zip katana      projectdiscovery/katana      "linux_$GOARCH"
  need_gh_zip subfinder   projectdiscovery/subfinder   "linux_$GOARCH"
  need_gh_zip nuclei      projectdiscovery/nuclei      "linux_$GOARCH"
  need_gh_zip dnsx        projectdiscovery/dnsx        "linux_$GOARCH"
  need_apt whois whois
  need_apt dig dnsutils
}

web(){      echo "── 🕸️ web exploitation ──"
  need_gh_tar ffuf        ffuf/ffuf                    "linux_$GOARCH"
  need_gh_tar gobuster    OJ/gobuster                  "linux_x86_64"
  need_gh_tar dalfox      hahwul/dalfox                "linux_$GOARCH"
  need_pipx sqlmap sqlmap
  need_apt nikto nikto
}

secrets(){  echo "── 🔑 secrets/supply-chain ──"
  need_pipx semgrep semgrep
  need_gh_tar gitleaks    gitleaks/gitleaks             "linux_x64"
  need_gh_tar trufflehog  trufflesecurity/trufflehog    "linux_$GOARCH"
  need_pipx checkov checkov
}

crypto(){   echo "── 🔐 crypto ──"
  need_apt john john
  need_apt hashcat hashcat
}

re(){       echo "── ⚙️ reverse/mobile/fuzz ──"
  need_apt radare2 radare2
  need_apt binwalk binwalk
  need_apt exiftool libimage-exiftool-perl
  need_apt yara yara
  need_apt apktool apktool
}

cloud(){    echo "── ☁️ cloud/iac ──"
  need_pipx checkov checkov
  need_pipx prowler prowler
}

ai(){       echo "── 🤖 ai red-team ──"
  need_pipx garak garak
  need_npm promptfoo promptfoo
}

contract(){ echo "── 📜 smart-contract ──"
  need_pipx slither slither-analyzer
  need_pipx myth mythril
  need_npm solhint solhint
}

minimum(){  echo "── ⭐ minimum useful workstation ──"
  have nmap && echo "  ✓ nmap" || need_apt nmap nmap
  need_gh_tar ffuf ffuf/ffuf "linux_$GOARCH"
  need_gh_zip nuclei projectdiscovery/nuclei "linux_$GOARCH"
  need_pipx semgrep semgrep
  need_gh_tar gitleaks gitleaks/gitleaks "linux_x86_64"
  need_pipx checkov checkov
  need_npm promptfoo promptfoo
}

echo "T3MP3ST arsenal installer (Linux) — group: $GROUP${LIST:+ (dry-run)}"
case "$GROUP" in
  default)  recon; web; secrets;;
  web)      recon; web;;
  webonly)  web;;
  min)      minimum;;
  recon)    recon;;  secrets) secrets;;  crypto) crypto;;
  re)       re;;     cloud)   cloud;;    ai)     ai;;  contract) contract;;
  all)      recon; web; secrets; crypto; re; cloud; ai; contract;;
esac

echo
echo "Done. Verify readiness with:  npm run arsenal:doctor"
