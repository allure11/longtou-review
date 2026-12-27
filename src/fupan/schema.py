"""五张复盘表的字段说明。以 2026-12-25 完成稿的版式为准。"""

from __future__ import annotations

STAGE_LABELS = [
    "1-冰点期",
    "2-混沌试错期",
    "3-回暖主升期",
    "4-高潮加速期",
    "5-高位分歧期",
    "6-主跌退潮期",
]

MISSING_MARKERS = ("不可还原", "待补录", "待录入", "无法还原", "未取", "—", "-", "⏳")

SHEET_THERMOMETER = "市场情绪温度计"
SHEET_LADDER = "连板梯队与主线拆解"
SHEET_AUCTION = "早盘竞价弱转强筛选器"
SHEET_DRAGON = "龙虎榜成色拆解"

LADDER_HEIGHTS = ["7板", "6板", "5板", "4板", "3板", "2板", "首板"]

# 新建交易日时写入的仓位公式。沿用最近完成稿的链式 IF：
# 混沌试错期在用户文件里联动 40%，提示词正文写的是 20%。软件按完成稿公式保留，不改历史行。
POSITION_FORMULA = (
    '=IF(N{r}="1-冰点期",0.2,IF(N{r}="2-混沌试错期",0.4,IF(N{r}="3-回暖主升期",0.8,'
    'IF(N{r}="4-高潮加速期",0.5,IF(N{r}="5-高位分歧期",0.3,IF(N{r}="6-主跌退潮期",0,0.4))))))'
)

AUCTION_K_FORMULA = '=IF(OR(ISBLANK(J{r}),J{r}=""),"",J{r}/F{r})'
AUCTION_L_FORMULA = (
    '=IF(OR(ISBLANK(J{r}),J{r}=""),"⏳ 待录入竞价数据",'
    'IF(J{r}=0,"⛔ 竞价无成交·无效",'
    'IF(OR(ISBLANK(I{r}),I{r}=""),"⏳ 待录入竞价涨幅",'
    'IF(I{r}<0,"⚠️ 竞价翻绿·降级观察(须09:31~09:33三根K站稳水上二次确认)",'
    'IF(K{r}>0.15,"⛔ 过度放量(量比>15%·假强势·放弃)",'
    'IF(K{r}<0.03,"⛔ 严重缩量(量比<3%·虚高骗炮·放弃)",'
    'IF(K{r}<0.08,"⚠️ 量能不足(量比3%~8%未达黄金区·放弃)",'
    'IF(I{r}>0.06,"⚠️ 高开超上限(追高·放弃)","✅ 黄金达标(量比8%~15%+高开≤6%)"))))))))'
)

OVERVIEW_MODULES = [
    "一、今日结论（一句话）",
    "二、情绪温度计",
    "三、判定树命中路径",
    "四、连板梯队结构拆解",
    "五、最高标质量三要素",
    "六、昨日剧本验证",
    "七、主线拆解",
    "八、单指标骗人与交叉核验",
    "九、风险与预警",
    "十、数据来源与口径",
    "十一、明日剧本",
]


def sheet_schemas() -> dict:
    return {
        SHEET_THERMOMETER: {
            "sheet": SHEET_THERMOMETER,
            "header_row": 2,
            "data_start_row": 3,
            "merged": ["A1:O1"],
            "notes": [
                "每个交易日一行，按日期递增追加，不得删除历史行。",
                "E/F/O 是公式列，禁止写成常数。",
                "炸板家数 = 触及涨停 - 涨停家数；封板率 = 涨停家数 / 触及涨停。",
                "建议仓位上限由情绪周期阶段公式联动。",
                "取不到的数据写「不可还原」或「待补录」，不要编造。",
            ],
            "columns": [
                {"col": "A", "field": "交易日期", "role": "input", "format": "YYYY-MM-DD"},
                {"col": "B", "field": "两市成交额(亿元)", "role": "input", "type": "number"},
                {"col": "C", "field": "涨停家数(不含ST)", "role": "input", "type": "integer"},
                {"col": "D", "field": "触及涨停(含炸板)", "role": "input", "type": "integer"},
                {"col": "E", "field": "炸板家数", "role": "formula", "formula": "=D{r}-C{r}"},
                {"col": "F", "field": "封板率", "role": "formula", "formula": "=C{r}/D{r}", "number_format": "0.00%"},
                {"col": "G", "field": "跌停家数(不含ST)", "role": "input", "type": "integer"},
                {"col": "H", "field": "昨日涨停溢价", "role": "input", "type": "decimal", "note": "写小数，例如 -0.01428 表示 -1.428%"},
                {"col": "I", "field": "昨日连板溢价", "role": "input", "type": "decimal"},
                {"col": "J", "field": "连板总数(≥2板)", "role": "input", "type": "integer"},
                {"col": "K", "field": "最高空间板(连板数)", "role": "input", "type": "integer"},
                {"col": "L", "field": "最高空间标的名称", "role": "input", "example": "广东鸿图(002101)"},
                {"col": "M", "field": "大面/核按钮家数", "role": "input"},
                {"col": "N", "field": "情绪周期阶段", "role": "input", "allowed": STAGE_LABELS},
                {"col": "O", "field": "建议仓位上限", "role": "formula", "formula": POSITION_FORMULA, "number_format": "0%"},
            ],
        },
        SHEET_LADDER: {
            "sheet": SHEET_LADDER,
            "header_row": 2,
            "data_rows": [3, 4, 5, 6, 7, 8, 9],
            "merged": ["A1:K1"],
            "notes": [
                "第 3~9 行固定七档：7板、6板、5板、4板、3板、2板、首板。",
                "七档家数合计必须等于当日涨停家数（不含 ST）。",
                "断档时核心代表标的写「（断层空缺）」。",
                "I 列是该档代表标的成交额，不是档内合计。",
                "晋级率在完成稿里是手填文本，例如 1/1、2/7、—。",
            ],
            "columns": [
                {"col": "A", "field": "连板高度", "role": "input", "allowed": LADDER_HEIGHTS},
                {"col": "B", "field": "该高度家数", "role": "input", "type": "integer"},
                {"col": "C", "field": "晋级率(较昨日)", "role": "input"},
                {"col": "D", "field": "核心代表标的(代码/名称)", "role": "input"},
                {"col": "E", "field": "所属题材板块", "role": "input"},
                {"col": "F", "field": "封板类型", "role": "input"},
                {"col": "G", "field": "首次封板时间", "role": "input"},
                {"col": "H", "field": "换手率", "role": "input", "type": "decimal"},
                {"col": "I", "field": "全天成交额(亿元)", "role": "input", "type": "number"},
                {"col": "J", "field": "梯队生态诊断与身位分析", "role": "input"},
                {"col": "K", "field": "明日策略定性", "role": "input"},
            ],
        },
        SHEET_AUCTION: {
            "sheet": SHEET_AUCTION,
            "header_row": 2,
            "candidate_rows": [3, 4, 5, 6, 7],
            "note_row": 8,
            "merged": ["A1:P1", "A8:P8"],
            "notes": [
                "完成稿是五席：第 3~7 行，第 8 行是口径说明。",
                "K 列量比、L 列量化初筛是公式列，禁止手写。",
                "I 列竞价涨幅写小数，4.29% 应写 0.0429。",
                "G/H 列接口不能回放时写「不可还原」。",
                "收盘新建当日文件时，表3 写的是下一交易日候选，竞价列留空。",
                "次日 09:25 的竞价数据写回上一交易日文件的表3。",
                "换候选时必须同步改 B/C 列代码和名称，并改 A1 标题里的数据日与执行日。",
            ],
            "columns": [
                {"col": "A", "field": "备选序号", "role": "input"},
                {"col": "B", "field": "股票代码", "role": "input"},
                {"col": "C", "field": "股票名称", "role": "input"},
                {"col": "D", "field": "所属主线与地位", "role": "input"},
                {"col": "E", "field": "昨日弱势形态", "role": "input"},
                {"col": "F", "field": "昨日全天成交额(亿元)", "role": "input", "type": "number"},
                {"col": "G", "field": "9:19:50撤单后是否稳住水上", "role": "input"},
                {"col": "H", "field": "9:20-9:25图形", "role": "input"},
                {"col": "I", "field": "9:25竞价开盘涨幅", "role": "input", "type": "decimal"},
                {"col": "J", "field": "9:25竞价成交额(亿元)", "role": "input", "type": "number"},
                {"col": "K", "field": "竞价/昨日量比", "role": "formula", "formula": AUCTION_K_FORMULA},
                {"col": "L", "field": "9:25量化初筛结论", "role": "formula", "formula": AUCTION_L_FORMULA, "array": True},
                {"col": "M", "field": "9:30开盘前确认", "role": "input"},
                {"col": "N", "field": "最终实盘执行指令", "role": "input"},
                {"col": "O", "field": "计划仓位", "role": "input", "type": "number"},
                {"col": "P", "field": "盘后复盘笔记与得失总结", "role": "input"},
            ],
        },
        "复盘总览": {
            "sheet": "复盘总览",
            "name_pattern": "YYYY-MM-DD 复盘总览",
            "layout": "A 列条目，B 列长文本",
            "column_widths": {"A": 38, "B": 110},
            "row_height": None,
            "notes": [
                "Sheet 名必须是「日期 复盘总览」。",
                "完成稿是两列式，不设固定行高。",
                "提示词要求十一模块顺序固定。完成稿的模块标题可以带日期，但十一段都要出现。",
                "单元格内不要使用 ** 强调。",
            ],
            "modules": OVERVIEW_MODULES,
            "columns": [
                {"col": "A", "field": "条目", "role": "input"},
                {"col": "B", "field": "长文本", "role": "input"},
            ],
        },
        SHEET_DRAGON: {
            "sheet": SHEET_DRAGON,
            "header_row": 2,
            "merged": ["A1:D1"],
            "notes": [
                "标题写明数据日、榜单是否已发布、完成项数。",
                "结论列使用 ✅ / ⚠️ / ❌ / ⏳，完成稿也会写 ⛔。",
                "未上榜写「未上榜」，取不到写「不可确认」或「待补录」，不要编造席位。",
                "游资席位对照用 lookup_seat，按路名检索，不按券商旧名。",
            ],
            "columns": [
                {"col": "A", "field": "检查项目", "role": "input"},
                {"col": "B", "field": "可确认内容", "role": "input"},
                {"col": "C", "field": "核查过程与数据口径", "role": "input"},
                {"col": "D", "field": "结论", "role": "input"},
            ],
        },
    }


def resolve_sheet_key(name: str) -> str:
    text = name.strip()
    aliases = {
        "1": SHEET_THERMOMETER,
        "表1": SHEET_THERMOMETER,
        "温度计": SHEET_THERMOMETER,
        SHEET_THERMOMETER: SHEET_THERMOMETER,
        "2": SHEET_LADDER,
        "表2": SHEET_LADDER,
        "梯队": SHEET_LADDER,
        SHEET_LADDER: SHEET_LADDER,
        "3": SHEET_AUCTION,
        "表3": SHEET_AUCTION,
        "竞价": SHEET_AUCTION,
        SHEET_AUCTION: SHEET_AUCTION,
        "4": "复盘总览",
        "表4": "复盘总览",
        "总览": "复盘总览",
        "复盘总览": "复盘总览",
        "5": SHEET_DRAGON,
        "表5": SHEET_DRAGON,
        "龙虎榜": SHEET_DRAGON,
        SHEET_DRAGON: SHEET_DRAGON,
    }
    if text in aliases:
        return aliases[text]
    if text.endswith("复盘总览"):
        return "复盘总览"
    raise ValueError(f"未知工作表：{name}")
