// QuantFair daily check-in (MULTI-ACCOUNT) with GEETEST slider solve (real Chrome, headed)
// Each account runs in its own isolated browser context so sessions never bleed.
const { chromium } = require('playwright-core');

const CHROME = process.env.CHROME_PATH || 'C:\\Users\\Administrator\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe';
const BASE = 'https://quantfair.quantdo.com.cn';
const SHOT = __dirname + require('path').sep;

// --- Accounts to sign in every run (order = processing order) ---
// name : human label used in RESULT lines / reports
// tag  : short prefix for per-account screenshot files (avoid overwrites)
// 账号信息从环境变量 / .env 读取，仓库中不保存任何明文账号密码。
// 复制 .env.example 为 .env 并填入自己的账号后运行。
const ACCOUNTS = [
  { id: process.env.QF_ID_1, pass: process.env.QF_PASS_1, name: 'Mingyu',   tag: 'mingyu' },
  { id: process.env.QF_ID_2, pass: process.env.QF_PASS_2, name: 'Account2', tag: 'a2' },
].filter(a => a.id && a.pass);

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function computeGap(page) {
  return page.evaluate(() => {
    const bg = document.querySelector('.geetest_canvas_bg');
    const full = document.querySelector('.geetest_canvas_fullbg');
    const sl = document.querySelector('.geetest_canvas_slice');
    const btn = document.querySelector('.geetest_slider_button');
    if (!bg || !full || !sl || !btn) return null;
    const w = bg.width, h = bg.height;
    const b = bg.getContext('2d').getImageData(0, 0, w, h).data;
    const f = full.getContext('2d').getImageData(0, 0, w, h).data;
    let minx = w, maxx = -1;
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4;
        const d = Math.abs(b[i] - f[i]) + Math.abs(b[i + 1] - f[i + 1]) + Math.abs(b[i + 2] - f[i + 2]);
        if (d > 90) { if (x < minx) minx = x; if (x > maxx) maxx = x; }
      }
    }
    if (maxx < 0) return null;
    const bgRect = bg.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    const slRect = sl.getBoundingClientRect();
    const scale = bgRect.width / w;
    // gap left edge in absolute viewport coords
    const gapLeftAbs = bgRect.x + minx * scale;
    // piece (slice canvas) current left edge in absolute coords
    const pieceLeftAbs = slRect.x;
    // distance the mouse must travel so the piece's left edge lands on the gap's left edge
    const dist = gapLeftAbs - pieceLeftAbs;
    const fromX = btnRect.x + btnRect.width / 2;
    const fromY = btnRect.y + btnRect.height / 2;
    return { gapLeft: minx, scale, gapLeftAbs, pieceLeftAbs, dist, fromX, fromY, btnW: btnRect.width };
  });
}

async function humanDrag(page, fromX, fromY, dist, jitter = 1) {
  // 0. 选取本次拖动的“速度人格” —— 跨 attempt 的宏观速度随机性
  const persona = Math.random();
  let pFast, pNormal, pSlow;
  if (persona < 0.34)      { pFast = 0.22; pNormal = 0.70; pSlow = 0.08; } // 急脾气：多快闪
  else if (persona < 0.67) { pFast = 0.10; pNormal = 0.78; pSlow = 0.12; } // 均衡
  else                     { pFast = 0.04; pNormal = 0.64; pSlow = 0.32; } // 谨慎：多慢拖

  // 1. 按下前：像人一样先悬停、错位、再下定决心按下；按下后加一个“假起步”小顿挫
  await page.mouse.move(fromX - 16 + Math.random() * 14, fromY + (Math.random() - 0.5) * 14);
  await sleep(60 + Math.random() * 170);
  await page.mouse.move(fromX - 4 + (Math.random() - 0.5) * 4, fromY + (Math.random() - 0.5) * 6);
  await sleep(60 + Math.random() * 170);
  await page.mouse.move(fromX + (Math.random() - 0.5) * 2, fromY + (Math.random() - 0.5) * 2);
  await sleep(140 + Math.random() * 320); // 按下前多停一会，更像真人
  await page.mouse.down();
  await sleep(120 + Math.random() * 260);
  // 假起步：先挪几像素再犹豫（极像人手）
  await page.mouse.move(fromX + 3 + Math.random() * 5, fromY + (Math.random() - 0.5) * 3);
  await sleep(40 + Math.random() * 130);

  // 2. 主路径：minimum-jerk 曲线 + 有机手颤（低频正弦 + 高频噪声）
  //    + 四向随机抖动 + 偶发大幅回退（过冲-纠正）
  const N = 34 + Math.floor(Math.random() * 30);
  let noiseY = 0, noiseX = 0;
  const ampY = (2.0 + Math.random() * 3.2) * jitter;   // 上下 抖动幅度
  const ampX = (1.2 + Math.random() * 2.4) * jitter;   // 左右 抖动幅度
  const slipProb = Math.min(0.25, 0.09 * jitter);      // 每步发生一次大回退的概率
  const tremorPhase = Math.random() * Math.PI * 2;
  const tremorFreq = 0.6 + Math.random() * 0.9;        // 整条路径内的低频手颤周期数
  const pts = [];
  let bias = (Math.random() - 0.5) * 9 * jitter;       // 整条路径的缓慢侧向漂移
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const e = 10 * t ** 3 - 15 * t ** 4 + 6 * t ** 5;  // minimum-jerk: slow->fast->slow
    const tremor = Math.sin(t * Math.PI * 2 * tremorFreq + tremorPhase) * ampY * 0.6; // 平滑手颤
    noiseY = noiseY * 0.78 + (Math.random() - 0.5) * ampY * 2.2;   // 上下高频随机
    noiseX = noiseX * 0.78 + (Math.random() - 0.5) * ampX * 2.2;   // 左右高频随机
    let slip = 0;
    if (Math.random() < slipProb) slip = -(Math.random() * 6 + 2) * jitter; // 大幅回退(过冲-纠正)
    let x = fromX + dist * e + noiseX + slip;
    let y = fromY + tremor + noiseY + bias * (1 - Math.abs(0.5 - t) * 2);
    if (x < fromX + 1) x = fromX + 1;
    pts.push([x, y]);
  }
  // 3. 末端：分级过冲 + 多步回正（人类不会戛然而止，会做小修正）
  const overshoot = (3 + Math.random() * 5) * jitter;
  pts.push([fromX + dist + overshoot,                        fromY + (Math.random() - 0.5) * 3]);
  pts.push([fromX + dist + overshoot * 0.4,                  fromY + (Math.random() - 0.5) * 2.5]);
  pts.push([fromX + dist - (1 + Math.random() * 2) * jitter, fromY + (Math.random() - 0.5) * 1.8]);
  pts.push([fromX + dist + (Math.random() - 0.5) * 1.2,       fromY + (Math.random() - 0.5) * 1.2]);

  // 4. 速度画像：快闪/常规/刻意慢 三态混合；外加随机“慢口袋”(连续慢段)
  //    与 1~2 处“犹豫停顿”(原地抖一下再走)
  const slowPockets = [];
  const nPockets = 1 + Math.floor(Math.random() * 3);
  for (let p = 0; p < nPockets; p++) {
    const s = 2 + Math.floor(Math.random() * (pts.length - 6));
    slowPockets.push([s, s + 2 + Math.floor(Math.random() * 4)]);
  }
  const hesitations = [];
  const nHes = 1 + Math.floor(Math.random() * 2);
  for (let h = 0; h < nHes; h++) hesitations.push(2 + Math.floor(Math.random() * (pts.length - 4)));

  // 5. 回放：可变步长（偶发跨点大步）+ 可变速度
  for (let i = 0; i < pts.length; i++) {
    let x = pts[i][0], y = pts[i][1];
    // 偶发把下一个点合并到这一步（步长不一致，更像手）
    let collapsed = false;
    if (i < pts.length - 2 && Math.random() < 0.16) { i++; x = pts[i][0]; y = pts[i][1]; collapsed = true; }
    await page.mouse.move(x, y);

    const t = i / pts.length;
    const r = Math.random();
    let delay;
    if (r < pFast)                 delay = 1 + Math.random() * 3;                 // 快闪
    else if (r < pFast + pNormal)   delay = 4 + Math.random() * 14;                // 常规抖动
    else                            delay = 30 + Math.random() * 90;               // 刻意慢
    if (collapsed) delay += 8 + Math.random() * 14;                                // 大步多停一会
    if (slowPockets.some(([s, e]) => i >= s && i <= e)) delay = 55 + Math.random() * 150; // 慢口袋
    if (t < 0.12 || t > 0.86) delay += 15 + Math.random() * 50;                    // 两端收尾慢
    await sleep(delay);

    // 犹豫：停在原地抖一下再走（人类迟疑）
    if (hesitations.includes(i)) {
      await page.mouse.move(x + (Math.random() - 0.5) * 2.5, y + (Math.random() - 0.5) * 2.5);
      await sleep(180 + Math.random() * 380);
      await page.mouse.move(x, y);
    }
  }
  await sleep(140 + Math.random() * 220);
  await page.mouse.up();
}

async function checkStatus(page) {
  return page.evaluate(() => {
    const t = document.body.innerText;
    const signed = /今日已签到/.test(t);
    const unsigned = /今日未签到/.test(t);
    const errShown = (() => {
      const e = document.querySelector('.geetest_panel_error');
      return e && getComputedStyle(e).display !== 'none';
    })();
    const panelShown = (() => {
      const p = document.querySelector('.geetest_panel');
      return p && getComputedStyle(p).display !== 'none';
    })();
    const succShown = (() => {
      const s = document.querySelector('.geetest_panel_success');
      return s && getComputedStyle(s).display !== 'none';
    })();
    const netErr = /网络不给力|请点击此处重试|网络异常|网络请求失败|加载失败|请求超时/.test(t);
    const points = (t.match(/当前可兑换\s*\n?\s*([\d]+)\s*积分/) || [])[1] || null;
    return { signed, unsigned, errShown, panelShown, succShown, netErr, points };
  });
}

// 每月积分上限检测：页面有 "本月签到奖励进度 cur / max"，cur>=max 即视为已到上限
async function checkMonthlyCap(page) {
  return page.evaluate(() => {
    const t = document.body.innerText;
    const m = t.match(/本月签到奖励进度\s*([\d,]+)\s*\/\s*([\d,]+)/);
    if (!m) return null;
    const cur = parseInt(m[1].replace(/,/g, ''), 10);
    const max = parseInt(m[2].replace(/,/g, ''), 10);
    return { cur, max, capped: cur >= max };
  });
}

// --- 真实到账校验（核心防假阳性）---
// 页面“今日已签到/签到成功”字样不可靠：极验拼图通过后，后端发积分接口可能因网络失败而回滚，
// 页面会短暂显示已签到后恢复未签到。必须以“积分实际增长”或“本月签到奖励进度增长”为准。
// 判定标准（用户明确）：积分是否 +100，或本月奖励进度是否 +100；数值读不到时回退看签到按钮状态。
async function verifyCredited(page, beforePoints, beforeProgress) {
  return page.evaluate((args) => {
    const bp = args.bp, bpr = args.bpr;
    const t = document.body.innerText;
    const ptsRaw = (t.match(/当前可兑换\s*\n?\s*([\d]+)\s*积分/) || [])[1];
    const curRaw = (() => {
      const m = t.match(/本月签到奖励进度\s*([\d,]+)\s*\/\s*([\d,]+)/);
      return m ? m[1].replace(/,/g, '') : null;
    })();
    const pts = ptsRaw != null ? parseInt(ptsRaw, 10) : null;
    const cur = curRaw != null ? parseInt(curRaw, 10) : null;
    // 签到按钮状态：禁用 或 文案含“已签到/今日已签到”
    const b = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('签到'));
    const btnSigned = b ? (b.disabled || b.getAttribute('disabled') !== null || /已签到|今日已签到/.test(b.textContent || '')) : false;
    let ok = false, readable = false;
    // 硬证据：积分 / 本月奖励进度 较基线增长（真实签到必 +100）
    if (bp != null && pts != null) { readable = true; ok = ok || (pts > bp); }
    if (bpr != null && cur != null) { readable = true; ok = ok || (cur > bpr); }
    if (!readable) ok = btnSigned; // 数值读不到时回退为按钮“已签到/禁用”状态
    return { ok, pts, cur, btnSigned, readable };
  }, { bp: beforePoints, bpr: beforeProgress });
}

// --- Stealth init script (per context) ---
function applyStealth(ctx) {
  return ctx.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    try { delete navigator.__proto__.webdriver; } catch (e) {}
    window.chrome = window.chrome || { runtime: { onConnect: null, onMessage: null }, loadTimes: () => {}, csi: () => {} };
    Object.defineProperty(navigator, 'languages', { get: () => ['zh-CN', 'zh', 'en'] });
    Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });
  });
}

// --- Full sign-in flow for ONE account (isolated context) ---
async function processAccount(browser, acct) {
  const log = (...a) => console.log(`[log][${acct.tag}]`, ...a);
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  await applyStealth(ctx);
  const page = await ctx.newPage();
  let outcome = 'NOT_SIGNED';
  let detail = '';
  try {
    // 1. open dashboard; login if redirected
    await page.goto(BASE + '/user/dashboard', { waitUntil: 'domcontentloaded' });
    await sleep(2500);
    if (page.url().includes('/login')) {
      log('need login, filling form...');
      await page.fill('input[type="tel"], input[placeholder*="手机号"]', acct.id);
      await page.fill('input[type="password"]', acct.pass);
      await page.click('button:has-text("登录")');
      await page.waitForURL('**/user/dashboard', { timeout: 20000 }).catch(() => {});
      await sleep(2500);
    }
    log('url:', page.url());
    if (!page.url().includes('dashboard')) {
      log('LOGIN FAILED');
      await page.screenshot({ path: SHOT + `qf_fail_login_${acct.tag}.png` }).catch(() => {});
      return { outcome: 'NOT_SIGNED', detail: 'LOGIN FAILED' };
    }

    // 2. go to sign-in tab
    const tabOk = await page.evaluate(() => {
      const tabs = [...document.querySelectorAll('[role="tab"], a, li, span, div')]
        .filter(e => e.childElementCount === 0 && (e.textContent || '').trim() === '签到');
      if (tabs.length) { tabs[0].click(); return true; }
      return false;
    });
    log('signin tab clicked:', tabOk);
    await sleep(1500);

    // 2b. 每月积分上限前置检查：达到上限则跳过签到，仅确认后退出（不计入失败/不重试）
    const cap = await checkMonthlyCap(page);
    log('monthly cap check:', JSON.stringify(cap));
    if (cap && cap.capped) {
      log('MONTHLY POINTS CAP REACHED — skip sign-in, just confirm');
      await page.screenshot({ path: SHOT + `qf_cap_reached_${acct.tag}.png` }).catch(() => {});
      return { outcome: 'CAP_REACHED', detail: `本月签到奖励进度 ${cap.cur} / ${cap.max}` };
    }

    // 3. attempt loop — every failure changes the image, so gap is recomputed each round
    // 记录签到前基线（积分 / 本月奖励进度），用于事后校验是否真正到账（防假阳性）
    const pre = await checkStatus(page);
    const basePoints = pre.points ? parseInt(pre.points, 10) : null;
    const baseProgress = (cap && cap.cur != null) ? cap.cur : null;
    log('baseline before sign-in: points=', basePoints, 'progress=', baseProgress);
    // 若签到前页面已显示“今日已签到”（账户当天已签过），直接确认成功，不再触发极验/重签
    if (pre.signed) {
      log('already signed before attempt — confirm SIGNED_IN (no +100 expected for re-run)');
      return { outcome: 'SIGNED_IN', detail: `已签到确认 当前可兑换=${pre.points || '?'}` };
    }
    let done = false;
    for (let attempt = 1; attempt <= 8 && !done; attempt++) {
      log('=== attempt', attempt, '===');
      const panelVisible = await page.evaluate(() => {
        const p = document.querySelector('.geetest_panel');
        return !!(p && getComputedStyle(p).display !== 'none');
      });
      if (!panelVisible) {
        const triggered = await page.evaluate(() => {
          const b = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('立即签到'));
          if (!b) return false;
          b.click(); return true;
        });
        log('open captcha:', triggered);
        if (!triggered) { log('sign-in button not found'); break; }
      }
      // wait for geetest canvases
      let ready = false;
      for (let i = 0; i < 25; i++) {
        await sleep(600);
        ready = await page.evaluate(() => {
          const bg = document.querySelector('.geetest_canvas_bg');
          const btn = document.querySelector('.geetest_slider_button');
          return !!(bg && btn && btn.getBoundingClientRect().width > 0);
        });
        if (ready) break;
      }
      if (!ready) {
        log('captcha not ready; checking if already signed');
        const st = await checkStatus(page);
        log(JSON.stringify(st));
        if (st.signed) { done = true; break; }
        continue;
      }
      await sleep(600); // let image fully paint before reading pixels
      await page.screenshot({ path: SHOT + `qf_captcha_${acct.tag}_${attempt}.png` }).catch(() => {});
      const g = await computeGap(page);
      if (!g) { log('gap calc failed'); continue; }
      log('gap:', JSON.stringify(g));
      const jitter = 1 + (attempt - 1) * 0.4;
      await humanDrag(page, g.fromX, g.fromY, g.dist, jitter);
      log('drag done, dist=', g.dist.toFixed(1), 'jitter=', jitter.toFixed(2));
      // poll for result up to 12s（含对“网络不给力”弹窗的检测，出现即视为本次失败需重试）
      let st = null;
      for (let k = 0; k < 12; k++) {
        await sleep(1000);
        st = await checkStatus(page);
        if (st.signed || st.errShown || st.netErr) break;
      }
      log('after drag:', JSON.stringify(st));
      await page.screenshot({ path: SHOT + `qf_after_${acct.tag}_${attempt}.png` }).catch(() => {});

      // 页面“今日已签到”字样不可靠（极验通过但后端发积分可能因网络失败而回滚）。
      // 真正成功必须以积分/本月奖励进度实际增长为准（用户标准：看积分有没有 +100）。
      if (st && st.signed) {
        let v = null;
        for (let w = 0; w < 3; w++) {           // 给页面/接口最多 ~6s 落地
          await sleep(2200);
          v = await verifyCredited(page, basePoints, baseProgress);
          if (v.ok) break;
        }
        log('credit verify:', JSON.stringify(v));
        if (v && v.ok) { done = true; break; }
        log('signed text shown but points NOT credited — likely false success, retry challenge');
      }
      if (st && st.errShown) {
        log('verification failed, loading new challenge image');
        await page.evaluate(() => {
          const e = document.querySelector('.geetest_panel_error_content');
          if (e) e.click();
          const rf = document.querySelector('.geetest_refresh');
          if (rf) rf.click();
        });
        await sleep(3000);
      } else if (st && st.netErr) {
        log('network error popup — click retry then refresh challenge');
        await page.evaluate(() => {
          const rb = [...document.querySelectorAll('button, a, div')].find(e => (e.textContent || '').includes('请点击此处重试'));
          if (rb) rb.click();
        });
        await sleep(2500);
        await page.evaluate(() => {
          const rf = document.querySelector('.geetest_refresh');
          if (rf) rf.click();
        });
        await sleep(2500);
      } else if (st && !st.signed && !st.errShown && !st.netErr) {
        log('no error yet not signed; re-clicking 立即签到');
        await page.evaluate(() => {
          const b = [...document.querySelectorAll('button')].find(b => (b.textContent || '').includes('立即签到'));
          if (b) b.click();
        });
        await sleep(3000);
      }
    }

    const final = await checkStatus(page);
    log('FINAL:', JSON.stringify(final));
    await page.screenshot({ path: SHOT + `qf_final_${acct.tag}.png` }).catch(() => {});
    const finalCredited = await verifyCredited(page, basePoints, baseProgress);
    log('FINAL credit verify:', JSON.stringify(finalCredited));
    outcome = (done || (final.signed && finalCredited.ok)) ? 'SIGNED_IN' : 'NOT_SIGNED';
    detail = final.points ? `当前可兑换=${final.points}` : '';
  } catch (e) {
    log('ERROR', e && e.message);
    outcome = 'NOT_SIGNED';
    detail = 'ERROR';
  } finally {
    await ctx.close().catch(() => {});
  }
  return { outcome, detail };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: false,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [
      '--disable-blink-features=AutomationControlled',
      '--window-size=1280,900',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-infobars',
    ],
  });

  const results = [];
  for (const acct of ACCOUNTS) {
    console.log(`\n===== ACCOUNT ${acct.name} (${acct.id}) =====`);
    const r = await processAccount(browser, acct);
    console.log(`RESULT[${acct.name}]: ${r.outcome} (${r.detail})`);
    results.push({ name: acct.name, id: acct.id, outcome: r.outcome, detail: r.detail });
  }

  await browser.close();

  // Aggregate result (keeps backward-compatible RESULT: line for the automation)
  const anyFail = results.some(r => r.outcome === 'NOT_SIGNED');
  const allCap = results.length > 0 && results.every(r => r.outcome === 'CAP_REACHED');
  const overall = anyFail ? 'NOT_SIGNED' : (allCap ? 'CAP_REACHED' : 'SIGNED_IN');
  console.log(`RESULT: ${overall} (${results.map(r => `${r.name}:${r.outcome}`).join(', ')})`);
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
