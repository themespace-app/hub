#!/usr/bin/env bash
# The programs that go in a package. A Mac's are for both kinds of Mac.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(uname)" != Darwin ]; then
  exec cargo build --release --locked
fi
to=${CARGO_TARGET_DIR:-target}
kinds=(aarch64-apple-darwin x86_64-apple-darwin)
rustup target add "${kinds[@]}"
for kind in "${kinds[@]}"; do
  cargo build --release --locked --target "$kind"
done
mkdir -p "$to/release"
for program in themespace themespace-hub; do
  lipo -create -output "$to/release/$program" "$to/${kinds[0]}/release/$program" "$to/${kinds[1]}/release/$program"
done
