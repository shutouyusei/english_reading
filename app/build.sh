#!/bin/sh
# Builds the release binary of the app.
set -e
cd "$(dirname "$0")/.."

cargo build --release --manifest-path app/Cargo.toml

BIN="app/target/release/app_shell"
echo "Build finished: $BIN"
echo "Run: TOEFL_REPO_ROOT=\"\$(pwd)\" \"$BIN\""
