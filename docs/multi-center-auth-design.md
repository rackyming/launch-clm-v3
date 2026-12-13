# 登录多中心（Multi-Center Login & Isolation）

元征合同 AI 风控系统 V3.0 在原有 RBAC（`ROLE-01`–`ROLE-12`）和 ABAC（法人 × 角色 × 参与关系）之上，增加组织中心。用户必须从某个中心登录，会话绑定 `centerId`。列表、待办、台账、统计和详情默认只看见这个中心的数据。集团法务或高管要看别的中心，必须有未过期的 `CenterUserAccess`，并且切换中心会改写会话、留下审计。

`AUTH_MODE=demo` 保留原来的 `yz_user` 免密切换，只给本地演示和回归。默认以及 `AUTH_MODE=production` 走密码和会话，不再自动写入 `yz_user`。

多中心本身也是开关。`SystemConfig.multi_center_enabled` 缺省或为 `false` 时，系统按单中心运行：登录不需要中心，`/c/{code}/login` 重定向到 `/login`，会话和新合同归到默认中心，`LOGIN_DENIED_CENTER`、`CENTER_SWITCH_DENIED` 和跨中心合同 `403 ERR-SCOPE-001` 不生效。法人、角色、参与关系以及 ROLE-11 / ROLE-12 的审批和脱敏红线保持原样。设为 `true`，或用环境变量 `MULTI_CENTER_ENABLED=true` 覆盖后，恢复中心选择、独立入口、切换审计和数据隔离。默认中心 code 存在 `default_center_code`（环境变量 `DEFAULT_CENTER_CODE` 优先）。只有超级管理员和 ROLE-11 能改这两项，也只有他们能增删改中心。中心名单来自 `Center` 表，不再写死某个 code。

## 1. 运行时结构

```text
浏览器
  /login                         中心选择 + 邮箱密码
  /c/{code}/login                该中心的独立品牌入口
  /m/01 … /m/25                  登录后的业务页，查询带中心 WHERE
        │  Cookie: yz_session（HttpOnly; SameSite=Lax）
        ▼
middleware（Edge，不连数据库）
  production：没有会话 Cookie 的页面去 /login，API 返回 401
  demo：仍自动补 yz_user=user-li
        ▼
Route Handler（Node）
  用 Cookie 里的原始 token 做 SHA-256，查 Session
  校验未撤销、未过期、user.tokenVersion 一致、仍能进入该中心
        ▼
handleApi + AsyncLocalStorage(centerId, accessMode)
  业务引擎沿用原函数
  requireVisible / 列表查询在 Prisma WHERE 层套上中心范围
```

中心上下文不用改每一条业务函数的签名。API 在 `handleApi` 里写入 `AsyncLocalStorage`；页面渲染时 `activeCenterScope()` 再读 Cookie。测试进程（`NODE_ENV=test`）如果没有显式包进 `runWithCenter`，范围检查关闭，原有引擎测试保持原行为。

## 2. 数据模型

新增表（SQLite，字段均可空或有默认值，`prisma db push` 不删旧行）：

| 模型 | 作用 |
| --- | --- |
| `Center` | `code`、名称、`brandTitle` / `brandSubtitle`、是否启用。入口是 `/c/{code}/login` |
| `CenterOrgScope` | 中心绑定的法人主体或部门。一行一个主体或一个部门 |
| `CenterRoleMap` | 中心里某个 `ROLE-*` 的显示名和数据边界：`ASSIGNED` / `DEPARTMENT` / `ENTITY` / `CENTER` |
| `CenterUserAccess` | 跨中心授权。`scope` 为 `READ` 或 `SWITCH`，可设 `expiresAt` |
| `CenterAdminScope` | 中心管理员管辖的 `centerId`，以及可分配角色白名单 JSON |
| `Session` | 只存 token 的 SHA-256、`userId`、`centerId`、签发时的 `tokenVersion`、过期时间和 `revokedAt` |

`User` 增加 `passwordHash`、`passwordSalt`、`tokenVersion`、`failedLoginCount`、`lockedUntil`、`accountKind`（`USER` / `CENTER_ADMIN` / `SUPER_ADMIN`）、`homeCenterId`。`email` 改为唯一。

`Contract.centerId` 可空。新合同写入当前会话的中心。历史行没有 `centerId` 时，若法人或部门落在该中心的 `CenterOrgScope` 里，仍算这个中心的数据，避免旧库在回填完成前被误伤。一旦写上 `centerId`，就只属于那个中心。

普通 `npm run db:seed` 只确保一个 code 为 `default` 的中心，并写入 `multi_center_enabled=false`。`SEED_MULTI_CENTER=1` 时才额外准备下面这组演示夹具：

种子在显式多中心演示时预置的中心：

| code | 名称 | 组织范围 | 示例账号 |
| --- | --- | --- | --- |
| `hq` | 集团总部 | `le-yz` 深圳市元征科技股份有限公司 | `liwd@launch.com` 李卫东 |
| `south` | 华南分子公司 | `le-south` | `south.wang@launch.com` 王华南，`admin.south@launch.com` 陈启南 |
| `overseas` | 海外事业部 | `le-os` | `os.wang@launch.com` 王海外，`admin.os@launch.com` 林海 |

另外：`super@launch.com` 赵衡是 `SUPER_ADMIN`；`admin.hq@launch.com` 周启明是总部中心管理员。陈静 `chenj@launch.com` 对华南、海外是 `READ`。刘国柱 `liugz@launch.com` 对这两个中心是 `SWITCH`。演示密码一律是 `Demo#Center2026`。生产机器不要使用这组口令。

华南的 `ROLE-04` 数据边界被收成 `DEPARTMENT`，用来说明角色映射可以按中心收紧，不影响总部仍按原 ABAC 的法人范围。

## 3. 认证

密码使用 Node `crypto.scrypt`（N=16384, r=8, p=1, 64 字节），每用户独立盐。校验用 `timingSafeEqual`。用户不存在时仍对固定哑盐做一次 scrypt，避免用响应时间枚举账号。

登录 `POST /api/v3/auth/login`：

```json
{ "centerCode": "hq", "account": "liwd@launch.com", "password": "…" }
```

成功时 Set-Cookie：

```text
yz_session=<32 字节随机 hex>; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200
```

`NODE_ENV=production` 且 `COOKIE_SECURE` 不是 `0` 时附加 `Secure`。数据库只存 SHA-256，响应体不返回 token。

失败规则：

| 情况 | 结果 |
| --- | --- |
| 密码错误或用户停用 | `401 ERR-AUTH-003`，连续 5 次后 `lockedUntil = now + 15 分钟` |
| 锁定未到期 | `423 ERR-AUTH-006`，正确密码也不放行 |
| 中心不存在、停用，或不属于该中心且没有有效授权 | `403 ERR-SCOPE-001` |
| 改密、被停用 | `tokenVersion` 加 1，该用户全部会话立刻失效 |

归属判断：超级管理员可进任何启用中心；否则法人或部门落在 `CenterOrgScope`，或 `homeCenterId` 等于该中心，视为成员；再否则看 `CenterUserAccess.active` 且未过期。

`READ` 可以登录和查看，所有非 `auth/*` 的写请求返回 `403 ERR-SCOPE-001`（审计 `CENTER_READ_ONLY`）。`SWITCH` 进入后按原角色办理。成员与 `SWITCH` 在会话里都是可写模式。

切换 `POST /api/v3/auth/switch-center` `{ "centerCode": "south" }` 只更新这一条 `Session.centerId`，并写 `CENTER_SWITCH` 或 `CENTER_SWITCH_DENIED`。退出写 `revokedAt` 并清 Cookie。

`AUTH_MODE=demo` 时，`POST /api/v3/session/switch` 仍可改 `yz_user`，并清掉 `yz_center`，避免换人后还套着上一个中心。生产模式这个接口直接 `403`。

## 4. 数据隔离

强制中心开启时，合同范围是：

```text
centerId = 当前中心
OR（centerId 为空 AND 法人属于该中心）
OR（centerId 为空 AND 部门属于该中心）
```

套在这些查询的 Prisma `WHERE` 上，而不是先查出再在内存里丢掉：

- M-01 待办、在途、告警、本中心审计
- M-14 检索（`contracts/search` 与台账页）
- 统计看板使用的 `dashboardBundle`（合同、风险、形式化信号、告警、授信快照）
- 详情 `GET /api/v3/contracts/{id}` 和页面直链

合同存在但不在范围内：`403 ERR-SCOPE-001`，审计 `CENTER_SCOPE_DENIED`，响应和页面都不带合同名称或正文。合同 id 根本不存在：`404`。列表里不出现其他中心的行，因此列表路径不泄露“有这份合同”。

中心内仍走原来的 `accessLevel`。`centerWide` 只在已经套上中心 `WHERE` 之后生效，让跨中心授权用户按“当前中心里的这份数据”适用角色，而不是被他自己的法人主体卡死。`ROLE-12` 仍然默认脱敏。`CenterRoleMap.dataBoundary` 再收紧本中心成员，例如华南 `ROLE-04` 只看本部门。`READ` / `SWITCH` 授权不再套这层部门裁剪，否则集团法务的部门不在华南，授权就会失效。

## 5. 管理员分级

| 能力 | `SUPER_ADMIN` | `CENTER_ADMIN` | 普通用户 |
| --- | --- | --- | --- |
| 进入中心 | 全部启用中心 | 自己的 `CenterAdminScope` 所在中心，外加成员身份 | 成员或有效授权 |
| 看本中心用户 | 含超管 | 看不到超管，也看不到其他中心用户 | 工作台范围内的同事列表 |
| 建用户、改角色、停用、重置密码 | 当前会话中心，角色不限 `ROLE-01`–`ROLE-12` | 仅本中心成员，角色必须在白名单，不能动超管和其他中心管理员 | 拒绝 |
| 跨中心授权 | 只能授给当前中心 | 同左，不能授给别的中心，不能改超管 | 拒绝 |

停用和重置密码都会把目标用户的 `tokenVersion` 加 1 并撤销其会话。越权写 `CENTER_ADMIN_DENIED`。

M-21 在原组织表上增加当前中心、角色映射、用户停用、建用户、改角色、重置密码和授权列表。生产顶栏显示中心名称；有两个及以上可进入中心时出现切换器，并提供退出。演示模式仍保留角色下拉。

## 6. API

除登录、中心品牌和健康检查外，生产请求都要带 `yz_session`。

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/v3/health` | 存活检查，公开 |
| GET | `/api/v3/auth/centers` | 启用中心的 code、名称、品牌文案 |
| GET | `/api/v3/auth/centers/{code}` | 单个中心品牌 |
| POST | `/api/v3/auth/login` | 登录并写 Cookie |
| POST | `/api/v3/auth/logout` | 撤销当前会话 |
| POST | `/api/v3/auth/switch-center` | 切换会话中心 |
| POST | `/api/v3/auth/password` | 修改自己的密码，全部会话失效 |
| GET | `/api/v3/auth/session` | 当前用户、中心、可进入中心 |
| GET | `/api/v3/contracts/{id}` | 详情；越中心 `403 ERR-SCOPE-001` |
| GET/POST | `/api/v3/admin/center/users` | 本中心用户列表 / 创建 |
| POST | `/api/v3/admin/center/users/role` | `{ userId, roleCode }` |
| POST | `/api/v3/admin/center/users/status` | `{ userId, active }` |
| POST | `/api/v3/admin/center/users/password` | `{ userId, password }` |
| GET/POST | `/api/v3/admin/center/access` | 授权列表 / `{ email, scope, reason }` |
| POST | `/api/v3/admin/center/access/revoke` | `{ accessId }` |
| GET/POST | `/api/v3/admin/system-config` | 读或改 `multiCenterEnabled`、`defaultCenterCode`。仅超级管理员或 ROLE-11 |
| GET/POST | `/api/v3/admin/centers` | 中心目录 / 新增 `{ code, name, brandTitle, brandSubtitle }` |
| POST | `/api/v3/admin/centers/update` | 改名称、code、品牌文案、启用停用。默认中心不可停用 |
| POST | `/api/v3/admin/centers/delete` | 无合同、用户、会话、授权时删除；否则停用。默认中心拒绝 |

钉钉决策卡回调 `POST /api/v3/dingtalk/callback` 和 `POST /api/v3/dingtalk/{cardId}/heartbeat`，以及 `/mobile/dingtalk/...`，仍按卡片 id 作为能力链接，不走中心会话。这是 K4 原设计，避免把 30 秒决策卡拦在登录页外面。卡片 id 应保持不可猜测；它不是跨中心列表的入口。

## 7. 安全红线

- 生产禁止 `AUTH_MODE=demo`，禁止把 `Demo#Center2026` 留在公网。
- Cookie 必须 `HttpOnly` + `SameSite=Lax`；TLS 终结在 Nginx 时保持 `COOKIE_SECURE=1`，Node 只监听 `127.0.0.1`。
- 不把原始 session token、密码哈希、盐写入日志或 API。
- 中心过滤做在查询条件里。直链越权返回 403 并审计，不返回合同名称。
- 中心管理员不能操作系统管理员、不能操作系统外中心、不能分配白名单以外的角色。
- 改密、停用必须抬升 `tokenVersion`，不能只删当前浏览器的 Cookie。
- 锁定按账号计，不按中心计，避免换中心绕过 5 次失败。
- `prisma/seed.ts` 会清空库，只能用于空的演示库。生产只用 `prisma/backfill-centers.ts`。

## 8. 测试

`src/server/password.test.ts` 覆盖 scrypt 校验和独立盐。`src/server/auth.test.ts` 覆盖：默认生产模式、本中心登录、跨中心拒绝并审计、5 次失败锁定 15 分钟、列表与待办不出现另一中心的合同、直链 403、`READ` 可看不可写、中心管理员越权拦截、白名单内建用户、改密后旧 token 失效。`src/domain/domain.test.ts` 覆盖角色边界和 `centerWide` 不放宽 `ROLE-12`。

原审批引擎集成测试不设置中心上下文，继续走未强制隔离的路径。

```bash
npm test
npm run build
```

## 9. 部署到 115.190.228.16

目标机器：Ubuntu 24.04，目录 `/opt/launch-clm-v3`，进程 `launch-clm-v3.service`，数据库为该目录下的 SQLite，前面是 Nginx HTTPS 反向代理。下面假设发布包已经在这台机器上，操作者具备 `sudo`。不要在生产执行 `npm run db:seed` 或 `prisma db seed`。

### 9.1 一次性准备

```bash
sudo apt-get update
sudo apt-get install -y nginx sqlite3
# Node.js 22。若系统源没有，用 NodeSource 或已有的 nvm，保证 `node -v` 为 v22。
sudo useradd --system --create-home --home-dir /opt/launch-clm-v3 --shell /usr/sbin/nologin launch || true
sudo mkdir -p /opt/launch-clm-v3/data /etc/nginx/ssl
sudo chown -R launch:launch /opt/launch-clm-v3
```

证书可以是已签发的 PEM（`/etc/nginx/ssl/launch-clm.crt` 与 `.key`）。如果暂时只有 IP、没有域名，用内部 CA 或短期自签证书，并把浏览器信任做进运维说明。有域名且解析到 `115.190.228.16` 时，用 certbot 签正式证书，再把下面 Nginx 配置里的证书路径改成 certbot 的路径。

### 9.2 发布与零数据丢失迁移

在维护窗口执行。先停服务，避免 SQLite WAL 还在写。

```bash
sudo systemctl stop launch-clm-v3 || true
cd /opt/launch-clm-v3
ts=$(date +%Y%m%d%H%M%S)
sudo -u launch mkdir -p /opt/launch-clm-v3/data/backup
if [ -f /opt/launch-clm-v3/data/prod.db ]; then
  sudo -u launch sqlite3 /opt/launch-clm-v3/data/prod.db ".backup '/opt/launch-clm-v3/data/backup/prod-$ts.db'"
fi
```

`.backup` 会得到一份一致的库。同时把当时的代码目录打一份包，回滚时连同数据库一起退：

```bash
sudo tar -C /opt -czf /opt/launch-clm-v3/data/backup/app-$ts.tgz \
  --exclude=launch-clm-v3/node_modules \
  --exclude=launch-clm-v3/.next \
  --exclude=launch-clm-v3/data \
  launch-clm-v3
```

同步新代码（示例用发布机上的 git）：

```bash
sudo -u launch git fetch origin
sudo -u launch git checkout <发布标签或提交>
sudo -u launch npm ci
sudo -u launch npm run build
```

环境文件 `/opt/launch-clm-v3/.env`（权限 `600`，属主 `launch`）：

```bash
DATABASE_URL="file:/opt/launch-clm-v3/data/prod.db"
AUTH_MODE=production
NODE_ENV=production
COOKIE_SECURE=1
```

结构升级只加表和带默认值的列，不删除合同、用户和审计：

```bash
sudo -u launch npx prisma db push
```

第一次给已有用户补中心和空密码。`BOOTSTRAP_PASSWORD` 只在这一次传入，至少 8 位，用完即从 shell history 和环境里去掉。脚本不会覆盖已经有哈希的密码，也不会创建华南/海外或其他示例中心。库里还没有中心时才创建 code 为 `default` 的默认中心；已经有中心时沿用配置的 `default_center_code`，没有这项配置就沿用最早的那个中心。尚未绑定的法人归到这个默认中心。`centerId` 为空的合同按法人/部门回填，并写上 `homeCenterId`。`multi_center_enabled` 只在缺记录时写成 `false`，已有的 `true` 不会被改掉。升级后若要恢复多中心隔离，由超级管理员或 ROLE-11 在 M-21 打开开关。

```bash
sudo -u launch env BOOTSTRAP_PASSWORD='替换成一次性初始口令' npm run db:backfill-centers
unset BOOTSTRAP_PASSWORD
```

回填输出里的 `usersWithoutPassword` 必须是 0，否则这些账号无法登录。上线后立刻用各中心管理员在 M-21 重置密码，或让用户走修改密码接口。不要把 `Demo#Center2026` 写进这台机器。

若邮箱有重复，`db push` 会在加上 `User.email` 唯一约束时失败。先查：

```bash
sudo -u launch sqlite3 /opt/launch-clm-v3/data/prod.db \
  "SELECT email, COUNT(*) c FROM User GROUP BY email HAVING c > 1;"
```

有结果就先合并账号，再重新 `db push`。此时数据库文件还在，失败不会清空业务表；仍以第 9.2 节的备份为准。

### 9.3 systemd

`/etc/systemd/system/launch-clm-v3.service`：

```ini
[Unit]
Description=元征合同风控 V3
After=network.target

[Service]
Type=simple
User=launch
Group=launch
WorkingDirectory=/opt/launch-clm-v3
Environment=NODE_ENV=production
Environment=AUTH_MODE=production
Environment=COOKIE_SECURE=1
Environment=DATABASE_URL=file:/opt/launch-clm-v3/data/prod.db
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000
Restart=on-failure
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

`ExecStart` 里的 node 路径用 `command -v node` 的实际路径。然后：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now launch-clm-v3
sudo systemctl status launch-clm-v3 --no-pager
curl -fsS http://127.0.0.1:3000/api/v3/health
```

健康检查应返回 `{"ok":true,...}`。未带 Cookie 访问 `/api/v3/me` 应是 401。

### 9.4 Nginx

`/etc/nginx/sites-available/launch-clm-v3`：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name 115.190.228.16;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name 115.190.228.16;

    ssl_certificate     /etc/nginx/ssl/launch-clm.crt;
    ssl_certificate_key /etc/nginx/ssl/launch-clm.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    client_max_body_size 32m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/launch-clm-v3 /etc/nginx/sites-enabled/launch-clm-v3
sudo nginx -t && sudo systemctl reload nginx
curl -kfsS https://115.190.228.16/api/v3/health
```

防火墙只开放 80/443。3000 不要对公网监听。登录页是 `https://115.190.228.16/login`，总部入口是 `https://115.190.228.16/c/hq/login`。

### 9.5 上线核对

1. 总部账号只能在 `/c/hq/login` 登录；用华南账号登录总部应得到 `ERR-SCOPE-001`。
2. 连续 5 次错误密码后，正确密码也要等到 15 分钟，返回 `ERR-AUTH-006`。
3. 登录总部后，M-01 和 M-14 不出现 `centerId` 属于华南或海外的合同。把华南合同 id 拼到 `/m/03?id=` 或 `GET /api/v3/contracts/{id}`，应是 403，且 `AuditEvent.action = CENTER_SCOPE_DENIED`。
4. 有 `READ` 授权的集团法务可以切到华南并打开合同，提交类 POST 被拒绝。
5. 华南中心管理员在 M-21 看不到超管，不能停用总部用户，不能把角色改成白名单以外的 `ROLE-12`。
6. 用户改密后，旧浏览器需要重新登录。

### 9.6 回滚

```bash
sudo systemctl stop launch-clm-v3
sudo -u launch cp /opt/launch-clm-v3/data/prod.db /opt/launch-clm-v3/data/prod.db.failed
sudo -u launch cp /opt/launch-clm-v3/data/backup/prod-$ts.db /opt/launch-clm-v3/data/prod.db
sudo tar -C /opt -xzf /opt/launch-clm-v3/data/backup/app-$ts.tgz
sudo -u launch npm ci
sudo -u launch npm run build
sudo systemctl start launch-clm-v3
curl -fsS http://127.0.0.1:3000/api/v3/health
```

回滚用的是停机时的 `.backup` 副本，停机之后的新登录和新合同会回到备份点。不要在回滚后再跑一次 `db push` 到旧代码上。若只是应用启动失败、数据库已经升级成功，优先修应用；新代码能读升级后的库，旧代码不认识新表时不要强行让旧进程打开新库。

确认新版本稳定之前，保留 `data/backup/prod-$ts.db` 和 `app-$ts.tgz`。
