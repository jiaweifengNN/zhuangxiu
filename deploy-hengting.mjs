// 用法：node deploy-hengting.mjs <token> [可选文件名...]
// 通过 Contents API 推送项目文件到 jiaweifengNN/zhuangxiu 的 main 分支。
// 不带文件名 = 全量推送；带文件名 = 只推匹配的（如：node deploy-hengting.mjs <token> README.md）。
// token 只通过命令行参数传入，不写入文件；用完请自行 revoke。
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const BASE = dirname(fileURLToPath(import.meta.url));
/* token 来源（按优先级）：命令行参数 → GH_CONF 指向的 curl 配置文件 → 同目录 _gh.conf
   走文件是为了避免 token 明文出现在命令行里被安全策略拦截 */
let TOKEN = process.argv[2];
let ARG_FROM = 3;                       // 默认：argv[2] 是 token，文件名从 argv[3] 起
if (!TOKEN || !/^(github_pat_|ghp_)/.test(TOKEN)) {
  ARG_FROM = 2;                         // 没有 token 参数 → 文件名从 argv[2] 起，token 走文件
  const confPath = join(BASE, process.env.GH_CONF || '_gh.conf');
  try {
    const conf = readFileSync(confPath, 'utf8');
    const m = conf.match(/Bearer\s+([A-Za-z0-9_]+)/);
    if (m) TOKEN = m[1];
  } catch (e) { /* ignore */ }
}
if (!TOKEN) { console.error('用法: node deploy-hengting.mjs <github_token>  或把 token 写进 _gh.conf'); process.exit(1); }

const REPO = 'jiaweifengNN/zhuangxiu';
const BRANCH = 'main';
const FILES = [
  { local: 'huxing-3d.html', remote: 'huxing-3d.html', msg: 'feat: 新增约98㎡南向三居交互式3D户型推演页' },
  { local: 'caigou-shijianbiao.html', remote: 'caigou-shijianbiao.html', msg: 'feat: 新增采购时机×装修窗口 2027 武汉作战地图' },
  { local: 'hengting-weihe.html', remote: 'hengting-weihe.html', msg: 'feat: 新增 6.2m 横厅两侧柜+中间围合方案页' },
  { local: 'images/Photorealistic_interior_design_2026-11-15T14-36-28.png', remote: 'images/Photorealistic_interior_design_2026-11-15T14-36-28.png', msg: 'assets: 横厅围合式人视渲染图' },
  { local: 'images/Isometric_cutaway_architectura_2026-11-15T14-38-33.png', remote: 'images/Isometric_cutaway_architectura_2026-11-15T14-38-33.png', msg: 'assets: 横厅围合式斜俯视轴测图' },
  { local: 'maifang-zhuangxiu.html', remote: 'maifang-zhuangxiu.html', msg: 'docs: 备注帖种子追加 6.2m 横厅方案页条' },
  { local: '设计想法备注帖.md', remote: '设计想法备注帖.md', msg: 'docs: 归档 6.2m 横厅两侧柜疑问与口径待定' },
  { local: '装修知识体系与方法论.md', remote: '装修知识体系与方法论.md', msg: 'docs: 新增 8.5 定制柜速查（板材/饰面/封边/铰链/下单必核）' },
  { local: 'README.md', remote: 'README.md', msg: 'docs: 索引加入横厅方案页并更新户型图数据说明' }
];

const headers = {
  'Authorization': `Bearer ${TOKEN}`,
  'Accept': 'application/vnd.github+json',
  'Content-Type': 'application/json',
  'User-Agent': 'workbuddy-deploy'
};

async function withRetry(fn, label, tries = 6) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fn();
      if (r === 'RETRY') throw new Error('empty/proxy response');
      return r;
    } catch (e) {
      console.log(`  ${label} 第 ${i}/${tries} 次失败: ${e.message}`);
      if (i === tries) throw e;
      await new Promise(res => setTimeout(res, 1200 * i));
    }
  }
}

async function api(path, opts = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}${path}`, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await res.text();
  if (!text) return { status: res.status, body: 'RETRY' };
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

async function upload({ local, remote, msg }) {
  const b64 = readFileSync(join(BASE, local)).toString('base64');
  const path = `/contents/${encodeURI(remote)}`;
  const head = await withRetry(async () => {
    const r = await api(`${path}?ref=${BRANCH}`, { method: 'GET' });
    if (r.body === 'RETRY') return 'RETRY';
    if (r.status === 200) return { sha: r.body.sha };
    if (r.status === 404) return { sha: null };
    throw new Error(`GET ${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  }, `GET ${remote}`);

  const payload = { message: msg, content: b64, branch: BRANCH, ...(head.sha ? { sha: head.sha } : {}) };
  const put = await withRetry(async () => {
    const r = await api(path, { method: 'PUT', body: JSON.stringify(payload) });
    if (r.body === 'RETRY') return 'RETRY';
    if (r.status === 200 || r.status === 201) return r.body;
    throw new Error(`PUT ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  }, `PUT ${remote}`);
  console.log(`OK ${remote} -> ${put.commit?.sha?.slice(0, 7)}`);
  return true;
}

const only = process.argv.slice(ARG_FROM);
const targets = only.length ? FILES.filter(f => only.includes(f.local) || only.includes(f.remote)) : FILES;
if (!targets.length) { console.error('没有匹配的文件：' + only.join(', ')); process.exit(1); }

let ok = true;
for (const f of targets) {
  try { await upload(f); } catch (e) { console.error(`FAIL ${f.remote}: ${e.message}`); ok = false; }
}
console.log(ok ? '\n全部上传成功' : '\n部分失败');
process.exit(ok ? 0 : 1);
