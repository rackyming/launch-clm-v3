# 界面双模式零损上线说明

目标机器：`115.190.228.16`，目录：`/opt/launch-clm-v3`。

这次只改界面和两处可空配置，不改审批结论、K6 阅读门禁、会签互不可见和合同数据范围。数据库只新增可空列 `User.uiMode`。已有用户该列为空，打开页面时按「图形化强模式」处理。不要使用 `prisma db push --accept-data-loss`。

## 上线前

在发布机上先跑通：

```bash
npm test
npm run build
```

登录服务器后，先确认当前进程和数据库文件。默认连接是 `DATABASE_URL=file:./dev.db`，实际文件一般在 `/opt/launch-clm-v3/dev.db` 或 `/opt/launch-clm-v3/prisma/dev.db`，以 `.env` 为准。

```bash
ssh root@115.190.228.16
cd /opt/launch-clm-v3
grep DATABASE_URL .env
```

备份数据库和当前目录，备份完成前不要停服务：

```bash
stamp=$(date +%Y%m%d%H%M%S)
mkdir -p /opt/launch-clm-v3-backup/$stamp
cp -a /opt/launch-clm-v3/.env /opt/launch-clm-v3-backup/$stamp/env
# 把下一行的路径换成 .env 里 DATABASE_URL 指向的文件
cp -a /opt/launch-clm-v3/dev.db /opt/launch-clm-v3-backup/$stamp/dev.db
```

## 发布

在新目录里构建，避免覆盖正在运行的 `.next`：

```bash
cd /opt
rm -rf /opt/launch-clm-v3-next
git clone --branch <发布分支> --depth 1 <仓库地址> /opt/launch-clm-v3-next
cp /opt/launch-clm-v3/.env /opt/launch-clm-v3-next/.env
# 构建时让 Prisma 读到同一份库的路径；若 .env 使用相对路径，先按绝对路径核对文件仍在旧目录
cd /opt/launch-clm-v3-next
npm ci
npx prisma generate
npm run build
```

`User.uiMode` 是可空字段，`db push` 只会加列，不会清空合同、任务和阅读记录：

```bash
npx prisma db push
```

如果 Prisma 提示需要 `--accept-data-loss`，停下来核对 schema，不要加这个参数。

短暂停机，把新目录换上去，并指回原来的数据库文件：

```bash
# 按现场的进程管理方式停止，例如：
# systemctl stop launch-clm-v3
cd /opt
mv /opt/launch-clm-v3 /opt/launch-clm-v3-prev
mv /opt/launch-clm-v3-next /opt/launch-clm-v3
# 若数据库不在新目录内，确认 .env 的 DATABASE_URL 仍指向备份过的那个文件
cd /opt/launch-clm-v3
npm run start
# 或 systemctl start launch-clm-v3
```

SQLite 同一时间只由一个进程写入。不要让新旧两个 `next start` 同时打开同一个 `dev.db`。

## 验收

```bash
curl -fsS http://127.0.0.1:3000/m/01 | head
```

浏览器用一个从未保存过视图偏好的账号打开：

| 页面 | 期望 |
| --- | --- |
| `/m/01` | 右上角默认「图形化强模式」。能看到待办数、在途金额、高风险待裁决、阅读达标率，以及风险分布和金额档柱状图 |
| `/m/14` | 合同卡片含名称、相对方、金额、金额档、当前节点、红黄绿风险和经办人头像 |
| `/m/03` `/m/04` `/m/05` | 横向流程（窄屏变纵向）。当前节点高亮。已审、当前待审、未到达三种样式。会签意见在提交前显示「意见不可见」 |
| `/m/04` `/m/05` | 阅读未满 15 秒时，同意仍然不能写入 |
| `/m/21` | 部门角色可在 OA 同步 / 手工维护间切换。六组公共角色是头像池。矩阵里 ROLE-11、ROLE-12 的审、批为「锁定」 |
| 同一页切到「表格模式」 | 回到紧凑表格。刷新后仍是表格 |

用另一个浏览器打开同一账号：如果本机没有保存过偏好，会跟上账号里的 `uiMode`。本机 `localStorage` 键是 `yz.uiMode`，对应 Cookie `yz_ui_mode`。本机一旦选过，以本机为准。

抽查一个无权角色，例如经办人查看不属于自己的合同：列表和工作台都不应出现该合同的名称。ROLE-12 仍然看不到金额，页面显示「无金额权」。

## 回滚

```bash
# systemctl stop launch-clm-v3
cd /opt
rm -rf /opt/launch-clm-v3
mv /opt/launch-clm-v3-prev /opt/launch-clm-v3
# 只有在新进程已经写坏数据时，才用备份覆盖数据库：
# cp /opt/launch-clm-v3-backup/<stamp>/dev.db <DATABASE_URL 指向的文件>
# systemctl start launch-clm-v3
```

只回滚程序、不回滚数据库也是安全的。旧程序不读取 `uiMode`，多出来的空列不影响原有查询。
