#!/usr/bin/env bash
# 启动历史采集与查询服务。
#   ./run.sh
#   JX3_HISTORY_CONFIG=/etc/jx3-history/config.json ./run.sh
set -euo pipefail
cd "$(dirname "$0")"
JAR="${JX3_HISTORY_JAR:-dist/history-tool.jar}"
if [ ! -f "$JAR" ]; then
  JAR="target/history-tool.jar"
fi
if [ ! -f "$JAR" ]; then
  echo "找不到 history-tool.jar，先执行 ./build.sh，或把 dist/history-tool.jar 放到本目录" >&2
  exit 1
fi
exec java ${JAVA_OPTS:-} -jar "$JAR" --config "${JX3_HISTORY_CONFIG:-config.json}" "$@"
