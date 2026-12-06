#!/usr/bin/env bash
# 构建可独立运行的 fat jar（需要 JDK 17+ / Maven 3.8+）。
set -euo pipefail
cd "$(dirname "$0")"
mvn -q -DskipTests package
mkdir -p dist
cp target/history-tool.jar dist/history-tool.jar
echo "built dist/history-tool.jar"
