// 营业部 → 知名游资 对照表与匹配引擎（只在展示/聚合层使用，不改写存储的原始营业部名称）。
// 来源：
//   excel      = 用户提供的《游资营业部对照表》表1「1-游资席位对照表」（26 条）
//   screenshot = 用户 12-29 游资席位榜 / 游资龙虎榜 TOP20 截图中，能与 Mac 龙虎榜原始营业部按股票+金额一一对应的席位
// 规则：券商（含合并更名别名）+ 营业部/路名关键词必须同时命中；未命中的营业部保留原始全名。
(function (root) {
  "use strict";

  // 券商合并更名别名：同一组内的名字视为同一家券商。顺序敏感：更长、更具体的名字放前面。
  const BROKER_GROUPS = [
    ["国泰海通", ["国泰海通", "国泰君安", "海通证券"]],
    ["中金财富", ["中金财富", "中投证券", "中金公司"]],
    ["中信建投", ["中信建投"]],
    ["中信证券", ["中信证券"]],
    ["中国银河", ["中国银河", "银河证券"]],
    ["申万宏源", ["申万宏源", "申银万国", "宏源证券"]],
    ["东方财富", ["东方财富"]],
    ["东方证券", ["东方证券"]],
    ["东亚前海", ["东亚前海"]],
    ["华鑫证券", ["华鑫证券"]],
    ["华泰证券", ["华泰证券"]],
    ["华林证券", ["华林证券"]],
    ["光大证券", ["光大证券"]],
    ["兴业证券", ["兴业证券"]],
    ["浙商证券", ["浙商证券"]],
    ["南京证券", ["南京证券"]],
    ["方正证券", ["方正证券"]],
    ["东北证券", ["东北证券"]],
    ["招商证券", ["招商证券"]],
    ["广发证券", ["广发证券"]],
    ["财通证券", ["财通证券"]],
    ["联储证券", ["联储证券"]],
    ["国盛证券", ["国盛证券"]],
    ["国信证券", ["国信证券"]],
    ["国新证券", ["国新证券"]],
    ["开源证券", ["开源证券"]],
    ["高盛", ["高盛"]],
  ];

  // seat: brokers = 允许的券商组；keys = 必须全部出现的营业部关键词；none = 出现即排除；exact = 整个名称精确匹配（通道类席位）
  const ENTRIES = [
    { alias: "章盟主", kind: "youzi", source: "excel", no: 1, person: "章建平｜江浙元老、A股元老", capital: "50亿+ 一线", style: "大票龙头、波段主升、低位布局高位减仓，善庄少砸盘", risk: "低风险", usage: "加分",
      seats: [
        { role: "核心席位A", brokers: ["国泰海通"], keys: ["江苏路"], label: "国泰海通证券·上海长宁区江苏路（原名国泰君安·上海江苏路）" },
        { role: "核心席位B", brokers: ["国泰海通"], keys: ["海阳西路"], label: "国泰海通证券·上海浦东海阳西路（原国泰君安）" },
        { role: "其他关联席位", brokers: ["中信证券"], keys: ["四季路"], label: "中信证券·杭州四季路", note: "版本差异" },
        { role: "其他关联席位", brokers: ["中信证券"], keys: ["延安路"], label: "中信证券·杭州延安路", note: "版本差异" },
      ] },
    { alias: "作手新一", kind: "youzi", source: "excel", no: 2, person: "新生代｜江浙", capital: "10亿级", style: "趋势加速、中线锁仓、攻防均衡，偏稳健短线", risk: "低风险", usage: "加分",
      seats: [
        { role: "核心席位A", brokers: ["国泰海通"], keys: ["太平南路"], label: "国泰海通证券·南京太平南路（原国泰君安）", note: "与小鳄鱼的「中投/中金财富·南京太平南路」是不同公司的同名路" },
        { role: "核心席位B", brokers: ["国泰海通"], keys: ["南京", "金融城"], label: "国泰海通证券·南京金融城" },
      ] },
    { alias: "炒股养家", kind: "youzi", source: "excel", no: 3, person: "乔帮主", capital: "10亿+", style: "一字板之王、通道优势抢首板、情绪周期预判、龙头首阴极低吸，格局稳定", risk: "低风险", usage: "加分（方向确认，非跟单标的）",
      seats: [
        { role: "核心席位A", brokers: ["华鑫证券"], keys: ["宛平南路"], label: "华鑫证券·上海宛平南路" },
        { role: "核心席位B", brokers: ["华鑫证券"], keys: ["茅台路"], label: "华鑫证券·上海茅台路" },
        { role: "其他关联席位", brokers: ["华鑫证券"], keys: ["红宝石路"], label: "华鑫证券·上海红宝石路" },
      ] },
    { alias: "欢乐海岸", kind: "youzi", source: "excel", no: 4, person: "老牌顶级游资", capital: "20亿+", style: "妖股主升、高标格局、辨识度龙头，锁仓能力强", risk: "低风险", usage: "加分",
      seats: [
        { role: "核心席位A", brokers: ["华泰证券"], keys: ["益田路"], label: "华泰证券·深圳益田路" },
        { role: "核心席位B", brokers: ["中信证券"], keys: ["后海"], label: "中信证券·深圳后海" },
      ] },
    { alias: "知春路", kind: "youzi", source: "excel", no: 5, person: "中信系机构风", capital: "中等", style: "机构风、趋势波段、不核按钮、少连板", risk: "低风险", usage: "加分（趋势延续信号）",
      seats: [{ role: "核心席位A", brokers: ["中信证券"], keys: ["知春路"], label: "中信证券·北京知春路" }] },
    { alias: "宁波解放南", kind: "youzi", source: "excel", no: 6, person: "马信琪｜宁波敢死队（徐翔旧部）", capital: "中等", style: "谨慎稳健、低位趋势为主、极少乱砸", risk: "低风险", usage: "加分",
      seats: [{ role: "核心席位A", brokers: ["光大证券"], keys: ["解放南路"], label: "光大证券·宁波解放南路" }] },
    { alias: "孙哥", kind: "youzi", source: "excel", no: 7, person: "孙国栋｜老派顶级游资", capital: "20亿+", style: "高标连板、妖股接力、情绪引导者，涨跌都狠，容易核按钮；QFII席位扎堆", risk: "高风险", usage: "中性偏减",
      seats: [
        { role: "核心席位A", brokers: ["中信证券"], keys: ["溧阳路"], label: "中信证券·上海溧阳路", note: "多源一致" },
        { role: "核心席位B", brokers: ["中信证券"], keys: ["古北路"], label: "中信证券·上海古北路" },
        { role: "其他关联席位", brokers: ["光大证券"], keys: ["庆春路"], label: "光大证券·杭州庆春路" },
        { role: "其他关联席位", brokers: ["国泰海通"], keys: ["溧阳路"], label: "国泰海通证券·上海溧阳路", note: "版本冲突：旧表多写「国泰君安上海溧阳路」" },
      ] },
    { alias: "方新侠", kind: "youzi", source: "excel", no: 8, person: "西安帮｜体系重点核查对象", capital: "20亿+", style: "妖股龙头、高位接力、敢锁仓、大开大合、趋势波段锁仓", risk: "中风险", usage: "中性偏加分（必须结合位置）",
      seats: [
        { role: "核心席位A", brokers: ["中信证券"], keys: ["朱雀大街"], label: "中信证券·西安朱雀大街", note: "最可靠" },
        { role: "核心席位B", brokers: ["兴业证券"], keys: ["陕西分公司"], label: "兴业证券·陕西分公司", note: "有冲突：另有版本写国金证券·西安雁塔路" },
        { role: "其他关联席位", brokers: ["兴业证券"], keys: ["西安分公司"], label: "兴业证券·西安分公司", note: "版本差异" },
      ] },
    { alias: "赵老哥", kind: "youzi", source: "excel", no: 9, person: "赵强｜八年一万倍", capital: "20亿+", style: "连板龙头、二板定龙头、首板→二板接力、快进快出、不格局", risk: "中风险", usage: "中性（最典型的隔日兑现席位）",
      seats: [
        { role: "核心席位A", brokers: ["中国银河"], keys: ["绍兴"], label: "中国银河证券·绍兴" },
        { role: "核心席位B", brokers: ["浙商证券"], keys: ["绍兴"], label: "浙商证券·绍兴（或绍兴解放北路）" },
        { role: "其他关联席位", brokers: ["华泰证券"], keys: ["浙江分公司"], label: "华泰证券·浙江分公司" },
        { role: "其他关联席位", brokers: ["中国银河"], keys: ["阜成路"], label: "中国银河·北京阜成路" },
        { role: "其他关联席位", brokers: ["中信证券"], keys: ["淮海中路"], label: "中信证券·上海淮海中路" },
      ] },
    { alias: "小鳄鱼", kind: "youzi", source: "excel", no: 10, person: "90后｜江浙系", capital: "10亿级", style: "高频超短、首板/二板套利、创业板快进快出、纪律性强", risk: "中风险", usage: "中性",
      seats: [
        { role: "核心席位A", brokers: ["南京证券"], keys: ["大钟亭"], label: "南京证券·南京大钟亭" },
        { role: "核心席位B", brokers: ["东方证券"], keys: ["源深路"], label: "东方证券·上海浦东源深路" },
        { role: "其他关联席位", brokers: ["中金财富"], keys: ["太平南路"], label: "中投证券·南京太平南路", note: "与作手新一的「国泰海通·南京太平南路」是不同公司的同名路" },
        { role: "其他关联席位", brokers: ["华泰证券"], keys: ["武定路"], label: "华泰证券·上海武定路" },
      ] },
    { alias: "陈小群", kind: "youzi", source: "excel", no: 11, person: "纯龙头战法代表", capital: "10亿+", style: "纯龙头战法、高标接力、妖股专精、爆发力强", risk: "高风险", usage: "中性偏减",
      seats: [
        { role: "核心席位A", brokers: ["中国银河"], keys: ["黄河路"], label: "中国银河证券·大连黄河路" },
        { role: "核心席位B", brokers: ["东亚前海"], keys: ["留园路"], label: "东亚前海证券·苏州留园路" },
        { role: "核心席位B", brokers: ["东亚前海"], keys: ["苏州分公司"], label: "东亚前海证券·苏州分公司" },
      ] },
    { alias: "呼家楼", kind: "youzi", source: "excel", no: 12, person: "北京帮｜LV", capital: "大资金", style: "退潮硬顶、大票波段、AI/半导体主线，情绪风向标", risk: "中风险", usage: "中性（退潮期观察锚）",
      seats: [
        { role: "核心席位A", brokers: ["中信证券"], keys: ["呼家楼"], label: "中信证券·北京呼家楼" },
        { role: "核心席位B", brokers: ["中信证券"], keys: ["总部"], label: "中信证券·北京总部" },
        { role: "其他关联席位", brokers: ["中信证券"], keys: ["凯滨路"], label: "中信证券·上海凯滨路" },
      ] },
    { alias: "六一路", kind: "youzi", source: "excel", no: 13, person: "61｜福建帮", capital: "大资金", style: "主升猛干、大容量龙头、高位兑现快、不锁仓", risk: "中风险", usage: "中性偏减",
      seats: [
        { role: "核心席位A", brokers: ["华泰证券"], keys: ["二纬路"], label: "华泰证券·天津二纬路" },
        { role: "核心席位B", brokers: ["东北证券"], keys: ["香港路"], label: "东北证券·武汉香港路" },
        { role: "其他关联席位", brokers: ["招商证券"], keys: ["六一中路"], label: "招商证券·福州六一中路（老席位）" },
      ] },
    { alias: "毛老板", kind: "youzi", source: "excel", no: 14, person: "金田路｜造妖王", capital: "大资金", style: "只做妖龙、高位加仓、锁仓主升、波动极大", risk: "高风险", usage: "中性（波动源）",
      seats: [
        { role: "核心席位A", brokers: ["方正证券"], keys: ["龙游路"], label: "方正证券·乐山龙游路" },
        { role: "核心席位B", brokers: ["中国银河"], keys: ["中关村"], label: "中国银河·北京中关村" },
        { role: "其他关联席位", brokers: ["广发证券"], keys: ["东方路"], label: "广发证券·上海东方路" },
      ] },
    { alias: "深南哥", kind: "youzi", source: "excel", no: 15, person: "金田哥｜深圳本地领袖", capital: "大资金", style: "激进、擅长高位接力、市场影响力强", risk: "高风险", usage: "中性偏减",
      seats: [
        { role: "核心席位A", brokers: ["光大证券"], keys: ["金田路"], label: "光大证券·深圳金田路" },
        { role: "核心席位B", brokers: ["申万宏源"], keys: ["金田路"], label: "申万宏源·深圳金田路" },
      ] },
    { alias: "瑞鹤仙", kind: "youzi", source: "excel", no: 16, person: "技术派", capital: "中等", style: "技术派、趋势低吸、中枢博弈，缠论贴合度高", risk: "低风险", usage: "加分（趋势低吸场景）",
      seats: [
        { role: "核心席位A", brokers: ["中信证券"], keys: ["宜昌", "解放路"], label: "中信证券·宜昌解放路" },
        { role: "核心席位B", brokers: ["中信证券"], keys: ["漕溪北路"], label: "中信证券·上海漕溪北路" },
      ] },
    { alias: "上塘路", kind: "youzi", source: "excel", no: 17, person: "杭州核按钮｜一日游之王", capital: "10亿+", style: "首板专业户、冰点硬封二板、隔日必砸、早盘套利、一日游", risk: "黑名单/高风险", usage: "减分否决",
      seats: [
        { role: "核心席位A", brokers: ["财通证券"], keys: ["上塘路"], label: "财通证券·杭州上塘路", note: "主流说法" },
        { role: "核心席位B", brokers: ["联储证券"], keys: ["浙江分公司"], label: "联储证券·浙江分公司", note: "版本冲突" },
      ] },
    { alias: "佛山无影脚", kind: "youzi", source: "excel", no: 18, person: "廖国沛（另说李奥）｜佛山帮", capital: "10亿+", style: "一字板、秒板、低位硬顶、次日常一字跌停（核按钮）", risk: "高风险", usage: "减分否决",
      seats: [
        { role: "核心席位A", brokers: ["光大证券"], keys: ["绿景路"], label: "光大证券·佛山绿景路" },
        { role: "核心席位B", brokers: ["华林证券"], keys: ["季华六路"], label: "华林证券·佛山季华六路" },
      ] },
    { alias: "宁波桑田路", kind: "youzi", source: "excel", no: 19, person: "宁波帮", capital: "10亿+", style: "低位首板→二板、偏好小盘、换手板，可锁仓也可隔日砸盘", risk: "中高风险", usage: "中性偏减",
      seats: [
        { role: "核心席位A", brokers: ["国盛证券"], keys: ["桑田路"], label: "国盛证券·宁波桑田路", note: "主流说法" },
        { role: "核心席位B", brokers: ["国泰海通"], keys: ["桑田路"], label: "国泰海通证券·宁波桑田路", note: "另有版本写国泰君安，即今国泰海通" },
      ] },
    { alias: "拉萨天团", kind: "youzi", source: "excel", no: 20, person: "东方财富拉萨系｜散户集中营", capital: "无固定（散户合力）", style: "散户抱团、高位接盘、次日踩踏", risk: "永久黑名单", usage: "减分否决（体系明文条款）",
      seats: [
        { role: "核心席位A", brokers: ["东方财富"], keys: ["金融城南环路"], label: "东方财富证券·拉萨金融城南环路" },
        { role: "核心席位B", brokers: ["东方财富"], keys: ["香曲东路"], label: "东方财富证券·山南香曲东路" },
        { role: "其他关联席位", brokers: ["东方财富"], keys: ["团结路"], label: "东方财富·拉萨团结路1号/2号" },
        { role: "其他关联席位", brokers: ["东方财富"], keys: ["东环路"], label: "东方财富·拉萨东环路第一/第二" },
      ] },
    { alias: "机构专用", kind: "institution", source: "excel", no: 21, person: "公募/社保/险资/券商自营/QFII 共用通道", capital: "千亿级", style: "价值投资、趋势股、长期持有、不炒短", risk: "视结构而定", usage: "中性偏弱（需看占比）",
      seats: [{ role: "核心席位A", exact: ["机构专用"], label: "龙虎榜统一显示「机构专用」（无法拆分具体机构）" }] },
    { alias: "沪深股通", kind: "other", source: "excel", no: 22, person: "北向资金", capital: "万亿级", style: "大票蓝筹、核心资产、波段、影响指数", risk: "—", usage: "大盘情绪指标（不做个股打板依据）", keepName: true,
      seats: [
        { role: "核心席位A", exact: ["沪股通专用"], label: "沪股通专用" },
        { role: "核心席位B", exact: ["深股通专用"], label: "深股通专用" },
      ] },
    { alias: "量化打板", kind: "quant", source: "screenshot", no: 23, person: "Excel 原标签：开源西安西大街（未明确游资标签的高活跃席位）", capital: "大资金", style: "锁仓型特征明显：实测买入84.41亿/卖出44.03亿，买入是卖出的1.92倍，净买入+40.38亿", risk: "需看方向", usage: "按方向判定",
      seats: [{ role: "核心席位A", brokers: ["开源证券"], keys: ["西大街"], label: "开源证券·西安西大街", note: "12-29 截图中该席位显示为「量化打板」" }],
      names: ["量化打板", "量化基金"] },
    { alias: "国信浙江互联", kind: "youzi", source: "excel", no: 24, person: "江浙游资共用通道", capital: "大资金", style: "高频活跃：实测509次，买入57.57亿/卖出43.07亿，净买入+14.51亿", risk: "需看方向", usage: "中性偏加分（净买入型）",
      seats: [{ role: "核心席位A", brokers: ["国信证券"], keys: ["浙江互联网"], label: "国信证券·浙江互联网分公司" }],
      names: ["国信浙江互联", "国信浙江互联网"] },
    { alias: "中信上海分公司", kind: "youzi", source: "excel", no: 25, person: "综合型大席位", capital: "大资金", style: "实测312次，买入45.56亿/卖出54.45亿，净买入−8.90亿（净卖出型）", risk: "需看方向", usage: "中性偏减（净卖出型）",
      seats: [{ role: "核心席位A", brokers: ["中信证券"], keys: ["上海分公司"], label: "中信证券·上海分公司" }],
      names: ["中信上海分公司", "中信上海"] },
    { alias: "高盛中国世纪大道", kind: "other", source: "excel", no: 26, person: "外资/QFII通道", capital: "大资金", style: "实测529次，买入67.60亿/卖出71.05亿，净卖出−3.45亿", risk: "—", usage: "中性（外资方向）",
      seats: [{ role: "核心席位A", brokers: ["高盛"], keys: ["世纪大道"], label: "高盛(中国)证券·上海浦东新区世纪大道" }] },

    // 以下来自用户 12-29 截图：截图里的游资称呼与 Mac 龙虎榜原始营业部，按同一股票、同一金额对应。
    { alias: "安贞门", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["国泰海通"], keys: ["安贞门"], label: "国泰海通证券股份有限公司北京安贞门证券营业部" }] },
    { alias: "开源新成", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["开源证券"], keys: ["成章路"], label: "开源证券股份有限公司西安高新成章路证券营业部" }] },
    { alias: "国新北", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["国新证券"], keys: ["北京分公司"], label: "国新证券股份有限公司北京分公司" }] },
    { alias: "中山东路", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["国泰海通"], keys: ["中山东路"], label: "国泰海通证券股份有限公司上海松江区中山东路证券营业部" }] },
    { alias: "葛卫东", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["国泰海通"], keys: ["上海分公司"], label: "国泰海通证券股份有限公司上海分公司", note: "按峨眉山A（三日）-1930.2万 对应" }] },
    { alias: "建投福和", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["中信建投"], keys: ["福和路"], label: "中信建投证券股份有限公司福清福和路证券营业部" }] },
    { alias: "苏南帮", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["中国银河"], keys: ["学院南路"], label: "中国银河证券股份有限公司北京学院南路证券营业部", note: "按飞天诚信 -1236.7万 对应" }] },
    { alias: "撬板王", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["兴业证券"], keys: ["深圳分公司"], label: "兴业证券股份有限公司深圳分公司", note: "按飞天诚信 -1830.3万 对应" }] },
    { alias: "成都系", kind: "youzi", source: "screenshot", person: "", capital: "", style: "", risk: "", usage: "",
      seats: [{ role: "截图对应席位", brokers: ["国泰海通"], keys: ["天府大道"], label: "国泰海通证券股份有限公司成都天府大道证券营业部", note: "按通鼎互联（三日）-201.3万 对应" }] },
  ];

  function normalize(name) {
    return String(name ?? "")
      .replace(/[\s\u3000]/g, "")
      .replace(/[（]/g, "(")
      .replace(/[）]/g, ")")
      .replace(/\(山东\)/g, "")
      .replace(/[·•]/g, "");
  }

  function brokerOf(text) {
    for (const [canon, aliases] of BROKER_GROUPS) {
      if (aliases.some((alias) => text.includes(alias))) return canon;
    }
    return "";
  }

  const RULES = [];
  for (const entry of ENTRIES) {
    for (const seat of entry.seats) RULES.push({ entry, seat });
  }
  // 核心席位优先于关联席位，避免同一营业部被多个条目同时声明时落到弱证据上。
  const ROLE_RANK = { "核心席位A": 0, "核心席位B": 1, "截图对应席位": 1, "其他关联席位": 2 };
  RULES.sort((a, b) => (ROLE_RANK[a.seat.role] ?? 3) - (ROLE_RANK[b.seat.role] ?? 3));

  const BY_NAME = new Map();
  for (const entry of ENTRIES) {
    BY_NAME.set(normalize(entry.alias), entry);
    for (const n of entry.names || []) BY_NAME.set(normalize(n), entry);
    for (const seat of entry.seats) for (const n of seat.exact || []) BY_NAME.set(normalize(n), entry);
  }

  function describe(entry, raw, seat, matchedBy) {
    const channel = entry.alias === "沪深股通";
    return {
      raw,
      alias: entry.keepName ? raw : entry.alias,
      group: entry.keepName ? raw : entry.alias,
      kind: entry.kind,
      matched: true,
      matchedBy,
      role: seat ? seat.role : "称呼",
      note: seat ? seat.note || "" : "",
      person: entry.person || "",
      style: entry.style || "",
      risk: entry.risk && entry.risk !== "—" ? entry.risk : "",
      usage: entry.usage || "",
      source: entry.source,
      channel,
    };
  }

  // 返回 { raw, alias(显示名), group(归并键), kind, matched, ... }。未命中时 alias = 原始全名。
  function resolveSeat(name, storedKind) {
    const raw = String(name ?? "").trim();
    const text = normalize(raw);
    const direct = BY_NAME.get(text);
    if (direct) {
      const seat = direct.seats.find((s) => (s.exact || []).some((n) => normalize(n) === text)) || null;
      return describe(direct, raw, seat, "name");
    }
    const broker = brokerOf(text);
    if (broker) {
      for (const { entry, seat } of RULES) {
        if (seat.exact) continue;
        if (!seat.brokers.includes(broker)) continue;
        if (!seat.keys.every((k) => text.includes(k))) continue;
        if ((seat.none || []).some((k) => text.includes(k))) continue;
        return describe(entry, raw, seat, "branch");
      }
    }
    // 未命中：保留原始全名；类型沿用数据里写的 kind，没写时记为「其他」。
    const kind = ["youzi", "institution", "quant", "other"].includes(storedKind) ? storedKind : "other";
    return { raw, alias: raw, group: raw, kind, matched: false, matchedBy: "", role: "", note: "", person: "", style: "", risk: "", usage: "", source: "", channel: false };
  }

  function seatTitle(info) {
    const parts = [];
    if (info.matched && info.alias !== info.raw) parts.push("原营业部：" + info.raw);
    else parts.push(info.raw);
    if (info.matched) {
      parts.push("对照：" + info.group + (info.role && info.role !== "称呼" ? "（" + info.role + "）" : ""));
      if (info.note) parts.push(info.note);
      if (info.style) parts.push("风格：" + info.style);
      if (info.risk) parts.push("风险：" + info.risk);
    }
    return parts.join("\n");
  }

  function entries() {
    return ENTRIES.map((e) => ({ ...e, seats: e.seats.map((s) => ({ ...s })) }));
  }

  root.SeatAliases = { resolveSeat, seatTitle, entries, normalize, brokerOf };
})(typeof window !== "undefined" ? window : globalThis);
