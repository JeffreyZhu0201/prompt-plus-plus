#!/bin/sh
# 首次初始化时创建应用账号（仅 promptpp 库 readWrite），由 mongo 官方镜像入口执行一次。
# PLAN §8.4：只在数据目录为空的首次启动运行；已有数据卷不会重跑。
set -eu

if [ -z "${MONGO_APP_PASSWORD:-}" ]; then
  echo "mongo-init: MONGO_APP_PASSWORD is required" >&2
  exit 1
fi

mongosh --quiet \
  --username "${MONGO_INITDB_ROOT_USERNAME:-root}" \
  --password "${MONGO_INITDB_ROOT_PASSWORD:?MONGO_INITDB_ROOT_PASSWORD is required}" \
  --authenticationDatabase admin \
  --eval "
    const target = db.getSiblingDB('promptpp');
    if (!target.getUser('app')) {
      target.createUser({
        user: 'app',
        pwd: '$MONGO_APP_PASSWORD',
        roles: [{ role: 'readWrite', db: 'promptpp' }]
      });
      print('mongo-init: created app user for promptpp');
    } else {
      print('mongo-init: app user already exists');
    }
  "
