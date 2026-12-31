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

const state = { book: null, day: null, date: "", tab: "overview", calendarMonth: "", dragonView: "", dragonViewDate: "", dragonKind: "all", dragonQuery: "" };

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

function escapeAttr(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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

function signTone(value) {
  const n = num(value);
  if (n === null || n === 0) return "";
  return n > 0 ? "rise" : "fall";
}

function deltaText(current, previous, kind) {
  const now = num(current);
  const before = num(previous);
  if (now === null || before === null) return { text: "较上日 —", tone: "" };
  const diff = now - before;
  let text = "";
  if (kind === "pct") text = `${diff > 0 ? "+" : ""}${(diff * 100).toFixed(2)} 个百分点`;
  else if (kind === "rate") text = `${diff > 0 ? "+" : ""}${(diff * 100).toFixed(2)}%`;
  else text = `${diff > 0 ? "+" : ""}${diff.toFixed(kind === "money" ? 2 : 0)}`;
  return { text: `较上日 ${text}`, tone: signTone(diff) };
}

function tile(label, value, delta, valueTone = "", blockTone = valueTone) {
  const change = delta ? `<span class="delta ${delta.tone}">${escapeHtml(delta.text)}</span>` : "";
  const block = blockTone ? ` ${blockTone}` : "";
  return `<div class="tile${block}"><dt>${escapeHtml(label)}</dt><dd class="${valueTone}">${escapeHtml(value)}${change}</dd></div>`;
}

function renderDecision() {
  const thermo = state.day?.thermo;
  const stage = thermo?.stage || "";
  const cap = state.day?.computed?.position ?? capOf(thermo);
  const watch = nextWatchShort();
  const dayReady = Boolean(state.day?.day);
  const decision = document.getElementById("decision");
  decision.classList.remove("loading");
  decision.innerHTML = `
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
    ${tile("涨停", show(thermo.limitUp), deltaText(thermo.limitUp, prev?.limitUp, "count"), "rise")}
    ${tile("跌停", show(thermo.limitDown), deltaText(thermo.limitDown, prev?.limitDown, "count"), "fall")}
    ${tile("封板率", pct(sealOf(thermo)), deltaText(sealOf(thermo), sealOf(prev), "pct"))}
    ${tile("成交额", thermo.turnover == null ? "—" : `${thermo.turnover} 亿`, deltaText(thermo.turnover, prev?.turnover, "money"))}
    ${tile("昨涨停溢价", signedPct(thermo.limitPremium), deltaText(thermo.limitPremium, prev?.limitPremium, "rate"), signTone(thermo.limitPremium))}
    ${tile("昨连板溢价", signedPct(thermo.boardPremium), deltaText(thermo.boardPremium, prev?.boardPremium, "rate"), signTone(thermo.boardPremium))}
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
  const signedLabels = new Set(["昨涨停溢价", "昨连板溢价"]);
  const body = rows
    .map(([label, today, yesterday]) => {
      const todayTone = signedLabels.has(label) ? signTone(label === "昨涨停溢价" ? thermo?.limitPremium : thermo?.boardPremium) : "";
      const prevTone = signedLabels.has(label) ? signTone(label === "昨涨停溢价" ? prev?.limitPremium : prev?.boardPremium) : "";
      return `<tr><td>${escapeHtml(label)}</td><td class="num ${todayTone}">${escapeHtml(today)}</td><td class="num ${prevTone}">${escapeHtml(yesterday)}</td></tr>`;
    })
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
        <td class="num ${signTone(row.auctionChange)}">${escapeHtml(signedPct(row.auctionChange))}</td>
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
    return `${renderTiles()}<section class="panel empty"><p class="empty-kicker">待补录</p><h3>这一天只有温度计历史</h3><p>阶段、仓位上限和上面的数字都来自温度计。连板、竞价、总览和龙虎榜正文待补录，没有补造。</p></section>`;
  }
  const groups = groupedOverview();
  return `${renderTiles()}${conclusionPanel(groups)}${sentimentPanel(groups)}${treePanel(groups)}${ladderThemePanel(groups)}${candidatesPanel(groups)}${nextDayPanel(groups)}`;
}

function chartPath(points) {
  return points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
}

function thermoChart(rows, selected) {
  if (!rows.length) {
    return `<section class="panel empty chart-panel"><p class="empty-kicker">待补录</p><h3>温度计历史还没有</h3><p>没有历史数字，走势图不画。缺的数据保持待补录。</p></section>`;
  }
  const width = 920;
  const height = 248;
  const pad = { left: 40, right: 18, top: 18, bottom: 32 };
  const values = rows.flatMap((row) => [num(row.limitUp), num(row.limitDown)]).filter((value) => value !== null);
  if (values.length < 2) {
    return `<section class="panel empty chart-panel"><p class="empty-kicker">待补录</p><h3>走势还画不出来</h3><p>涨停或跌停的历史不足。缺的数字保持原样，不补造。</p></section>`;
  }
  const max = Math.max(10, ...values);
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const xOf = (index) => pad.left + (rows.length === 1 ? innerW / 2 : (index / (rows.length - 1)) * innerW);
  const yOf = (value) => pad.top + innerH - (value / max) * innerH;
  const series = (key) =>
    rows
      .map((row, index) => {
        const value = num(row[key]);
        if (value === null) return null;
        return { x: xOf(index), y: yOf(value), date: row.date, value };
      })
      .filter(Boolean);
  const up = series("limitUp");
  const down = series("limitDown");
  const selectedIndex = rows.findIndex((row) => row.date === selected);
  const selectedRow = selectedIndex >= 0 ? rows[selectedIndex] : null;
  const selectedNote = selectedRow
    ? `当前日 ${selectedRow.date}：涨停 ${show(selectedRow.limitUp)}，跌停 ${show(selectedRow.limitDown)}。`
    : "";
  const ticks = [0, 0.5, 1].map((ratio) => {
    const value = Math.round(max * ratio);
    const y = yOf(value);
    return `<line class="grid" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(1)}"></line><text class="axis" x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${value}</text>`;
  });
  const labelIndexes = [...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1, selectedIndex].filter((index) => index >= 0))];
  const labels = labelIndexes
    .map((index) => `<text class="axis" x="${xOf(index).toFixed(1)}" y="${height - 8}" text-anchor="middle">${escapeHtml(rows[index].date.slice(5))}</text>`)
    .join("");
  const mark =
    selectedIndex >= 0
      ? `<line class="mark" x1="${xOf(selectedIndex).toFixed(1)}" y1="${pad.top}" x2="${xOf(selectedIndex).toFixed(1)}" y2="${pad.top + innerH}"></line>`
      : "";
  const dots = (points, klass) =>
    points
      .filter((point) => point.date === selected)
      .map((point) => `<circle class="${klass}" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="3.5"><title>${escapeHtml(point.date)} ${point.value}</title></circle>`)
      .join("");
  return `<section class="panel chart-panel">
    <div class="chart-head">
      <div>
        <h3>涨停与跌停走势</h3>
        <p class="caption">从 ${escapeHtml(rows[0].date)} 到 ${escapeHtml(rows[rows.length - 1].date)}。红线是涨停家数，绿线是跌停家数。竖线标出当前交易日。${escapeHtml(selectedNote)}纵轴按已保存的最大家数绘制，不改数字。</p>
      </div>
      <div class="legend"><span class="rise"><i></i>涨停</span><span class="fall"><i></i>跌停</span></div>
    </div>
    <svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="涨停与跌停历史走势">
      ${ticks.join("")}
      ${mark}
      <path class="line-up" d="${chartPath(up)}"></path>
      <path class="line-down" d="${chartPath(down)}"></path>
      ${dots(up, "dot-up")}
      ${dots(down, "dot-down")}
      ${labels}
    </svg>
  </section>`;
}

function renderThermo() {
  const rows = thermoRows();
  const body = rows
    .map((row) => {
      return `<tr class="${row.date === state.date ? "selected" : ""}">
        <td>${escapeHtml(row.date)}</td>
        <td class="num">${escapeHtml(show(row.turnover))}</td>
        <td class="num">${escapeHtml(show(row.limitUp))}</td>
        <td class="num">${escapeHtml(show(row.touch))}</td>
        <td class="num">${escapeHtml(show(brokenOf(row)))}</td>
        <td class="num">${pct(sealOf(row))}</td>
        <td class="num">${escapeHtml(show(row.limitDown))}</td>
        <td class="num ${signTone(row.limitPremium)}">${signedPct(row.limitPremium)}</td>
        <td class="num ${signTone(row.boardPremium)}">${signedPct(row.boardPremium)}</td>
        <td class="num">${escapeHtml(show(row.boardCount))}</td>
        <td class="num">${escapeHtml(show(row.highest))}</td>
        <td>${escapeHtml(show(row.highestName))}</td>
        <td>${escapeHtml(show(row.nuke))}</td>
        <td>${escapeHtml(STAGE_PLAIN[row.stage] || row.stage)}</td>
        <td class="num">${pct(capOf(row), 0)}</td>
      </tr>`;
    })
    .join("");
  const table = rows.length
    ? `<section class="panel">
    <h3>市场情绪温度计</h3>
    <p class="caption">从 2026-10-28 起连续保留。炸板、封板率、仓位上限按公式显示。正数和上涨用红色，负数和下跌用绿色。</p>
    <div class="table-wrap"><table class="thermo-table">
      <thead><tr>${["日期", "成交额", "涨停", "触及", "炸板", "封板率", "跌停", "昨涨停溢价", "昨连板溢价", "连板", "最高板", "最高标的", "大面", "阶段", "仓位上限"].map((h) => `<th>${h}</th>`).join("")}</tr></thead>
      <tbody>${body}</tbody>
    </table></div>
  </section>`
    : `<section class="panel empty"><p class="empty-kicker">待补录</p><h3>温度计表格还没有</h3><p>历史行待补录。没有的数字不补造。</p></section>`;
  return `${renderTiles()}${thermoChart(rows, state.date)}${table}`;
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

const SEAT_KIND_LABEL = { youzi: "游资", institution: "机构", quant: "量化", other: "其他" };
const DRAGON_VIEWS = [
  ["seats", "席位榜"],
  ["stocks", "个股榜 TOP"],
  ["quality", "成色拆解"],
  ["aliases", "游资对照表"],
];
const DRAGON_KINDS = [
  ["all", "全部"],
  ["youzi", "游资"],
  ["institution", "机构"],
  ["quant", "量化"],
];

function seatKind(value) {
  return SEAT_KIND_LABEL[value] ? value : "other";
}

// 展示层映射：原始营业部名 → 知名游资称呼。存储数据不改。
function seatInfo(name, storedKind) {
  if (window.SeatAliases) return window.SeatAliases.resolveSeat(name, storedKind);
  const raw = String(name ?? "");
  return { raw, alias: raw, group: raw, kind: seatKind(storedKind), matched: false };
}

function seatTitleAttr(info) {
  const title = window.SeatAliases ? window.SeatAliases.seatTitle(info) : info.raw;
  return title ? ` title="${escapeHtml(title).replaceAll('"', "&quot;")}"` : "";
}

function seatSearchHit(name, storedKind) {
  const info = seatInfo(name, storedKind);
  return matchesQuery(info.raw) || matchesQuery(info.alias) || matchesQuery(info.group);
}

function boardOf(day) {
  const board = day?.dragonBoard;
  if (!board || typeof board !== "object" || Array.isArray(board)) return null;
  const seats = Array.isArray(board.seats) ? board.seats.filter((seat) => seat && seat.name) : [];
  const stocks = Array.isArray(board.stocks) ? board.stocks.filter((stock) => stock && stock.name) : [];
  if (!seats.length && !stocks.length) return null;
  return { seats, stocks, derived: seats.length === 0 };
}

function hasDragonBoard(day) {
  return Boolean(boardOf(day));
}

// 只写了个股榜时，按席位名反向聚合成席位榜。
// 席位榜：同一知名游资名下的多个营业部合并成一行；未命中的营业部按原始全名各自成行。
function mergeSeatsByAlias(seats) {
  const map = new Map();
  for (const seat of seats) {
    if (!seat || !seat.name) continue;
    const info = seatInfo(seat.name, seat.kind);
    if (!map.has(info.group)) map.set(info.group, { name: info.alias, kind: info.kind, info, rawNames: [], trades: [] });
    const group = map.get(info.group);
    if (!group.rawNames.includes(seat.name)) group.rawNames.push(seat.name);
    for (const trade of Array.isArray(seat.trades) ? seat.trades : []) {
      if (!trade) continue;
      group.trades.push({ ...trade, branch: trade.branch || seat.name });
    }
  }
  return [...map.values()];
}

function boardSeats(board) {
  if (!board.derived) return mergeSeatsByAlias(board.seats);
  const map = new Map();
  for (const stock of board.stocks) {
    for (const seat of Array.isArray(stock.seats) ? stock.seats : []) {
      if (!seat || !seat.name) continue;
      const info = seatInfo(seat.name, seat.kind);
      if (!map.has(info.group)) map.set(info.group, { name: info.alias, kind: info.kind, info, rawNames: [], trades: [] });
      const group = map.get(info.group);
      if (!group.rawNames.includes(seat.name)) group.rawNames.push(seat.name);
      group.trades.push({
        branch: seat.name,
        stock: stock.name,
        code: stock.code,
        net: seat.net,
        isThreeDay: Boolean(seat.isThreeDay),
      });
    }
  }
  return [...map.values()];
}

// 只写了席位榜时，按股票反向聚合成个股榜（没有排名和涨跌幅，显示 —）。
function boardStocks(board) {
  if (board.stocks.length) return board.stocks;
  const map = new Map();
  for (const seat of board.seats) {
    for (const trade of Array.isArray(seat.trades) ? seat.trades : []) {
      if (!trade || !trade.stock) continue;
      const key = trade.code || trade.stock;
      if (!map.has(key)) map.set(key, { rank: null, name: trade.stock, code: trade.code, changePct: null, seats: [] });
      map.get(key).seats.push({ name: trade.branch || seat.name, kind: seat.kind, net: trade.net, isThreeDay: Boolean(trade.isThreeDay) });
    }
  }
  return [...map.values()];
}

function netNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function trimZeros(text) {
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

// net 以万元为单位：绝对值 >= 10000 万显示为亿。
function formatNet(value, signed = true) {
  const n = netNumber(value);
  if (n === null) return "—";
  const abs = Math.abs(n);
  const body = abs >= 10000 ? `${trimZeros((abs / 10000).toFixed(2))}亿` : `${trimZeros(abs.toFixed(2))}万`;
  const sign = n < 0 ? "-" : n > 0 && signed ? "+" : "";
  return `${sign}${body}`;
}

function netTone(value) {
  const n = netNumber(value);
  if (n === null || n === 0) return "flat";
  return n > 0 ? "rise" : "fall";
}

function kindTag(kind) {
  const key = seatKind(kind);
  return `<span class="kind-tag ${key}">${SEAT_KIND_LABEL[key]}</span>`;
}

function threeDayTag(flag) {
  return flag ? `<span class="three-day">(三日)</span>` : "";
}

function currentDragonView() {
  if (state.dragonView && state.dragonViewDate === state.date) return state.dragonView;
  return hasDragonBoard(state.day?.day) ? "seats" : "quality";
}

function dragonSummary(board) {
  const seats = boardSeats(board);
  const stocks = boardStocks(board);
  const counts = { youzi: 0, institution: 0, quant: 0, other: 0 };
  let top = null;
  let instNet = 0;
  let instKnown = 0;
  for (const seat of seats) {
    const kind = seatKind(seat.kind);
    counts[kind] += 1;
    const trades = Array.isArray(seat.trades) ? seat.trades : [];
    const nets = trades.map((trade) => netNumber(trade.net)).filter((n) => n !== null);
    const total = nets.length ? nets.reduce((sum, n) => sum + n, 0) : null;
    if (total !== null && (top === null || total > top.total)) top = { name: seat.name, kind, total };
    if (kind === "institution" && total !== null) {
      instNet += total;
      instKnown += 1;
    }
  }
  const breakdown = ["youzi", "quant", "institution", "other"]
    .filter((kind) => counts[kind] > 0)
    .map((kind) => `${SEAT_KIND_LABEL[kind]} ${counts[kind]}`)
    .join(" · ");
  const inst = counts.institution
    ? `<b class="${netTone(instNet)}">${escapeHtml(formatNet(instNet))}</b><small>${counts.institution} 个机构席位合计${instKnown < counts.institution ? "（部分净额缺失）" : ""}</small>`
    : `<b class="flat">未单列</b><small>本日明细中没有机构席位</small>`;
  return `<div class="board-summary">
    <div class="board-stat"><span>上榜席位</span><b>${seats.length}</b><small>${escapeHtml(breakdown || "—")}${board.derived ? " · 由个股榜归并" : ""}</small></div>
    <div class="board-stat"><span>上榜个股</span><b>${stocks.length}</b><small>${board.stocks.length ? "个股榜收录" : "由席位榜归并"}</small></div>
    <div class="board-stat"><span>净流入最大席位</span><b class="${top ? netTone(top.total) : "flat"}">${top ? `${escapeHtml(top.name)} ${escapeHtml(formatNet(top.total))}` : "—"}</b><small>按该席位当日各笔净额合计</small></div>
    <div class="board-stat"><span>机构动向</span>${inst}</div>
  </div>`;
}

function dragonToolbar(view) {
  const seg = DRAGON_VIEWS.map(([id, label]) => `<button type="button" role="tab" data-dragon-view="${id}" aria-selected="${view === id ? "true" : "false"}" class="${view === id ? "active" : ""}">${label}</button>`).join("");
  const views = `<div class="seg" role="tablist" aria-label="龙虎榜视图">${seg}</div>`;
  if (view === "quality") return `<div class="board-toolbar">${views}</div>`;
  const kinds = DRAGON_KINDS.map(([id, label]) => `<button type="button" data-dragon-kind="${id}" aria-pressed="${state.dragonKind === id ? "true" : "false"}" class="${state.dragonKind === id ? "active" : ""}">${label}</button>`).join("");
  const placeholder = view === "aliases" ? "搜索游资称呼或营业部" : "搜索股票或席位";
  const query = state.dragonQuery ?? "";
  return `<div class="board-toolbar">
    ${views}
    <div class="board-filters">
      <div class="seg kinds" role="group" aria-label="席位类型">${kinds}</div>
      <div class="board-search-wrap">
        <input id="dragon-search" class="board-search" type="text" placeholder="${placeholder}" value="${escapeAttr(query)}" aria-label="${placeholder}" aria-controls="dragon-results" autocomplete="off" spellcheck="false" title="多个关键词用空格分隔；按 Esc 清空" />
        <button type="button" class="search-clear" aria-label="清空搜索" title="清空搜索（Esc）"${query ? "" : " hidden"}>×</button>
      </div>
    </div>
  </div>`;
}

function dragonQueryTerms() {
  const terms = String(state.dragonQuery ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  return terms.length > 1 ? terms : [];
}

function matchesQuery(text) {
  const query = state.dragonQuery.trim().toLowerCase();
  if (!query) return true;
  const value = String(text ?? "").toLowerCase();
  const terms = dragonQueryTerms();
  if (terms.length) return terms.every((term) => value.includes(term));
  return value.includes(query);
}

function termHit(term, values) {
  return values.some((value) => String(value ?? "").toLowerCase().includes(term));
}

function seatSearchValues(name, storedKind) {
  const info = seatInfo(name, storedKind);
  return [info.raw, info.alias, info.group];
}

function dragonMatchCount(count, unit) {
  if (!state.dragonQuery.trim() && state.dragonKind === "all") return "";
  return `<span class="dragon-match-count" role="status" aria-live="polite">匹配 ${count} ${unit}</span>`;
}

function kindAllowed(kind) {
  return state.dragonKind === "all" || seatKind(kind) === state.dragonKind;
}

function filterEmpty(text) {
  return `<div class="board-empty small"><p class="empty-kicker">无匹配</p><p>${escapeHtml(text)}</p></div>`;
}

function netFlowCell(entries, unit = "个席位") {
  const nets = entries
    .map((entry) => {
      const value = entry?.net;
      if (typeof value !== "number" && typeof value !== "string") return null;
      if (typeof value === "string" && value.trim() === "") return null;
      return netNumber(value);
    })
    .filter((n) => n !== null);
  // 消除十进制金额累加产生的浮点尾差。
  const sum = (values) => Number(values.reduce((total, n) => total + n, 0).toFixed(8)) || 0;
  const buys = nets.filter((n) => n > 0);
  const sells = nets.filter((n) => n < 0);
  const total = nets.length ? sum(nets) : null;
  const tone = netTone(total);
  const buyTotal = sum(buys);
  const sellTotal = sum(sells);
  const title = `全部 ${entries.length} ${unit}合计：买入合计 ${formatNet(buyTotal)}，卖出合计 ${formatNet(sellTotal)}，净额 ${formatNet(total)}` +
    (nets.length < entries.length ? `（${entries.length - nets.length} ${unit === "笔" ? "笔" : "个席位"}净额缺失，未计入）` : "");
  let detail = "";
  if (unit === "笔") detail = `${entries.length} 笔`;
  else if (total !== null) detail = total > 0 ? "净流入" : total < 0 ? "净流出" : "持平";
  return `<div class="fund-flow" title="${escapeAttr(title)}" data-net="${total === null ? "" : total}"><b class="fund-flow-value ${tone}">${escapeHtml(formatNet(total))}</b>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</div>`;
}

function renderSeatBoard(board) {
  const seats = boardSeats(board);
  const query = state.dragonQuery.trim();
  const rows = [];
  for (const seat of seats) {
    if (!kindAllowed(seat.kind)) continue;
    const trades = Array.isArray(seat.trades) ? seat.trades : [];
    const rawNames = Array.isArray(seat.rawNames) && seat.rawNames.length ? seat.rawNames : [seat.name];
    const terms = dragonQueryTerms();
    let seatHit;
    let shown;
    if (terms.length) {
      const seatValues = [seat.name, ...rawNames.flatMap((raw) => seatSearchValues(raw, seat.kind))];
      seatHit = terms.every((term) => termHit(term, seatValues));
      shown = seatHit ? trades : trades.filter((trade) => terms.every((term) => termHit(term, seatValues) || termHit(term, [trade.stock, trade.code])));
    } else {
      seatHit = matchesQuery(seat.name) || rawNames.some((raw) => seatSearchHit(raw, seat.kind));
      shown = seatHit ? trades : trades.filter((trade) => matchesQuery(trade.stock) || matchesQuery(trade.code));
    }
    if (query && !seatHit && !shown.length) continue;
    const chips = shown
      .map((trade) => {
        const branch = trade.branch || rawNames[0];
        const info = seatInfo(branch, seat.kind);
        const branchTitle = rawNames.length > 1 || info.alias !== info.raw ? ` title="${escapeHtml(`营业部：${branch}`).replaceAll('"', "&quot;")}"` : "";
        return `<span class="trade-chip"${branchTitle}><span class="trade-stock">${escapeHtml(trade.stock)}</span>${threeDayTag(trade.isThreeDay)}<span class="trade-net ${netTone(trade.net)}">${escapeHtml(formatNet(trade.net, false))}</span></span>`;
      })
      .join("");
    const headInfo = seat.info || seatInfo(rawNames[0], seat.kind);
    const branchCount = rawNames.filter((raw) => raw !== seat.name).length;
    const merged = branchCount > 1 ? `<span class="seat-branches">${branchCount} 个营业部合并</span>` : "";
    const nameTitle = headInfo.matched || rawNames.length > 1 ? ` title="${escapeHtml([`原营业部：${rawNames.join("；")}`, headInfo.style ? `风格：${headInfo.style}` : "", headInfo.risk ? `风险：${headInfo.risk}` : ""].filter(Boolean).join("\n")).replaceAll('"', "&quot;")}"` : "";
    rows.push(`<div class="seat-row">
      <div class="seat-name"><strong class="${headInfo.matched ? "alias-name" : "branch-name"}"${nameTitle}>${escapeHtml(seat.name)}</strong>${kindTag(seat.kind)}${merged}</div>
      ${netFlowCell(trades, "笔")}
      <div class="seat-trades">${chips || `<span class="muted">—</span>`}</div>
    </div>`);
  }
  const legend = `<div class="board-legend"><span><i class="rise"></i>净流入</span><span><i class="fall"></i>净流出</span><span><span class="three-day">(三日)</span>三日榜</span>${board.derived ? "<span>席位由个股榜归并</span>" : ""}${dragonMatchCount(rows.length, "个席位")}</div>`;
  const body = rows.length ? `<div class="seat-board"><div class="seat-head"><span>席位</span><span class="fund-flow-head">资金动向</span><span>当日买卖个股（含金额）</span></div>${rows.join("")}</div>` : filterEmpty("当前筛选条件下没有席位。换一个类型或清空搜索。");
  return `${legend}${body}`;
}

function renderStockBoard(board) {
  const stocks = boardStocks(board);
  const query = state.dragonQuery.trim();
  const rows = [];
  stocks.forEach((stock, index) => {
    const seats = Array.isArray(stock.seats) ? stock.seats : [];
    const terms = dragonQueryTerms();
    const stockHit = matchesQuery(stock.name) || matchesQuery(stock.code);
    let shown = seats.filter((seat) => seat && seat.name && kindAllowed(seatInfo(seat.name, seat.kind).kind));
    if (terms.length && !stockHit) {
      shown = shown.filter((seat) => {
        const values = seatSearchValues(seat.name, seat.kind);
        return terms.every((term) => termHit(term, [stock.name, stock.code]) || termHit(term, values));
      });
    } else if (query && !stockHit) shown = shown.filter((seat) => seatSearchHit(seat.name, seat.kind));
    if (state.dragonKind !== "all" && !shown.length) return;
    if (query && !stockHit && !shown.length) return;
    const rankLabel = stock.rank === null ? "—" : String(stock.rank ?? index + 1).padStart(2, "0");
    const pctValue = netNumber(stock.changePct);
    const chips = shown
      .map((seat) => {
        const info = seatInfo(seat.name, seat.kind);
        return `<span class="trade-chip seat-chip ${seatKind(info.kind)}${info.matched ? " mapped" : " unmapped"}"${seatTitleAttr(info)}><span class="trade-stock">${escapeHtml(info.alias)}</span>${threeDayTag(seat.isThreeDay)}<span class="trade-net ${netTone(seat.net)}">${escapeHtml(formatNet(seat.net))}</span></span>`;
      })
      .join("");
    rows.push(`<div class="stock-row">
      <div class="stock-rank">${rankLabel}</div>
      <div class="stock-id"><strong>${escapeHtml(stock.name)}</strong><span class="stock-meta"><span>${escapeHtml(show(stock.code))}</span><b class="${netTone(pctValue)}">${escapeHtml(signedPct(pctValue))}</b></span></div>
      ${netFlowCell(seats)}
      <div class="stock-seats">${chips || `<span class="muted">—</span>`}</div>
    </div>`);
  });
  const legend = `<div class="board-legend"><span><i class="rise"></i>净买入</span><span><i class="fall"></i>净卖出</span><span>席位按榜单原序列出</span>${board.stocks.length ? "" : "<span>由席位榜归并，排名与涨跌幅待补录</span>"}${dragonMatchCount(rows.length, "只")}</div>`;
  const body = rows.length ? `<div class="stock-board"><div class="stock-head"><span>排名</span><span>股票名称</span><span class="fund-flow-head">资金动向</span><span>席位（买方 · 卖方）</span></div>${rows.join("")}</div>` : filterEmpty("当前筛选条件下没有个股。换一个类型或清空搜索。");
  return `${legend}${body}`;
}

const ALIAS_KIND_LABEL = { youzi: "游资", institution: "机构", quant: "量化", other: "其他/北向" };

function renderAliasTable() {
  const all = window.SeatAliases ? window.SeatAliases.entries() : [];
  const query = state.dragonQuery.trim().toLowerCase();
  const rows = [];
  for (const entry of all) {
    if (state.dragonKind !== "all" && entry.kind !== state.dragonKind) continue;
    const hay = [entry.alias, entry.person, entry.style, entry.risk, entry.tier, ...(entry.names || []), ...entry.seats.map((s) => s.label), ...(entry.rules || []).flatMap((r) => [r.broker, ...(r.keywords || [])])].join(" ").toLowerCase();
    if (query && !matchesQuery(hay)) continue;
    const seats = entry.seats
      .map((s) => `<div class="alias-seat"><span class="alias-role">${escapeHtml(s.role)}</span><span>${escapeHtml(s.label)}</span>${s.note ? `<small>${escapeHtml(s.note)}</small>` : ""}</div>`)
      .join("");
    const source = escapeHtml(entry.source === "excel" ? "对照表" : entry.source === "screenshot" ? "12-29 截图" : (entry.source || ""));
    rows.push(`<tr>
      <td class="alias-name-cell"><strong>${escapeHtml(entry.alias)}</strong><span class="kind-tag ${escapeHtml(entry.kind)}">${ALIAS_KIND_LABEL[entry.kind] || "其他"}</span><small>${source}${entry.no ? ` · 第${entry.no}条` : ""}</small></td>
      <td class="wrap">${escapeHtml(entry.person || "—")}</td>
      <td class="wrap alias-seats">${seats}</td>
      <td class="wrap">${escapeHtml(entry.style || "—")}</td>
      <td>${escapeHtml(entry.risk && entry.risk !== "—" ? entry.risk : "—")}</td>
    </tr>`);
  }
  const legend = `<div class="board-legend"><span>共 ${all.length} 个称呼：保存在本地复盘数据中，可通过 MCP 新增、修改和删除。</span><span>匹配同时要求券商（含合并更名）和营业部关键词；未收录的营业部在龙虎榜保留全名。</span>${dragonMatchCount(rows.length, "条")}</div>`;
  const body = rows.length
    ? `<div class="table-wrap alias-wrap"><table class="alias-table"><thead><tr><th>游资称呼</th><th>真实姓名/帮派</th><th>对应席位</th><th>操作风格</th><th>风险等级</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`
    : filterEmpty("对照表里没有匹配的游资或营业部。");
  return `${legend}${body}`;
}

function renderBoardMissing(view) {
  const label = view === "stocks" ? "个股榜" : "席位榜";
  return `<div class="board-empty"><p class="empty-kicker">待补录</p><h3>${escapeHtml(state.date)} ${label}待补录</h3><p>这一天还没有游资、机构席位明细和上榜个股数据，没有补造。原有的龙虎榜成色拆解在「成色拆解」里。</p></div>`;
}

function renderDragonQuality(day) {
  if (!Array.isArray(day.dragon)) {
    return `<div class="board-empty"><p class="empty-kicker">待补录</p><h3>龙虎榜成色拆解待补录</h3><p>这一天还没有成色拆解正文，没有补造。</p></div>`;
  }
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
  return `<table><thead><tr><th>检查</th><th>结果</th><th>结论</th></tr></thead><tbody>${body}</tbody></table><details class="original" data-key="dragon-all"><summary>查看原文</summary><div class="original-body"><article><p>${escapeHtml(day.dragonTitle)}</p></article>${original}</div></details>`;
}

function dragonResults() {
  const day = state.day?.day;
  if (!day) return renderMissing("龙虎榜");
  const board = boardOf(day);
  const view = currentDragonView();
  let content = "";
  let summary = "";
  if (view === "quality") {
    content = renderDragonQuality(day);
  } else if (view === "aliases") {
    content = renderAliasTable();
  } else if (!board) {
    content = renderBoardMissing(view);
  } else {
    summary = dragonSummary(board);
    content = view === "stocks" ? renderStockBoard(board) : renderSeatBoard(board);
  }
  return `${summary}${content}`;
}

function dragonCaption(view, board) {
  const caption = view === "aliases"
    ? `<p class="caption">营业部与知名游资的本地对照。龙虎榜按它显示游资称呼，原始营业部名称仍保留在数据里。</p>`
    : board
    ? `<p class="caption">席位榜看各游资、机构当日买卖了哪些股票；个股榜看每只上榜股票背后的席位。金额为净额。知名席位显示游资称呼，悬停可看原营业部；未收录的营业部显示全名。</p>`
    : `<p class="caption">先看结论。营业部明细没取到的，原文里仍写不可确认。</p>`;
  return caption;
}

function renderDragon() {
  const day = state.day?.day;
  if (!day) return renderMissing("龙虎榜");
  const board = boardOf(day);
  const view = currentDragonView();
  const caption = dragonCaption(view, board);
  return `<section class="panel dragon-panel"><div class="board-title"><h3>龙虎榜</h3>${caption}</div>${dragonToolbar(view)}<div id="dragon-results">${dragonResults()}</div></section>`;
}

function syncDragonClear() {
  const input = document.getElementById("dragon-search");
  const clear = document.querySelector("#panel .search-clear");
  if (input && clear) clear.hidden = input.value.length === 0;
}

function updateDragonResults() {
  const results = document.getElementById("dragon-results");
  syncDragonClear();
  if (!results) return;
  if (dragonComposing) return;
  const html = dragonResults();
  const opened = openKeys();
  const table = results.querySelector(".table-wrap");
  const scroll = table ? { top: table.scrollTop, left: table.scrollLeft } : null;
  if (dragonResultsHtml !== html) {
    results.innerHTML = html;
    dragonResultsHtml = html;
    restoreOpen(opened);
    const next = results.querySelector(".table-wrap");
    if (next && scroll) {
      next.scrollTop = scroll.top;
      next.scrollLeft = scroll.left;
    }
  }
}

function renderMissing(name) {
  return `<section class="panel empty"><p class="empty-kicker">待补录</p><h3>${escapeHtml(name)}待补录</h3><p>这一天只有温度计历史。正文没有补造。</p></section>`;
}

function renderPanel() {
  if (state.tab === "thermo") return renderThermo();
  if (state.tab === "ladder") return renderLadder();
  if (state.tab === "auction") return renderAuction();
  if (state.tab === "dragon") return renderDragon();
  return renderOverview();
}

const TAB_ICONS = {
  overview: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
  thermo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 13.2V6.2a2 2 0 1 1 4 0v7a3.4 3.4 0 1 1-4 0z"/><path d="M12 8.2v6.2"/><circle cx="12" cy="16.4" r="1.3" class="icon-dot"/></svg>',
  ladder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 18.5h4v-4h4v-4h4v-4h3"/><path d="M4.5 18.5v-3"/></svg>',
  auction: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16.5h16"/><path d="M7 16.5a5 5 0 0 1 10 0"/><path d="M12 6.2v2.2M6.4 8.4l1.4 1.4M17.6 8.4l-1.4 1.4"/><path d="M8 19.2h8"/></svg>',
  dragon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 19.5h15"/><path d="M5.5 19.5v-5.2h4.2v5.2"/><path d="M9.7 19.5V8.2h4.6v11.3"/><path d="M14.3 19.5v-7.4h4.2v7.4"/><path d="M12 5.2l.7 1.5 1.6.2-1.2 1.1.3 1.6L12 8.8l-1.4.8.3-1.6-1.2-1.1 1.6-.2z" class="icon-dot"/></svg>',
};

function renderTabs() {
  const nav = document.getElementById("tabs");
  nav.innerHTML = "";
  for (const [id, label] of TABS) {
    const button = document.createElement("button");
    button.type = "button";
    button.innerHTML = `${TAB_ICONS[id] || ""}<span>${escapeHtml(label)}</span>`;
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

let dragonComposing = false;
let dragonResultsHtml = null;
let renderedData = null;

function dataSnapshot() {
  return JSON.stringify([state.date, state.book, state.day, state.book?.seatAliases ?? null]);
}

function issuesHtml() {
  const issues = state.day?.issues ?? [];
  const box = document.getElementById("issues");
  const list = document.getElementById("issue-list");
  box.hidden = issues.length === 0;
  list.innerHTML = issues.map((issue) => `<li class="${issue.level}">${escapeHtml(issue.message)}</li>`).join("");
}

async function refresh(nextDate) {
  const keepScroll = !nextDate || nextDate === state.date;
  const book = await invoke("book");
  const chosen = nextDate || state.date || book.latest;
  const day = await invoke("day", { date: chosen });
  state.book = book;
  state.date = chosen;
  state.day = day;
  if (window.SeatAliases) {
    window.SeatAliases.setEntries(book?.seatAliases, { silent: true });
  }
  render({ keepScroll, refresh: true });
}

window.addEventListener("seat-aliases-changed", () => {
  if (!state.book) return;
  if (state.tab === "dragon" && document.querySelector("#panel .dragon-panel")) {
    // 输入法组词结束后，已有的 compositionend 处理会刷新结果。
    updateDragonResults();
  } else if (state.tab !== "dragon") {
    render({ keepScroll: true });
  }
});

function render(options = {}) {
  const keepScroll = Boolean(options.keepScroll);
  const snapshot = dataSnapshot();
  if (options.refresh && state.tab === "dragon" && renderedData !== null && renderedData.date === state.date && document.querySelector("#panel .dragon-panel")) {
    if (renderedData.snapshot === snapshot) return;
    const input = document.getElementById("dragon-search");
    const results = document.getElementById("dragon-results");
    const active = input && results && (document.activeElement === input || dragonComposing);
    if (active && state.day?.day) {
      // Keep the current view while the user is typing, even if incoming data changes the default view.
      if (currentDragonView() !== renderedData.view) {
        state.dragonView = renderedData.view;
        state.dragonViewDate = state.date;
      }
      renderCalendar();
      renderDecision();
      renderTabs();
      issuesHtml();
      const caption = document.querySelector("#panel .board-title .caption");
      if (caption) {
        const nextCaption = dragonCaption(currentDragonView(), boardOf(state.day.day));
        if (caption.outerHTML !== nextCaption) caption.outerHTML = nextCaption;
      }
      renderedData = { date: state.date, snapshot, view: currentDragonView() };
      updateDragonResults();
      return;
    }
  }
  const pageY = keepScroll ? window.scrollY : 0;
  const table = document.querySelector(".table-wrap");
  const tableY = keepScroll && table ? table.scrollTop : null;
  const opened = keepScroll ? openKeys() : [];
  const searchFocus = captureDragonSearch();
  renderCalendar();
  renderDecision();
  renderTabs();
  dragonComposing = false;
  document.getElementById("panel").innerHTML = renderPanel();
  dragonResultsHtml = state.tab === "dragon" && state.day?.day ? dragonResults() : null;
  renderedData = { date: state.date, snapshot, view: state.tab === "dragon" ? currentDragonView() : "" };
  issuesHtml();
  restoreOpen(opened);
  restoreDragonSearch(searchFocus);
  window.scrollTo(0, pageY);
  const nextTable = document.querySelector(".table-wrap");
  if (nextTable) {
    nextTable.scrollTop = tableY === null ? nextTable.scrollHeight : tableY;
  }
}

function monthKey(date) {
  return String(date || "").slice(0, 7);
}

function shiftMonth(month, delta) {
  const [year, mon] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, mon - 1 + delta, 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
}

function renderCalendar() {
  const root = document.getElementById("trade-date");
  if (!root) return;
  const dates = [...(state.book?.dates ?? [])].sort();
  const available = new Set(dates);
  const full = new Set(state.book?.dayDates ?? []);
  if (!state.calendarMonth) {
    state.calendarMonth = monthKey(state.date || dates[dates.length - 1] || "");
  }
  const month = state.calendarMonth;
  if (!/^\d{4}-\d{2}$/.test(month)) {
    root.innerHTML = "";
    return;
  }
  const [year, mon] = month.split("-").map(Number);
  const startWeekday = (new Date(Date.UTC(year, mon - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  const minMonth = dates.length ? monthKey(dates[0]) : month;
  const maxMonth = dates.length ? monthKey(dates[dates.length - 1]) : month;
  const cells = [];
  for (let i = 0; i < startWeekday; i += 1) cells.push('<span class="cal-empty"></span>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${month}-${String(day).padStart(2, "0")}`;
    const has = available.has(iso);
    const isFull = full.has(iso);
    const selected = iso === state.date;
    const classes = ["cal-day"];
    if (!has) classes.push("off");
    else classes.push(isFull ? "full" : "thermo");
    if (selected) classes.push("selected");
    const title = !has ? `${iso} 无复盘` : isFull ? `${iso} 完整复盘` : `${iso} 仅温度计`;
    if (has) {
      cells.push(`<button type="button" class="${classes.join(" ")}" data-date="${iso}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" aria-pressed="${selected ? "true" : "false"}">${day}</button>`);
    } else {
      cells.push(`<span class="${classes.join(" ")}" title="${escapeHtml(title)}">${day}</span>`);
    }
  }
  const kind = state.date && available.has(state.date) && !full.has(state.date) ? " · 仅温度计" : "";
  root.innerHTML = `
    <p class="cal-current">${escapeHtml(state.date || "—")}${kind}</p>
    <div class="cal-head">
      <button type="button" class="cal-nav" data-shift="-1" ${month <= minMonth ? "disabled" : ""} aria-label="上个月">‹</button>
      <strong>${year}年${mon}月</strong>
      <button type="button" class="cal-nav" data-shift="1" ${month >= maxMonth ? "disabled" : ""} aria-label="下个月">›</button>
    </div>
    <div class="cal-week" aria-hidden="true">${["一", "二", "三", "四", "五", "六", "日"].map((name) => `<span>${name}</span>`).join("")}</div>
    <div class="cal-grid">${cells.join("")}</div>
    <p class="cal-legend"><i class="full"></i>完整复盘<i class="thermo"></i>仅温度计</p>
  `;
}

document.getElementById("trade-date").addEventListener("click", (event) => {
  const nav = event.target.closest("[data-shift]");
  if (nav && !nav.disabled) {
    state.calendarMonth = shiftMonth(state.calendarMonth, Number(nav.dataset.shift));
    renderCalendar();
    return;
  }
  const day = event.target.closest("[data-date]");
  if (!day) return;
  const next = day.dataset.date;
  if (!next || next === state.date) return;
  state.calendarMonth = monthKey(next);
  refresh(next).catch(showError);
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
  const target = event.target;
  if (event.isComposing || dragonComposing || (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)))) return;
  const index = ["1", "2", "3", "4", "5"].indexOf(event.key);
  if (index < 0 || event.metaKey || event.ctrlKey || event.altKey) return;
  state.tab = TABS[index][0];
  render();
});

setInterval(() => {
  refresh().catch(() => undefined);
}, 4000);

function captureDragonSearch() {
  const input = document.getElementById("dragon-search");
  if (!input || document.activeElement !== input) return null;
  return { start: input.selectionStart, end: input.selectionEnd };
}

function restoreDragonSearch(focus) {
  if (!focus) return;
  const input = document.getElementById("dragon-search");
  if (!input) return;
  input.focus();
  try {
    input.setSelectionRange(focus.start, focus.end);
  } catch {
    // 某些输入类型不支持选区，忽略即可。
  }
}

document.getElementById("panel").addEventListener("click", (event) => {
  const view = event.target.closest("[data-dragon-view]");
  if (view) {
    state.dragonView = view.dataset.dragonView;
    state.dragonViewDate = state.date;
    render({ keepScroll: true });
    return;
  }
  if (event.target.closest(".search-clear")) {
    clearDragonSearch();
    return;
  }
  const kind = event.target.closest("[data-dragon-kind]");
  if (kind) {
    state.dragonKind = kind.dataset.dragonKind;
    render({ keepScroll: true });
  }
});

function clearDragonSearch() {
  const input = document.getElementById("dragon-search");
  if (!input) return;
  input.value = "";
  state.dragonQuery = "";
  dragonComposing = false;
  updateDragonResults();
  input.focus({ preventScroll: true });
}

const dragonPanel = document.getElementById("panel");
dragonPanel.addEventListener("mousedown", (event) => {
  if (event.target.closest(".search-clear")) event.preventDefault();
});
dragonPanel.addEventListener("compositionstart", (event) => {
  if (event.target && event.target.id === "dragon-search") dragonComposing = true;
});
dragonPanel.addEventListener("input", (event) => {
  if (event.target && event.target.id === "dragon-search") {
    syncDragonClear();
    if (event.isComposing || dragonComposing) return;
    state.dragonQuery = event.target.value;
    updateDragonResults();
  }
});
dragonPanel.addEventListener("compositionend", (event) => {
  if (event.target && event.target.id === "dragon-search") {
    dragonComposing = false;
    state.dragonQuery = event.target.value;
    updateDragonResults();
  }
});
dragonPanel.addEventListener("keydown", (event) => {
  if (!event.target || event.target.id !== "dragon-search") return;
  if (event.key !== "Escape" && event.key !== "Esc") return;
  if (event.isComposing || dragonComposing || event.keyCode === 229) return;
  event.preventDefault();
  event.stopPropagation();
  clearDragonSearch();
});
