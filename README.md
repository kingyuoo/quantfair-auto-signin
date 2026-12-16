# QuantFair 每日自动签到

基于 Playwright + 本机真实 Chrome（有头模式）的 QuantFair 每日自动签到脚本，支持多账号，内置极验滑块（GeeTest）的缺口识别与拟人拖动。

## 特性

- **多账号**：按 `ACCOUNTS` 顺序处理，每个账号在独立浏览器 context 中运行，会话互不串号。
- **每月积分上限检测**：进度 `cur / max` 达上限时自动跳过签到。
- **极验滑块**：canvas 像素差定位缺口，minimum-jerk 速度曲线 + 平滑抖动 + 末端过冲回正，最多 8 次重试（失败自动换图重算拖距）。
- **到账校验**：以积分 / 本月进度实际增长为准，防止“页面显示已签到但积分未到账”的假阳性。
- **反爬**：stealth 脚本 + 真实 Chrome 有头模式（无头 UA 会被极验禁止）。

## 安全说明

本仓库**不包含任何账号、密码或会话凭据**。账号信息通过环境变量读取，请参考 `.env.example`。

> 请勿将填写了真实凭据的 `.env`、`quantfair_auth.json` 提交到任何仓库。

## 环境准备

- Node.js（建议 18+）
- 本机安装 Google Chrome
- 依赖：`playwright-core`

```bash
npm install playwright-core
```

## 配置

复制 `.env.example` 为 `.env`，填入账号信息：

```
QF_ID_1=你的手机号1
QF_PASS_1=密码1
QF_ID_2=你的手机号2
QF_PASS_2=密码2
```

如 Chrome 不在默认路径，可设置 `CHROME_PATH` 环境变量。

## 运行

```bash
set NODE_PATH=node_modules
node quantfair_signin.js
```

> 需在本机已登录、有桌面会话的状态下运行（锁屏 / 无显示会导致有头 Chrome 无法启动）。

## 输出

每个账号输出 `RESULT[账号名]: SIGNED_IN / CAP_REACHED / NOT_SIGNED`，最后输出汇总 `RESULT: overall`。

签到过程截图按账号前缀保存，例如 `qf_cap_reached_mingyu.png`、`qf_after_a2_3.png`（已被 `.gitignore` 忽略）。

## 免责声明

仅供个人在自己的账号上做日常签到使用。请遵守目标网站的服务条款，勿用于滥用或商业用途。
