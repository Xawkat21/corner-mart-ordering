# 街角便利店 · 轻量全栈点单与门店管理系统

<p align="left">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D24.0-339933?logo=node.js&logoColor=white" alt="Node.js >= 24">
  <img src="https://img.shields.io/badge/Database-node%3Asqlite-003B57?logo=sqlite&logoColor=white" alt="Built-in SQLite">
  <img src="https://img.shields.io/badge/Dependencies-0%20npm%20packages-brightgreen" alt="Zero Dependencies">
  <a href="https://github.com/Xawkat21/corner-mart-ordering/actions/workflows/ci.yml"><img src="https://github.com/Xawkat21/corner-mart-ordering/actions/workflows/ci.yml/badge.svg?branch=main" alt="main 分支 CI 状态"></a>
  <img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="MIT License">
</p>

一个**零外部 npm 依赖**、开箱即用的超市/便利店自助点单与商家后台管理系统。后端完全基于 Node.js 24 原生内置模块（`node:http`、`node:sqlite`、`node:crypto`、`node:vm`、`node:test`）构建，前端包含顾客自助点单页、微信小程序视图源码与店主管理端，覆盖**近 1400 款标准零售商品目录、散称果蔬按克计价、并发下单幂等防重、乐观锁改价拦截、店主安全鉴权与 SQLite 在线热备份**。

> 默认仅本机运行。可选开启局域网顾客点单，店主管理始终限本机。尚未接入真实支付，退款仅作账务登记。

---

## 核心工程亮点

- **零依赖原生 SQLite 事务存储（`store.cjs`）**：基于 `node:sqlite` 实现 6 张关系表（含外键约束、`CHECK` 值域校验与索引），所有写操作包裹在 `BEGIN IMMEDIATE` 事务中，异常自动回滚；支持从早期 JSON 数据自动无缝迁移。
- **高一致性下单幂等与乐观锁控制（`shop.cjs`）**：
  - **防重复提交**：结账请求携带客户端生成的 UUID 幂等键（`key`），相同明细并发重试返回同一单号，篡改明细复用同一键直接以 `409 Conflict` 拒绝。
  - **防改价/下架脏读**：商品状态采用 SHA-256 版本摘要（`version`）做乐观并发控制；顾客提交订单时二次核对实时单价、散称克重与上架状态，发生变动自动拦截提醒。
  - **订单历史快照**：订单明细表独立快照下单时刻的商品名称、规格、单价（分）与每份克重，后续商品调价不影响历史账单对账。
- **安全鉴权与防暴力破解（`auth.cjs`）**：店主密码采用 `crypto.scryptSync` + 16 字节随机盐哈希存储，`crypto.timingSafeEqual` 恒定时间比对防御时序攻击；会话采用 `HttpOnly; SameSite=Strict` Cookie，校验同源 `Origin` 防御 CSRF，连续 5 次密码错误自动触发 `429` 限流冷却。
- **双端同源虚拟列表算法（`miniapp/order.js` & `点单预览.html`）**：小程序端与 Web 顾客端共享同一套商品清洗聚合（多条码合并展示、食品二级分组）与二分查找虚拟滚动窗口算法，千级商品列表保持流畅渲染，并由 `validate-catalog.cjs` 自动校验两端一致性。
- **不停机在线热备份与校验恢复（`backup.cjs`）**：利用 SQLite `VACUUM INTO` 实现运行期一致性热备，备份前后自动执行 `PRAGMA integrity_check`、`foreign_key_check` 与 `user_version` 校验，支持隔离目录恢复预检。
- **完整自动化集成测试（`test.cjs`）**：基于 `node:test` 在隔离临时目录与随机端口上覆盖权限越权拦截、旧数据迁移、并发重复结账、改价冲突、分次退款上限、JPEG 二进制魔数（`0xFFD8`/`0xFFD9`）校验及备份恢复闭环。

---

## 系统架构与数据模型

### 模块架构图

<p align="center">
  <img src="./docs/architecture.svg" alt="系统模块架构图" width="100%">
</p>

### 数据库 ER 图

<p align="center">
  <img src="./docs/er-diagram.svg" alt="数据库 ER 图" width="100%">
</p>

> 金额字段（`cents`、`total`、`refunded`、`amount`）统一以**整分**存储，彻底规避浮点数精度误差；时间戳统一为毫秒级整数。

---

## 目录结构

```text
corner-mart-ordering/
├── .github/workflows/
│   └── ci.yml                 # GitHub Actions：每次推送自动校验商品目录并运行集成测试
├── docs/                      # 系统架构图与数据库 ER 矢量图 (SVG)
│   ├── architecture.svg
│   └── er-diagram.svg
├── miniapp/                   # 微信小程序视图与核心点单聚合/虚拟列表逻辑
│   ├── catalog.js             # 清洗后的标准中文零售商品目录（约 1400 款）
│   ├── order.js               # 商品去重聚合、二级分类与二分查找虚拟滚动逻辑
│   ├── order.wxml             # 小程序点单页模板
│   └── order.wxss             # 小程序点单页样式
├── shop.cjs                   # HTTP 服务主入口、REST API 路由与参数校验
├── store.cjs                  # SQLite 建表、JSON 旧数据迁移与事务封装
├── auth.cjs                   # 店主密码初始化、scrypt 鉴权、会话管理与限流
├── backup.cjs                 # 在线热备份（VACUUM INTO）与隔离恢复校验工具
├── demo.cjs                   # 一键生成 16 款极简演示副本（独立端口 8788）
├── 点单预览.html               # 顾客自助点单 Web 端（内联同源逻辑）
├── 顾客同步.js                 # 顾客端增量轮询同步与结账幂等提交脚本
├── 登录.html                   # 店主首次初始化密码与登录页
├── 老板端.html                 # 店主管理后台（商品改价/新增/散称克重/上传图片）
├── 订单管理.js                 # 实时接单轮询、语音播报、退款登记与今日净额统计
├── 来单提示.mp3                # 新订单到达提示音
├── validate-catalog.cjs       # 目录条码唯一性、分类规则与双端代码同源断言检查
├── test.cjs                   # node:test 全链路自动化集成测试套件
├── 启动店铺.cmd / 果蔬散称.cmd   # Windows 一键启动快捷脚本
└── package.json
```

---

## 快速开始

### 环境要求
- **Node.js `>= 24.0.0`**（使用内置 `node:sqlite` 与 `node:test`，无需 `npm install` 安装任何第三方包）

### 1. 启动服务

```bash
git clone https://github.com/Xawkat21/corner-mart-ordering.git
cd corner-mart-ordering
npm start
```
*(Windows 用户也可直接双击 `启动店铺.cmd` 启动，或双击 `果蔬散称.cmd` 直达散称管理面板。)*

- **顾客自助点单入口**：`http://127.0.0.1:8787/`
- **店主管理后台入口**：`http://127.0.0.1:8787/admin`（首次访问需设置 10~128 位店主密码）
- **健康检查接口**：`http://127.0.0.1:8787/health`

### 2. 手机点单演示（可选）

先关闭正在运行的店铺服务。电脑和手机连接同一可信 Wi-Fi，电脑在 PowerShell 中运行 `ipconfig`，找到 WLAN 的 IPv4 地址。在项目目录执行以下命令，把示例地址换成实际地址。

```powershell
$env:SHOP_LAN_IP = "192.168.1.23"
node shop.cjs
```

手机浏览器打开终端打印的「手机顾客页」地址，例如 `http://192.168.1.23:8787/`。电脑打开 `http://127.0.0.1:8787/admin#orders` 接单。若连接失败，检查防火墙和路由器的客户端隔离设置。

只在指定私网地址开放顾客页、商品图片、商品变化查询和提交订单。HTTP 未加密，能访问该地址的人都能提交订单，请使用演示数据，勿向公网转发。按 Ctrl+C 停止，关闭该 PowerShell 窗口后双击原启动脚本恢复本机模式。

### 3. 运行校验与自动化测试

```bash
# 校验商品目录条码唯一性、分类规则及小程序/Web 逻辑一致性
npm run validate

# 运行隔离环境下的全链路 API 集成测试
npm test
```

---

## RESTful API 概览

所有业务接口挂载在 `/api/v1` 前缀下。写接口强制校验同源 `Origin`、`POST` 方法与 `application/json`。状态码包括 `400` 参数不合法、`401` 未登录、`403` 来源或访问范围不允许、`409` 版本或状态冲突、`413` 请求体超限、`429` 登录限流。

| 方法 | 路径 | 权限 | 说明 |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/setup` | 公开（仅首次） | 首次初始化店主密码（10~128 位）并签发会话 Cookie |
| `POST` | `/api/v1/login` | 公开 | 店主密码登录（连续失败 5 次锁定 1 分钟） |
| `POST` | `/api/v1/logout` | 店主 | 注销当前会话并清除 Cookie |
| `GET` | `/api/v1/changes` | 公开 | 获取已修改/新增商品的增量状态 |
| `POST` | `/api/v1/checkout` | 公开 | 提交订单（`key` 幂等 UUID + `lines` 商品明细校验） |
| `GET` | `/api/v1/products` | 店主 | 获取全量商品列表、分类与当前乐观锁 `version` |
| `POST` | `/api/v1/save` | 店主 | 修改商品售价、上下架、散称克重或上传 JPEG 实拍图 |
| `POST` | `/api/v1/create` | 店主 | 新增自定义条码或无条码本地商品 |
| `GET` | `/api/v1/orders` | 店主 | 查询全部订单、商品快照与退款流水 |
| `POST` | `/api/v1/advance` | 店主 | 推进订单状态（待接单 → 已接单 → 备货中 → 已完成） |
| `POST` | `/api/v1/refund` | 店主 | 登记部分或全额退款（校验可退余额上限与状态乐观锁） |

---

## 在线备份与灾难恢复

```bash
# 1. 运行期间在线热备份（输出完整性校验通过后的备份文件路径）
node backup.cjs backup

# 2. 将指定备份恢复至全新的隔离目录（不覆盖当前正在使用的数据）
node backup.cjs restore "店铺数据/备份/<timestamp>.db" "恢复副本"
```

如需在独立端口预检恢复结果（以 PowerShell 为例）：
```powershell
$env:SHOP_DATA = "$PWD\恢复副本"
$env:SHOP_PORT = "8899"
node shop.cjs
```

---

## 生产上线演进清单（Roadmap）

本项目当前定位为本机受信环境闭环系统，若向公网云服务器部署演进，需按序补齐：
1. 反向代理（Nginx / Caddy）配置域名与强制 HTTPS，为会话 Cookie 启用 `Secure` 属性；
2. 引入微信登录态（`openid`）绑定顾客订单归属与细粒度接口速率限制；
3. 对接微信支付直连统一下单签名、异步回调验签与原路退款对账；
4. 订单查询由全量轮询升级为游标分页 + 增量变更推送（SSE / WebSocket）。

## License

[MIT](./LICENSE)
