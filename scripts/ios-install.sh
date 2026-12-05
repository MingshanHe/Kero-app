#!/usr/bin/env bash
# Build Kero for iPhone on this Mac and install it on your iPhone.
# Works with a free Apple ID (the install then lasts 7 days; run this again to renew).
#
#   ./scripts/ios-install.sh              build and install (pick your iPhone when asked)
#   KERO_NO_WIDGET=1 ./scripts/ios-install.sh   without the home-screen widget
#                                               (if your Apple ID can't use App Groups)
#
# See docs/IOS.md.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
APPLE="$ROOT/src-tauri/gen/apple"

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }
die() {
  printf '\n\033[1;31m%s\033[0m\n' "$*"
  exit 1
}

say "检查工具 / Checking tools"
[ "$(uname)" = "Darwin" ] || die "只能在 Mac 上运行 / This script needs a Mac."
if ! xcodebuild -version >/dev/null 2>&1; then
  die "请先从 App Store 安装 Xcode 并打开一次。/ Install Xcode from the App Store and open it once."
fi
if xcode-select -p | grep -q CommandLineTools; then
  die "Xcode 没有被选中。运行：sudo xcode-select -s /Applications/Xcode.app
Xcode isn't selected. Run: sudo xcode-select -s /Applications/Xcode.app"
fi
if ! command -v brew >/dev/null; then
  die "请先安装 Homebrew（https://brew.sh），再运行一次。/ Install Homebrew (https://brew.sh) and run this again."
fi
command -v xcodegen >/dev/null || brew install xcodegen
command -v node >/dev/null || brew install node
if ! command -v rustup >/dev/null; then
  say "安装 Rust / Installing Rust"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi
rustup target add aarch64-apple-ios aarch64-apple-ios-sim >/dev/null

say "安装依赖 / Installing packages"
npm install --no-fund --no-audit

say "查找你的开发者团队 / Finding your development team"
TEAM="${APPLE_DEVELOPMENT_TEAM:-}"
if [ -z "$TEAM" ]; then
  TEAM=$(security find-certificate -a -c "Apple Development" -p 2>/dev/null |
    openssl x509 -noout -subject 2>/dev/null |
    sed -n 's/.*OU *= *\([A-Z0-9]\{10\}\).*/\1/p' | head -1 || true)
fi
if [ -z "$TEAM" ]; then
  die "没有找到 Apple Development 证书。
  1. 打开 Xcode → Settings（设置）→ Accounts（帐户），点 + 用你的 Apple ID 登录；
  2. 选中 \"(Personal Team)\"，点 Manage Certificates… → + → Apple Development；
  3. 再运行一次这个脚本。

No Apple Development certificate found.
  1. Open Xcode → Settings → Accounts, click + and sign in with your Apple ID;
  2. select \"(Personal Team)\", click Manage Certificates… → + → Apple Development;
  3. run this script again."
fi
export APPLE_DEVELOPMENT_TEAM="$TEAM"
echo "Team: $TEAM"

# Public value: the beta license server (same as the desktop beta).
export KERO_BETA_URL="${KERO_BETA_URL:-https://kero-beta.hemingshan1999.workers.dev}"

say "生成 Xcode 工程 / Generating the Xcode project"
cd "$APPLE"
mkdir -p Externals assets
if [ -n "${KERO_NO_WIDGET:-}" ]; then
  warn "不包含小组件 / Without the widget"
  sed '/# widget-begin/,/# widget-end/d' project.yml >project.nowidget.yml
  cat >kero_iOS/kero_iOS.entitlements <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict/>
</plist>
PLIST
  xcodegen generate --spec project.nowidget.yml
  rm -f project.nowidget.yml
else
  git -C "$ROOT" checkout -- src-tauri/gen/apple/kero_iOS/kero_iOS.entitlements 2>/dev/null || true
  xcodegen generate
fi
cd "$ROOT"

say "编译并安装到 iPhone（第一次要 10 分钟左右）/ Building and installing (about 10 min the first time)"
echo "请用数据线连接 iPhone（或在同一 Wi-Fi 下），解锁并信任这台 Mac。"
echo "Connect your iPhone (cable, or the same Wi-Fi), unlock it and trust this Mac."
# KERO_* build values (a built-in Google or GitHub client, if you set one) reach cargo through a file.
bash "$(dirname "$0")/ios-build-env.sh"
if ! npx tauri ios run --release; then
  warn "
安装失败时常见的原因 / Common causes:
  • 手机上弹出「不受信任的开发者」：设置 → 通用 → VPN 与设备管理 → 信任你的 Apple ID，再打开 Kero。
    \"Untrusted Developer\": Settings → General → VPN & Device Management → trust your Apple ID.
  • 提示 App Groups 不可用：用 KERO_NO_WIDGET=1 ./scripts/ios-install.sh 安装不带小组件的版本。
    App Groups not allowed for your team: run KERO_NO_WIDGET=1 ./scripts/ios-install.sh
  • 免费 Apple ID 每 7 天最多注册 10 个 App ID；等几天或删掉旧的测试 App。
    A free Apple ID can register at most 10 App IDs per 7 days."
  exit 1
fi

say "完成！/ Done!"
echo "用免费 Apple ID 安装的 App 7 天后会打不开，到时再运行一次这个脚本即可（数据不会丢）。"
echo "With a free Apple ID the app stops opening after 7 days; run this script again then (your data stays)."
