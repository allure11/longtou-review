# -*- coding: utf-8 -*-
"""
公式缓存值回填工具（通用版）

用途：openpyxl 写入公式后 <v> 缓存值为空，导致腾讯文档 / WPS / macOS 快速预览
      显示为空白。本脚本用 LibreOffice 无头重算得到真实结果，再把 <v> 倒序
      写回原 xlsx 的 XML，公式 <f> 与单元格格式全部保留。

用法：
    python3 inject_cache.py 炒股复盘11.16.xlsx
    python3 inject_cache.py 炒股复盘11.16.xlsx --dry-run   # 只统计不写回

依赖：soffice（LibreOffice）、openpyxl

踩过的坑（勿改）：
  1. 必须倒序替换 <c>，正序会因长度变化导致后续 match 偏移，生成破损 XML
  2. 文本结果必须加 t="str"，否则 Excel/WPS 不认
  3. workbook.xml.rels 里 Target 可能排在 Id 之前，须逐个 <Relationship/> 抓属性
  4. 公式 <f> 内容不得以 = 开头，否则报 #NAME?
"""
import subprocess, zipfile, re, shutil, os, sys, tempfile
from xml.sax.saxutils import escape


def inject(src, dry_run=False):
    if not os.path.exists(src):
        raise SystemExit('文件不存在: %s' % src)

    tmp = tempfile.mkdtemp()
    subprocess.run(['soffice', '--headless', '--calc', '--convert-to', 'xlsx',
                    '--outdir', tmp, src], capture_output=True)
    recalc = os.path.join(tmp, os.path.basename(src))
    if not os.path.exists(recalc):
        raise SystemExit('LibreOffice 重算失败，请确认 soffice 可用')

    import openpyxl
    wbc = openpyxl.load_workbook(recalc, data_only=True)   # 重算后的值
    z = zipfile.ZipFile(src)
    wbxml = z.read('xl/workbook.xml').decode('utf-8')
    rels = z.read('xl/_rels/workbook.xml.rels').decode('utf-8')

    # ---- 解析 sheet 名 -> xml 文件路径 ----
    rel_map = {}
    for m in re.finditer(r'<Relationship\b[^>]*/>', rels):
        s = m.group(0)
        i = re.search(r'Id="([^"]*)"', s)
        t = re.search(r'Target="([^"]*)"', s)
        if i and t:
            rel_map[i.group(1)] = t.group(1)

    name2file, sheet_names = {}, []
    for m in re.finditer(r'<sheet\b[^>]*/>', wbxml):
        s = m.group(0)
        nm = re.search(r'name="([^"]*)"', s)
        rid = re.search(r'r:id="([^"]*)"', s)
        if nm and rid:
            t = rel_map.get(rid.group(1), '').lstrip('/')
            if not t.startswith('xl/'):
                t = 'xl/' + t
            name2file[nm.group(1)] = t
            sheet_names.append(nm.group(1))

    # ---- 逐表逐格替换 <v>，保留 <f> ----
    total = 0
    new_data = {}
    for nm in sheet_names:
        f = name2file.get(nm)
        if not f:
            continue
        xml = z.read(f).decode('utf-8')
        ws = wbc[nm]
        repl = []
        for m in re.finditer(r'<c r="([A-Z]+\d+)"([^>]*)>(.*?)</c>', xml, re.S):
            ref, attrs, inner = m.group(1), m.group(2), m.group(3)
            if '<f>' not in inner and '<f ' not in inner:
                continue
            try:
                val = ws[ref].value
            except Exception:
                continue
            if val is None:
                continue
            fm = re.search(r'(<f>.*?</f>)', inner, re.S)
            if not fm:
                continue
            fpart = fm.group(1)
            if isinstance(val, bool):
                newinner = fpart + '<v>%d</v>' % (1 if val else 0)
                newattrs = re.sub(r'\s+t="[^"]*"', '', attrs) + ' t="b"'
            elif isinstance(val, (int, float)):
                newinner = fpart + '<v>%s</v>' % repr(float(val))
                newattrs = re.sub(r'\s+t="[^"]*"', '', attrs)
            else:
                newinner = fpart + '<v>%s</v>' % escape(str(val))
                newattrs = re.sub(r'\s+t="[^"]*"', '', attrs) + ' t="str"'
            repl.append((m.start(), m.end(), '<c r="%s"%s>%s</c>' % (ref, newattrs, newinner)))

        # 倒序替换，避免偏移（关键，勿改）
        for st, en, nc in reversed(repl):
            xml = xml[:st] + nc + xml[en:]
        total += len(repl)
        new_data[f] = xml

    if dry_run:
        z.close()
        shutil.rmtree(tmp, ignore_errors=True)
        print('[dry-run] 待回填公式单元格: %d' % total)
        return total

    out = src + '.tmpinj'
    o = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
    for n in z.namelist():
        o.writestr(n, new_data[n].encode('utf-8') if n in new_data else z.read(n))
    o.close()
    z.close()
    shutil.move(out, src)
    shutil.rmtree(tmp, ignore_errors=True)
    print('回填公式单元格: %d' % total)
    return total


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        raise SystemExit(__doc__)
    inject(args[0], dry_run='--dry-run' in sys.argv)
