const TABS = [
  ["overview", "复盘总览"],
  ["thermo", "市场情绪温度计"],
  ["ladder", "连板梯队"],
  ["auction", "早盘竞价"],
  ["dragon", "龙虎榜"],
];

const STAGE_PLAIN = {
  "1-冰点期": "冰点",
  "2-混沌试错期": "混沌试错",
  "3-回暖主升期": "回暖主升",
  "4-高潮加速期": "高潮加速",
  "5-高位分歧期": "高位分歧",
  "6-主跌退潮期": "主跌退潮",
};

const STAGE_RULE = {
  "1-冰点期": "R-1 冰点",
  "2-混沌试错期": "R5 混沌试错",
  "3-回暖主升期": "R2 回暖主升",
  "4-高潮加速期": "R1 高潮加速",
  "5-高位分歧期": "高位分歧",
  "6-主跌退潮期": "R0 主跌退潮",
};

const state = { book: null, day: null, date: "", tab: "overview" };

function show(value) {
  if (value === null || value === undefined || value === "") return "—";
  return String(value);
}

function pct(value, digits = 2) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${(value * 100).toFixed(digits)}%`;
}

function signedPct(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return show(value);
  const text = `${(n * 100).toFixed(2)}%`;
  return n > 0 ? `+${text}` : text;
}

function escapeHtml(value) {
  return show(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function plain(value) {
  return String(value ?? "")
    .replace(/[★☆]+/g, "")
    .replace(/[「」『』]/g, "")
    .replace(/⇒/g, "，")
    .replace(/\s+=\s+/g, "，")
    .replace(/\s+/g, " ")
    .trim();
}

function plainRules(value) {
  return plain(value)
    .replace(/R-1/g, "冰点")
    .replace(/R0/g, "主跌退潮")
    .replace(/R1/g, "高潮加速")
    .replace(/R2/g, "回暖主升")
    .replace(/R5/g, "混沌试错")
    .replace(/[⛔✅⚠⏳]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shortName(value) {
  const text = String(value || "").replace(/\(.*\)/, "").trim();
  return text || "—";
}

function clip(value, limit = 72) {
  const text = plain(value);
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}…`;
}

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function invoke(command, args) {
  return window.__TAURI__.core.invoke(command, args);
}

function thermoRows() {
  return state.book?.thermometer ?? [];
}

function thermoAt(date) {
  return thermoRows().find((row) => row.date === date) || null;
}

function previousThermo(date) {
  const rows = thermoRows();
  const index = rows.findIndex((row) => row.date === date);
  return index > 0 ? rows[index - 1] : null;
}

function sealOf(row) {
  const touch = num(row?.touch);
  const limitUp = num(row?.limitUp);
  if (touch === null || limitUp === null || touch === 0) return null;
  return limitUp / touch;
}

function brokenOf(row) {
  const touch = num(row?.touch);
  const limitUp = num(row?.limitUp);
  if (touch === null || limitUp === null) return null;
  return touch - limitUp;
}

function capOf(row) {
  if (!row?.stage) return null;
  const formula = String(row.positionFormula || "");
  const chaos = formula.includes('"2-混沌试错期",0.2') ? 0.2 : 0.4;
  const fallback = formula.includes('"6-主跌退潮期",0,0.4)') ? 0.4 : 0;
  const caps = {
    "1-冰点期": 0.2,
    "2-混沌试错期": chaos,
    "3-回暖主升期": 0.8,
    "4-高潮加速期": 0.5,
    "5-高位分歧期": 0.3,
    "6-主跌退潮期": 0,
  };
  return caps[row.stage] ?? fallback;
}

function overviewRows() {
  return state.day?.day?.overview ?? [];
}

function findOverview(predicate) {
  const rows = overviewRows();
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    if (predicate(rows[index] || {})) return rows[index];
  }
  return null;
}

function oneSentence() {
  const row = findOverview((item) => String(item.item || "").includes("一句话") && item.text);
  if (row?.text) return plain(row.text);
  const first = overviewRows().find((item) => item.text);
  return first?.text ? plain(first.text) : "";
}

function conclusionBody(raw) {
  return String(raw || "")
    .replace(/[；;]\s*(?:\d{1,2}-\d{1,2}\s*)?(?:明日)?只看[\s\S]*$/, "")
    .replace(/[；;]\s*明日[\s\S]*$/, "")
    .trim();
}

function decisionSentence() {
  const raw = conclusionBody(oneSentence());
  if (!raw) return "";
  return plainRules(raw)
    .replace(/=/g, "，")
    .replace(/→/g, "到")
    .replace(/未破\s*10\s*门槛/g, "还没降到 10 家以下")
    .replace(/是出清高潮不是出清结束/g, "是出清高潮，还没有出清结束")
    .replace(/挡住\s*冰点判定/g, "所以还不是冰点")
    .replace(/挡住\s*冰点/g, "所以还不是冰点")
    .replace(/第\s*(\d+)\s*日\s*0%\s*不动/g, "第 $1 日，仓位继续 0%")
    .replace(/第\s*(\d+)\s*日\s*0%/g, "第 $1 日，仓位 0%")
    .replace(/3\/4\s*板档归零/g, "3 板和 4 板都空了")
    .replace(/板档归零/g, "板都空了")
    .replace(/\s+，/g, "，")
    .replace(/首板潮是脉冲不是主线/g, "只是一天里突然变多，还不是主线")
    .replace(/，+/g, "，")
    .replace(/，\s+/g, "，")
    .replace(/\s+/g, " ")
    .trim();
}

function watchSource() {
  const row = findOverview((item) => /第一验证点|关键验证点/.test(String(item.item || "")) && item.text);
  if (row?.text) return String(row.text);
  return oneSentence();
}

function nextWatch() {
  return plainRules(watchSource());
}

function nextWatchShort() {
  const raw = `${watchSource()} ${oneSentence()}`;
  if (!raw.trim()) return "";
  const text = plainRules(raw).replace(/→/g, "到");
  const halved = text.match(/(\d+)\s*能否腰斩至\s*[<＜]\s*(\d+)/);
  const broken = text.match(/([^\s（(，,：:+]+)\s*(?:\d+\s*板)?\s*一字?\s*是否断板/);
  const parts = [];
  if (halved) parts.push(`跌停能否从 ${halved[1]} 家降到 ${halved[2]} 家以下`);
  const limitBack = /跌停[^。；;]{0,28}(?:回落|能否|塌缩).{0,8}(?:≤\s*10|个位数)/.test(text) || /跌停\s*≤\s*10/.test(text) || text.includes("塌缩到个位数");
  if (!halved && limitBack) {
    const from = text.match(/跌停[^\d]{0,16}(\d+)/);
    parts.push(from ? `跌停能否从 ${from[1]} 家降到 10 家或以下` : "跌停能否降到 10 家或以下");
  }
  if (broken) {
    const name = String(broken[1] || "").replace(/最高板/, "").trim();
    if (name && !name.includes("是否")) parts.push(`${name}是否断板`);
  }
  if (/广东鸿图\s*3\s*到\s*4\s*板是否封住/.test(text)) parts.push("广东鸿图能否封住 4 板");
  if (parts.length) return parts.join("，");
  const match = oneSentence().match(/只看[^。]*/);
  const fallback = match ? match[0] : text.split(/[。；;]/)[0];
  return plainRules(fallback)
    .replace(/^只看/, "看")
    .replace(/≤\s*10/, "降到 10 家或以下")
    .replace(/塌缩/g, "降下来")
    .split("——")[0]
    .trim();
}

function watchLine(watch) {
  if (!watch) return "下一交易日观察点待补录。";
  return watch.startsWith("看") ? `下一交易日${watch}` : `下一交易日先看：${watch}`;
}

function themeShort(text) {
  const raw = plainRules(text);
  if (!raw) return "";
  if (raw.includes("弱成立") || raw.includes("弱主线")) {
    const sector = raw.includes("信安") ? "信安/量子，" : "";
    return `${sector}弱主线候选`;
  }
  const vacuum = raw.match(/主线真空第\s*\d+\s*日/);
  if (vacuum) return vacuum[0].replace(/\s+/g, "");
  return clip(raw, 36);
}

function actionLabel(cap) {
  if (cap === 0) return "空仓";
  if (typeof cap === "number") return `不超过 ${pct(cap, 0)}`;
  return "仓位待补录";
}

function actionLine(cap) {
  if (cap === 0) return "今天空仓";
  if (typeof cap === "number") return `今天仓位不超过 ${pct(cap, 0)}`;
  return "今天仓位待补录";
}

function streakText() {
  const match = oneSentence().match(/第\s*(\d+)\s*日/);
  return match ? `第 ${match[1]} 日` : "";
}

function reasonText(thermo) {
  if (!thermo) return "阶段待补录";
  const down = num(thermo.limitDown);
  if (thermo.stage === "6-主跌退潮期" && down !== null && down > 10) {
    return `跌停 ${thermo.limitDown} 家，大于 10`;
  }
  if (thermo.stage === "1-冰点期") {
    return `跌停 ${show(thermo.limitDown)} 家，最高板 ${show(thermo.highest)}，连板 ${show(thermo.boardCount)}`;
  }
  return `跌停 ${show(thermo.limitDown)} 家，涨停 ${show(thermo.limitUp)} 家，最高板 ${show(thermo.highest)}`;
}

function deltaText(current, previous, kind, worseWhenUp = false) {
  const now = num(current);
  const before = num(previous);
  if (now === null || before === null) return { text: "较上日 —", tone: "" };
  const diff = now - before;
  let text = "";
  if (kind === "pct") text = `${diff > 0 ? "+" : ""}${(diff * 100).toFixed(2)} 个百分点`;
  else if (kind === "rate") text = `${diff > 0 ? "+" : ""}${(diff * 100).toFixed(2)}%`;
  else text = `${diff > 0 ? "+" : ""}${diff.toFixed(kind === "money" ? 2 : 0)}`;
  let tone = "";
  if (diff !== 0 && kind !== "money") {
    const improved = worseWhenUp ? diff < 0 : diff > 0;
    tone = improved ? "up" : "down";
  }
  return { text: `较上日 ${text}`, tone };
}

function tile(label, value, delta) {
  const change = delta ? `<span class="delta ${delta.tone}">${escapeHtml(delta.text)}</span>` : "";
  return `<div class="tile"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}${change}</dd></div>`;
}

function renderDecision() {
  const thermo = state.day?.thermo;
  const stage = thermo?.stage || "";
  const cap = state.day?.computed?.position ?? capOf(thermo);
  const watch = nextWatchShort();
  const dayReady = Boolean(state.day?.day);
  document.getElementById("decision").innerHTML = `
    <div class="decision-top">
      <div>
        <p class="eyebrow">${escapeHtml(state.date || "读取中")}</p>
        <h2>${escapeHtml(STAGE_PLAIN[stage] || show(stage))}</h2>
      </div>
      <div class="decision-pills">
        <span class="pill">${escapeHtml(STAGE_RULE[stage] || "判定待补录")}</span>
        <span class="pill">仓位上限 ${escapeHtml(pct(cap, 0))}</span>
        <span class="pill action">${escapeHtml(actionLabel(cap))}</span>
      </div>
    </div>
    <p class="action-line">${escapeHtml(thermo ? actionLine(cap) : "读取中")}</p>
    <p class="sentence">${escapeHtml(decisionSentence() || (dayReady ? "这一天还没有一句话结论。" : "这一天只有温度计历史，五表正文待补录。"))}</p>
    <p class="watchline">${escapeHtml(watchLine(watch))}</p>
  `;
}

function renderTiles() {
  const thermo = state.day?.thermo;
  const prev = previousThermo(state.date);
  if (!thermo) return "";
  return `<dl class="tiles">
    ${tile("涨停", show(thermo.limitUp), deltaText(thermo.limitUp, prev?.limitUp, "count"))}
    ${tile("跌停", show(thermo.limitDown), deltaText(thermo.limitDown, prev?.limitDown, "count", true))}
    ${tile("封板率", pct(sealOf(thermo)), deltaText(sealOf(thermo), sealOf(prev), "pct"))}
    ${tile("成交额", thermo.turnover == null ? "—" : `${thermo.turnover} 亿`, deltaText(thermo.turnover, prev?.turnover, "money"))}
    ${tile("昨涨停溢价", signedPct(thermo.limitPremium), deltaText(thermo.limitPremium, prev?.limitPremium, "rate"))}
    ${tile("昨连板溢价", signedPct(thermo.boardPremium), deltaText(thermo.boardPremium, prev?.boardPremium, "rate"))}
    ${tile("连板", show(thermo.boardCount), deltaText(thermo.boardCount, prev?.boardCount, "count"))}
    ${tile("最高板", thermo.highest == null ? "—" : `${thermo.highest} 板`, deltaText(thermo.highest, prev?.highest, "count"))}
  </dl>`;
}

function sectionOf(item) {
  const text = String(item || "");
  if (text.startsWith("一、") || text.includes("今日结论")) return "conclusion";
  if (text.startsWith("二、") || text.includes("情绪温度计")) return "sentiment";
  if (text.startsWith("三、") || text.includes("判定树")) return "tree";
  if (text.startsWith("四、") || text.includes("连板梯队")) return "ladder";
  if (text.startsWith("五、") || text.includes("五席")) return "candidates";
  if (text.startsWith("六、") || text.includes("主线")) return "theme";
  if (text.startsWith("七、") || text.includes("最高标")) return "leader";
  if (text.startsWith("八、") || text.includes("交叉核验")) return "cross";
  if (text.startsWith("九、") || text.includes("龙虎榜")) return "dragon";
  if (text.startsWith("十、") || text.includes("数据来源")) return "source";
  if (text.startsWith("十一、") || text.includes("明日剧本")) return "nextday";
  return "";
}

function groupedOverview() {
  const groups = {
    conclusion: [],
    sentiment: [],
    tree: [],
    ladder: [],
    candidates: [],
    theme: [],
    leader: [],
    cross: [],
    dragon: [],
    source: [],
    nextday: [],
  };
  let current = "conclusion";
  for (const row of overviewRows()) {
    const next = sectionOf(row.item);
    if (next) current = next;
    groups[current].push(row);
  }
  return groups;
}

function originalBlock(key, rows) {
  if (!rows.length) return "";
  const body = rows
    .map((row) => {
      const title = row.item ? `<h4>${escapeHtml(row.item)}</h4>` : "";
      const text = row.text ? `<p>${escapeHtml(row.text)}</p>` : "";
      return `<article>${title}${text}</article>`;
    })
    .join("");
  return `<details class="original" data-key="${escapeHtml(key)}"><summary>查看原文</summary><div class="original-body">${body}</div></details>`;
}

function fact(label, text) {
  if (!text) return "";
  return `<div class="fact"><b>${escapeHtml(label)}</b><p>${escapeHtml(plain(text))}</p></div>`;
}

function splitMarks(text) {
  const raw = String(text || "");
  const parts = raw.split(/(?=[①②③④⑤⑥])/).map((part) => plain(part)).filter(Boolean);
  return parts.length > 1 ? parts : [plain(raw)].filter(Boolean);
}

function conclusionPanel(groups) {
  const rows = groups.conclusion;
  const thermo = state.day?.thermo;
  const cap = state.day?.computed?.position ?? capOf(thermo);
  const theme = themeLine(groups);
  const seats = (state.day?.day?.auction || [])
    .filter((row) => row.name && row.name !== "—" && row.name !== "席位空缺")
    .map((row) => row.name);
  const facts = [
    fact("今天怎么做", cap === 0 ? "空仓，仓位上限 0%" : `仓位不超过 ${pct(cap, 0)}`),
    fact("原因", reasonText(thermo)),
    streakText() ? fact("连续", `${STAGE_PLAIN[thermo?.stage] || "当前阶段"}${streakText()}`) : "",
    fact("最高标", `${shortName(thermo?.highestName)} ${show(thermo?.highest)} 板`),
    theme ? fact("主线", themeShort(theme)) : "",
    fact("观察名单", seats.length ? seats.join("、") : "席位空缺或待补录"),
  ].join("");
  return `<section class="panel"><h3>今日结论</h3><p class="caption">先看今天怎么做。完整分析在原文里。</p><div class="facts">${facts}</div>${originalBlock("conclusion", rows)}</section>`;
}

function sentimentPanel(groups) {
  const thermo = state.day?.thermo;
  const prev = previousThermo(state.date);
  const rows = [
    ["成交额", thermo?.turnover == null ? "—" : `${thermo.turnover} 亿`, prev?.turnover == null ? "—" : `${prev.turnover} 亿`],
    ["涨停", show(thermo?.limitUp), show(prev?.limitUp)],
    ["触及", show(thermo?.touch), show(prev?.touch)],
    ["炸板", show(brokenOf(thermo)), show(brokenOf(prev))],
    ["封板率", pct(sealOf(thermo)), pct(sealOf(prev))],
    ["跌停", show(thermo?.limitDown), show(prev?.limitDown)],
    ["昨涨停溢价", signedPct(thermo?.limitPremium), signedPct(prev?.limitPremium)],
    ["昨连板溢价", signedPct(thermo?.boardPremium), signedPct(prev?.boardPremium)],
    ["连板", show(thermo?.boardCount), show(prev?.boardCount)],
    ["最高板", `${show(thermo?.highest)} ${show(thermo?.highestName)}`, `${show(prev?.highest)} ${show(prev?.highestName)}`],
  ];
  const body = rows
    .map(
      ([label, today, yesterday]) =>
        `<tr><td>${escapeHtml(label)}</td><td class="num">${escapeHtml(today)}</td><td class="num">${escapeHtml(yesterday)}</td></tr>`,
    )
    .join("");
  return `<section class="panel"><h3>情绪</h3><p class="caption">数字来自温度计。上一日没有的比较保持 —。</p>
    <table><thead><tr><th>指标</th><th class="num">今日</th><th class="num">上一日</th></tr></thead><tbody>${body}</tbody></table>
    ${originalBlock("sentiment", groups.sentiment.concat(groups.cross))}</section>`;
}

function treeChecks(thermo) {
  const limitDown = num(thermo?.limitDown);
  const highest = num(thermo?.highest);
  const boards = num(thermo?.boardCount);
  const limitUp = num(thermo?.limitUp);
  const seal = sealOf(thermo);
  const premium = num(thermo?.limitPremium);
  const boardPremium = num(thermo?.boardPremium);
  const checks = [];
  const ice = limitDown !== null && highest !== null && boards !== null && limitDown > 10 && highest <= 3 && boards <= 5;
  checks.push({
    name: "冰点",
    hit: ice,
    detail: `跌停 ${show(thermo?.limitDown)}，最高板 ${show(thermo?.highest)}，连板 ${show(thermo?.boardCount)}。冰点要同时满足：跌停大于 10、最高板不超过 3、连板不超过 5。`,
  });
  if (!ice) {
    const ebb = limitDown !== null && limitDown > 10;
    checks.push({
      name: "主跌退潮",
      hit: ebb,
      detail: `跌停 ${show(thermo?.limitDown)}。跌停大于 10，就进入主跌退潮，仓位上限 0%。`,
    });
    if (!ebb) {
      checks.push({
        name: "其他阶段",
        hit: false,
        detail: `涨停 ${show(thermo?.limitUp)}，封板率 ${pct(seal)}，昨涨停溢价 ${signedPct(premium)}，昨连板溢价 ${signedPct(boardPremium)}。`,
      });
    }
  }
  return checks;
}

function treePanel(groups) {
  const thermo = state.day?.thermo;
  const checks = treeChecks(thermo)
    .map(
      (item) => `<div class="check"><span class="name">${escapeHtml(item.name)}</span><p>${escapeHtml(item.detail)}</p><span class="tag ${item.hit ? "hit" : "miss"}">${item.hit ? "命中" : "未命中"}</span></div>`,
    )
    .join("");
  const stage = thermo?.stage || "";
  return `<section class="panel"><h3>判定结果</h3><p class="caption">${escapeHtml(STAGE_RULE[stage] || "判定待补录")}。阶段是${escapeHtml(STAGE_PLAIN[stage] || show(stage))}，仓位上限 ${escapeHtml(pct(capOf(thermo), 0))}。</p><div class="checks">${checks}</div>${originalBlock("tree", groups.tree)}</section>`;
}

function shortLeaders(row) {
  if (Number(row?.count) === 0) return "空档";
  const raw = plain(row?.leaders);
  const names = [...raw.matchAll(/\d{6}\s*([^\s（(；;，,]+)/g)].map((match) => match[1]);
  if (!names.length) return clip(raw, 28) || "—";
  if (names.length <= 4 && names.length === Number(row.count)) return names.join("、");
  return `${names.slice(0, 3).join("、")} 等`;
}

function plainStrategy(value) {
  return plain(value)
    .replace(/^\d+-/, "")
    .replace(/[()]/g, "，")
    .replace(/·/g, "，")
    .replace(/，+/g, "，")
    .replace(/，$/, "");
}

function ladderTable(rows) {
  const body = (rows || [])
    .map((row) => {
      const zero = Number(row.count) === 0 ? "zero" : "";
      return `<tr class="${zero}"><td>${escapeHtml(row.height)}</td><td class="num">${escapeHtml(row.count)}</td><td>${escapeHtml(show(row.promotion))}</td><td class="wrap">${escapeHtml(shortLeaders(row))}</td><td class="wrap">${escapeHtml(plainStrategy(row.strategy) || "—")}</td></tr>`;
    })
    .join("");
  return `<table><thead><tr><th>高度</th><th class="num">家数</th><th>晋级</th><th>代表</th><th>怎么处理</th></tr></thead><tbody>${body}</tbody></table>`;
}

function ladderBars(rows) {
  const max = Math.max(1, ...(rows || []).map((row) => Number(row.count) || 0));
  return `<div class="ladder-bars">${(rows || [])
    .map((row) => {
      const count = Number(row.count) || 0;
      const width = Math.round((count / max) * 100);
      return `<div class="bar-row"><span>${escapeHtml(row.height)}</span><div class="bar"><span style="width:${width}%"></span></div><span>${escapeHtml(count)}</span></div>`;
    })
    .join("")}</div>`;
}

function themeLine(groups) {
  const row = [...groups.theme].reverse().find((item) => String(item.item || "").includes("结论") && item.text);
  return row?.text ? plainRules(row.text) : "";
}

function ladderThemePanel(groups) {
  const day = state.day?.day;
  const theme = themeLine(groups);
  const sum = (day?.ladder || []).reduce((total, row) => total + (Number(row.count) || 0), 0);
  const limitUp = state.day?.thermo?.limitUp;
  const match = Number(limitUp) === sum ? `七档合计 ${sum} 家，与涨停一致。` : `七档合计 ${sum} 家，涨停 ${show(limitUp)} 家。`;
  return `<section class="panel"><h3>梯队与主线</h3><p class="caption">${escapeHtml(match)}${theme ? ` 主线：${escapeHtml(themeShort(theme))}。` : ""}</p>${ladderBars(day?.ladder)}${ladderTable(day?.ladder)}${originalBlock("ladder-theme", groups.ladder.concat(groups.theme, groups.leader))}</section>`;
}

function screenLabel(text) {
  const value = String(text || "");
  if (value.includes("待录入竞价数据")) return "待录入";
  if (value.includes("待录入竞价涨幅")) return "待录入涨幅";
  if (value.includes("竞价无成交")) return "无成交，无效";
  if (value.includes("竞价翻绿")) return "竞价翻绿，先观察";
  if (value.includes("过度放量")) return "过度放量，放弃";
  if (value.includes("严重缩量")) return "严重缩量，放弃";
  if (value.includes("量能不足")) return "量能不足，放弃";
  if (value.includes("高开超上限")) return "高开太多，放弃";
  if (value.includes("黄金达标")) return "达标";
  return plain(value) || "—";
}

function screenTone(text) {
  const value = String(text || "");
  if (!value || value.includes("待")) return "wait";
  if (value.includes("放弃") || value.includes("无效") || value.includes("空缺") || value.includes("翻绿")) return "bad";
  if (value.includes("达标") || value.includes("通过")) return "ok";
  return "";
}

function shortRole(row) {
  if (!row?.name || row.name === "—") return "席位空缺";
  const text = plain(row.role);
  if (text.includes("资金方向观察")) return "只观察，不占仓位";
  const head = text.split(/[（(]/)[0].trim();
  return head || clip(text, 16) || "—";
}

function seatScreen(row) {
  if (row?.screen) return String(row.screen);
  if (row?.auctionAmount == null || row?.auctionAmount === "") return "待录入竞价数据";
  return "";
}

function auctionSummary(seats) {
  const rows = seats || [];
  const pending = rows.filter((row) => seatScreen(row).includes("待录入")).length;
  const passed = rows.filter((row) => seatScreen(row).includes("达标")).length;
  const failed = rows.filter((row) => /放弃|无效|翻绿|不足|缩量|放量|超上限/.test(seatScreen(row))).length;
  const empty = rows.filter((row) => !row.name || row.name === "—").length;
  if (pending === rows.length) return `${rows.length - empty} 只在观察，竞价还没录入。`;
  return `达标 ${passed} 只，未通过 ${failed} 只，空缺 ${empty} 席。`;
}

function auctionTable(seats) {
  const body = (seats || [])
    .map((row) => {
      const name = row.name && row.name !== "—" ? `${row.name} ${row.code || ""}` : "席位空缺";
      return `<tr>
        <td>${escapeHtml(row.slot)}</td>
        <td>${escapeHtml(name)}</td>
        <td class="wrap">${escapeHtml(shortRole(row))}</td>
        <td class="num">${escapeHtml(signedPct(row.auctionChange))}</td>
        <td class="num">${escapeHtml(pct(row.ratio))}</td>
        <td class="wrap"><span class="status ${screenTone(seatScreen(row))}">${escapeHtml(screenLabel(seatScreen(row)))}</span></td>
        <td class="num">${escapeHtml(pct(num(row.position), 0))}</td>
      </tr>`;
    })
    .join("");
  return `<table><thead><tr><th>席位</th><th>股票</th><th>地位</th><th class="num">竞价涨幅</th><th class="num">量比</th><th>初筛</th><th class="num">计划仓位</th></tr></thead><tbody>${body}</tbody></table>`;
}

function candidatesPanel(groups) {
  return `<section class="panel"><h3>候选</h3><p class="caption">${escapeHtml(auctionSummary(state.day?.day?.auction))} 五席只作观察。缺的竞价数字显示为 —。</p>${auctionTable(state.day?.day?.auction)}${originalBlock("candidates", groups.candidates)}</section>`;
}

function scenarioCards(groups) {
  const cards = groups.nextday
    .filter((row) => /情形|剧本\s*[A-D]/.test(String(row.item || "")))
    .map((row) => `<article class="scenario"><strong>${escapeHtml(plainRules(row.item))}</strong><p>${escapeHtml(clip(plainRules(row.text), 78))}</p></article>`)
    .join("");
  return cards ? `<div class="scenarios">${cards}</div>` : `<p class="caption">次日情形待补录。</p>`;
}

function nextDayPanel(groups) {
  const watch = nextWatchShort() || nextWatch();
  return `<section class="panel"><h3>下一交易日</h3><p class="caption">${escapeHtml(watchLine(watch).replace(/。$/, ""))}</p>${scenarioCards(groups)}${originalBlock("nextday", groups.nextday.concat(groups.dragon, groups.source))}</section>`;
}

function renderOverview() {
  if (!state.day?.day) {
    return `${renderTiles()}<section class="panel empty"><h3>这一天只有温度计历史</h3><p>阶段、仓位上限和上面的数字都来自温度计。连板、竞价、总览和龙虎榜正文待补录，没有补造。</p></section>`;
  }
  const groups = groupedOverview();
  return `${renderTiles()}${conclusionPanel(groups)}${sentimentPanel(groups)}${treePanel(groups)}${ladderThemePanel(groups)}${candidatesPanel(groups)}${nextDayPanel(groups)}`;
}

function renderThermo() {
  const rows = thermoRows();
  const body = rows
    .map((row) => {
      return `<tr class="${row.date === state.date ? "selected" : ""}">
        <td>${escapeHtml(row.date)}</td>
        <td>${escapeHtml(row.turnover)}</td>
        <td>${escapeHtml(row.limitUp)}</td>
        <td>${escapeHtml(row.touch)}</td>
        <td>${escapeHtml(brokenOf(row))}</td>
        <td>${pct(sealOf(row))}</td>
        <td>${escapeHtml(row.limitDown)}</td>
        <td>${signedPct(row.limitPremium)}</td>
        <td>${signedPct(row.boardPremium)}</td>
        <td>${escapeHtml(row.boardCount)}</td>
        <td>${escapeHtml(row.highest)}</td>
        <td>${escapeHtml(row.highestName)}</td>
        <td>${escapeHtml(row.nuke)}</td>
        <td>${escapeHtml(STAGE_PLAIN[row.stage] || row.stage)}</td>
        <td>${pct(capOf(row), 0)}</td>
      </tr>`;
    })
    .join("");
  return `${renderTiles()}<section class="panel">
    <h3>市场情绪温度计</h3>
    <p class="caption">从 2026-10-28 起连续保留。炸板、封板率、仓位上限按公式显示。</p>
    <div class="table-wrap"><table>
      <thead><tr>${["日期", "成交额", "涨停", "触及", "炸板", "封板率", "跌停", "昨涨停溢价", "昨连板溢价", "连板", "最高板", "最高标的", "大面", "阶段", "仓位上限"].map((h) => `<th>${h}</th>`).join("")}</tr></thead>
      <tbody>${body}</tbody>
    </table></div>
  </section>`;
}

function renderLadder() {
  const day = state.day?.day;
  if (!day) return renderMissing("连板梯队");
  const details = day.ladder
    .map(
      (row) => `<details class="original" data-key="ladder-${escapeHtml(row.height)}"><summary>${escapeHtml(row.height)} 原文</summary><div class="original-body"><article><h4>${escapeHtml(row.leaders)}</h4><p>${escapeHtml(row.diagnosis)}</p><p>${escapeHtml(row.strategy)}</p></article></div></details>`,
    )
    .join("");
  const sum = day.ladder.reduce((total, row) => total + (Number(row.count) || 0), 0);
  const limitUp = state.day?.thermo?.limitUp;
  const match = Number(limitUp) === sum ? `七档合计 ${sum} 家，与涨停一致。` : `七档合计 ${sum} 家，涨停 ${show(limitUp)} 家。`;
  return `<section class="panel"><h3>连板梯队</h3><p class="caption">${escapeHtml(match)}空档保持 0，不补股票。</p>${ladderBars(day.ladder)}${ladderTable(day.ladder)}${details}</section>`;
}

function renderAuction() {
  const day = state.day?.day;
  if (!day) return renderMissing("早盘竞价");
  const missing = day.auction.every((row) => row.auctionChange == null && row.auctionAmount == null);
  const details = day.auction
    .map(
      (row) => `<details class="original" data-key="auction-${escapeHtml(row.slot)}"><summary>${escapeHtml(row.slot)} 原文</summary><div class="original-body"><article><h4>${escapeHtml(row.name)} ${escapeHtml(row.code)}</h4><p>${escapeHtml(row.role)}</p><p>${escapeHtml(row.yesterday)}</p><p>稳住：${escapeHtml(row.hold)}　图形：${escapeHtml(row.pattern)}</p><p>${escapeHtml(row.confirm)}</p><p>${escapeHtml(row.order)}</p><p>${escapeHtml(row.note)}</p></article></div></details>`,
    )
    .join("");
  const cap = state.day?.computed?.position ?? capOf(state.day?.thermo);
  return `<section class="panel"><h3>早盘竞价</h3><p class="caption">下一交易日开盘前看这张表。${escapeHtml(auctionSummary(day.auction))}${missing ? " 竞价涨幅和竞价额还没有，表里显示 —。" : " 先看初筛结果。"}计划仓位都是 ${escapeHtml(pct(cap, 0))}。</p>${auctionTable(day.auction)}${details}<details class="original" data-key="auction-note"><summary>查看筛选说明原文</summary><div class="original-body"><article><p>${escapeHtml(day.auctionTitle)}</p><p>${escapeHtml(day.auctionNote)}</p></article></div></details></section>`;
}

function renderDragon() {
  const day = state.day?.day;
  if (!day) return renderMissing("龙虎榜");
  const body = day.dragon
    .map((row) => {
      const conclusion = String(row.conclusion || "");
      const gap = /不可确认|数据缺口|未取/.test(conclusion);
      const tone = gap ? "wait" : conclusion.includes("⛔") || conclusion.includes("不成立") ? "bad" : conclusion.includes("✅") ? "ok" : conclusion.includes("⚠") || conclusion.includes("弱") ? "wait" : "";
      const label = gap ? "缺口" : tone === "bad" ? "不成立" : tone === "ok" ? "通过" : tone === "wait" ? "留意" : "记录";
      return `<tr><td class="wrap">${escapeHtml(plain(row.item))}</td><td><span class="status ${tone}">${label}</span></td><td class="wrap">${escapeHtml(plainRules(row.conclusion) || "—")}</td></tr>`;
    })
    .join("");
  const original = day.dragon
    .map((row) => `<article><h4>${escapeHtml(row.item)}</h4><p>${escapeHtml(row.confirmed)}</p><p>${escapeHtml(row.process)}</p><p>${escapeHtml(row.conclusion)}</p></article>`)
    .join("");
  return `<section class="panel"><h3>龙虎榜</h3><p class="caption">先看结论。营业部明细没取到的，原文里仍写不可确认。</p><table><thead><tr><th>检查</th><th>结果</th><th>结论</th></tr></thead><tbody>${body}</tbody></table><details class="original" data-key="dragon-all"><summary>查看原文</summary><div class="original-body"><article><p>${escapeHtml(day.dragonTitle)}</p></article>${original}</div></details></section>`;
}

function renderMissing(name) {
  return `<section class="panel empty"><h3>${escapeHtml(name)}待补录</h3><p>这一天只有温度计历史。正文没有补造。</p></section>`;
}

function renderPanel() {
  if (state.tab === "thermo") return renderThermo();
  if (state.tab === "ladder") return renderLadder();
  if (state.tab === "auction") return renderAuction();
  if (state.tab === "dragon") return renderDragon();
  return renderOverview();
}

function renderTabs() {
  const nav = document.getElementById("tabs");
  nav.innerHTML = "";
  for (const [id, label] of TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.className = state.tab === id ? "active" : "";
    button.addEventListener("click", () => {
      state.tab = id;
      render();
    });
    nav.appendChild(button);
  }
}

function openKeys() {
  return [...document.querySelectorAll("details[open]")].map((node) => node.dataset.key).filter(Boolean);
}

function restoreOpen(keys) {
  for (const key of keys) {
    const node = document.querySelector(`details[data-key="${CSS.escape(key)}"]`);
    if (node) node.open = true;
  }
}

async function refresh(nextDate) {
  const keepScroll = !nextDate || nextDate === state.date;
  const book = await invoke("book");
  const chosen = nextDate || state.date || book.latest;
  const day = await invoke("day", { date: chosen });
  state.book = book;
  state.date = chosen;
  state.day = day;
  render({ keepScroll });
}

function render(options = {}) {
  const keepScroll = Boolean(options.keepScroll);
  const pageY = keepScroll ? window.scrollY : 0;
  const table = document.querySelector(".table-wrap");
  const tableY = keepScroll && table ? table.scrollTop : 0;
  const opened = keepScroll ? openKeys() : [];
  const select = document.getElementById("trade-date");
  const dates = [...(state.book?.dates ?? [])].reverse();
  select.innerHTML = dates
    .map((item) => {
      const suffix = state.book.dayDates.includes(item) ? "" : " · 仅温度计";
      return `<option value="${item}" ${item === state.date ? "selected" : ""}>${item}${suffix}</option>`;
    })
    .join("");
  renderDecision();
  renderTabs();
  document.getElementById("panel").innerHTML = renderPanel();
  const issues = state.day?.issues ?? [];
  const box = document.getElementById("issues");
  const list = document.getElementById("issue-list");
  box.hidden = issues.length === 0;
  list.innerHTML = issues.map((issue) => `<li class="${issue.level}">${escapeHtml(issue.message)}</li>`).join("");
  restoreOpen(opened);
  window.scrollTo(0, pageY);
  const nextTable = document.querySelector(".table-wrap");
  if (nextTable) nextTable.scrollTop = tableY;
}

document.getElementById("trade-date").addEventListener("change", (event) => {
  refresh(event.target.value).catch(showError);
});

document.getElementById("export-btn").addEventListener("click", async () => {
  try {
    const result = await invoke("export_review", { date: state.date });
    if (!result.canceled) {
      document.getElementById("data-hint").textContent = `已导出 ${result.filename}`;
    }
  } catch (error) {
    showError(error);
  }
});

function showError(error) {
  const node = document.getElementById("error");
  node.hidden = false;
  node.textContent = error instanceof Error ? error.message : String(error);
}

refresh()
  .then(() => invoke("data_dir"))
  .then((dir) => {
    document.getElementById("data-hint").textContent = `本机数据：${dir}`;
  })
  .catch(showError);

document.addEventListener("keydown", (event) => {
  const index = ["1", "2", "3", "4", "5"].indexOf(event.key);
  if (index < 0 || event.metaKey || event.ctrlKey || event.altKey) return;
  state.tab = TABS[index][0];
  render();
});

setInterval(() => {
  refresh().catch(() => undefined);
}, 4000);
