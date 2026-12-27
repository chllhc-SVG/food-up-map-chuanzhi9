"""Build from committed files and a reviewed MP4. Run python scripts/package_national.py --edge-all."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from package_submission import ROOT, digest, run_git

TITLE = "美食UP主的榜单推荐——基于定位的个性化美食地图微工具"
SOURCE = "评审源码.zip"
BUNDLE = "完整开发历史.bundle"
MOVIE = "国赛演示.mp4"
MOVIE_INPUT = "国赛创新演示.mp4"
SAMPLE = "字幕识别练习.mp4"
DOCUMENT = "国赛作品说明.pdf"
PORTABLE = "双城美食地图.html"
ARCHIVE = "国赛完整作品.zip"
DELIVERY = ROOT / "参赛交付"


def invoke(*argv, cwd=ROOT):
    process = subprocess.run(argv, cwd=cwd, text=True, encoding="utf-8", errors="replace", capture_output=True)
    if process.returncode:
        raise RuntimeError(process.stdout + process.stderr)
    return process.stdout.strip()


def check_movie(path):
    info = json.loads(invoke("ffprobe", "-v", "error", "-show_format", "-show_streams",
                             "-show_chapters", "-of", "json", path))
    video = next(s for s in info["streams"] if s["codec_type"] == "video")
    audio = next(s for s in info["streams"] if s["codec_type"] == "audio")
    duration = float(info["format"]["duration"])
    replay = next(c for c in info["chapters"] if "AI 协作" in c["tags"]["title"])
    seconds = float(replay["end_time"]) - float(replay["start_time"])
    if (video["width"], video["height"]) != (1920, 1080) or not (300 <= duration <= 480) or seconds < 120:
        raise ValueError("请复核演示分辨率、时长和 AI 协作章节。")
    invoke("ffmpeg", "-nostdin", "-v", "error", "-xerror", "-i", path, "-map", "0:v", "-map", "0:a",
           "-f", "null", "-")
    chapters = [{"start": float(c["start_time"]), "title": c["tags"]["title"]} for c in info["chapters"]]
    return {"video": video["codec_name"], "audio": audio["codec_name"], "resolution": [1920, 1080],
            "chapters": chapters,
            "duration_seconds": duration, "collaboration_seconds": round(seconds, 3), "full_decode": True}


def snapshot(root, stage, head):
    source = stage / SOURCE
    run_git("archive", "--format=zip", "--output=" + str(source), head)
    with ZipFile(source) as z:
        if z.testzip() or z.comment.decode("ascii") != head:
            raise ValueError("源码包版本或 CRC 不匹配。")
        for name in ("启动.cmd", "一键验收.cmd"):
            data = z.read(name)
            if b"\r\n" not in data or b"\n" in data.replace(b"\r\n", b""):
                raise ValueError(f"{name} 需要 Windows 换行。")
        for name in ("README.md", "requirements.txt", ".env.example", "docs/prompts/迭代索引.md",
                     "docs/prompts/核心对话导出.json", "docs/prompts/国赛创新迭代.md",
                     "docs/国赛迭代.md", "docs/" + SAMPLE, "competition/" + DOCUMENT):
            if not z.read(name):
                raise ValueError("缺少 " + name)
        z.extractall(root)
    history = stage / BUNDLE
    branch = run_git("symbolic-ref", "HEAD").strip()
    run_git("bundle", "create", str(history), "HEAD", branch)
    run_git("bundle", "verify", str(history))
    # A self-contained bundle has to work without access to the original repository.
    clone = root.parent / "clone"
    invoke("git", "clone", "--quiet", "--no-checkout", history, clone)
    if invoke("git", "rev-parse", "HEAD", cwd=clone) != head:
        raise ValueError("完整开发历史无法还原交付版本。")
    return int(invoke("git", "rev-list", "--count", "HEAD", cwd=clone))


def build(stage, work, edge_all):
    head = run_git("rev-parse", "HEAD").strip()
    source = work / "snapshot"
    report = {"commit": head, "commits_in_bundle": snapshot(source, stage, head)}
    shutil.copyfile(source / "competition" / DOCUMENT, stage / DOCUMENT)
    shutil.copyfile(DELIVERY / MOVIE_INPUT, stage / MOVIE)
    shutil.copyfile(source / "docs" / SAMPLE, stage / SAMPLE)
    report["movie"] = check_movie(stage / MOVIE)
    minutes, seconds = divmod(round(report["movie"]["duration_seconds"]), 60)
    timeline = "\n".join(
        f"{int(c['start']) // 60:02d}:{int(c['start']) % 60:02d}  {c['title']}"
        for c in report["movie"]["chapters"]
    )

    def python(script, *args):
        return invoke(sys.executable, "-X", "utf8", "-B", script, *args, cwd=source)

    python("scripts/build_portable.py", "--output", stage / PORTABLE)
    flags = ["--edge-all"] if edge_all else []
    report["source_tests"] = json.loads(python("tests/verify_clean_release.py", "--zip", stage / SOURCE, *flags))
    if edge_all:
        report["portable_tests"] = python("tests/check_portable.py", stage / PORTABLE).splitlines()
        if sys.platform == "win32":
            report["ocr_tests"] = python("tests/check_ocr.py", stage / SAMPLE)
    if shutil.which("node"):
        bench = json.loads(invoke("node", "scripts/benchmark_planner.js", "面", "甜品",
                                  "1200", "--json", cwd=source))
        summary = bench["combined"]
        measured = ("comparable", "shorter", "savedAtLeast500", "greedyWithinBudget", "jointWithinBudget")
        if tuple(summary[k] for k in measured) != (273, 158, 94, 57, 60):
            raise ValueError("试算结果与国赛说明不一致。请重新核对两城快照。")
        report["pair_benchmark"] = {
            "query": "面 → 甜品，直线合计不超过 1200 米",
            "combined": summary, "by_city": {k: v["stats"] for k, v in bench["cities"].items()}
        }
    (stage / "验收报告.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (stage / "评审入口.txt").write_text(f"""{TITLE}
第九届传智杯 · AI 创新应用挑战赛 · 国赛
Git 版本 {head}，含沿革共 {report['commits_in_bundle']} 个提交。

一　直接使用
解压后用 Edge 或 Chrome 打开《{PORTABLE}》，不需要安装 Python 或申请密钥。
双城选店、字幕分析、个人核准和行程可离线使用。在线原片、外部地图和联网街道底图需要网络。
如要从视频画面读取字幕，请看第三节。手机演示使用 Edge 模拟视口。

二　两分钟试用，建议用全新浏览器窗口
1. 在福州首页搜索框粘贴下列整句，按回车。
从 La Mesca 出发，先吃面，再吃甜品，全程不超过 1.2 公里
32 组里只有 1 组符合。选福噜面馆再去 BUONO BUONO，两段直线约 1163 米，比逐站最近少约 605 米。
2. 上限改成 1000 米，最少需放宽 163 米。先恢复 1200 米，锁定第一站，跳过第二站。
同意调整至 1603 米后可换成 jili糖水。采用方案才会写入行程。实际道路、营业情况须另行确认。
3. “拆解原片”中点“试用 AI 摘要”。对照福噜面馆原片核实“咸蛋黄狮子头”，核准后可按菜找店和规划。
摘要只跳原片，带时字幕可回看对应时间。可撤销个人记录。切到武汉搜“三怪牛肉炒饭”查看同店两期。

三　试用画面字幕识别（可选）
Windows 需 Python 3.10+ 和系统简体中文识别组件。解压《{SOURCE}》，双击“启动.cmd”并保留窗口。
进入“拆解原片”，展开“从本地视频读取画面字幕”，选本包《{SAMPLE}》，从 0 秒开始，
选择“每 2 秒”并点“识别画面”，核对五条文字后点“样片练习”。店铺虚构，练习不会写入个人记录。
其他环境可点“试用模拟字幕”。画面时间为取样点，使用真实资料需有权使用并核对原片及分店。

四　演示和技术说明
《{MOVIE}》约 {minutes} 分 {seconds} 秒，含 1080p 实录、普通话合成旁白和字幕。
{timeline}
《{DOCUMENT}》含使用案例、方法与局限、双城对照实验、原始反馈、架构和验收方法。

五　复现与过程核对
解压《{SOURCE}》，参阅 README.md。执行 node scripts/benchmark_planner.js 面 甜品 1200 可复算双城模拟结果。
“一键验收.cmd”用于隔离测试。验收报告.json 对应本包源码，校验值SHA256.txt 可复核各文件。
docs/prompts/迭代索引.md 与 核心对话导出.json 保留三项迭代的原话、反馈与修正。
docs/prompts/国赛创新迭代.md 与 docs/国赛迭代.md 记录晋级后的排查与验证。旧版材料仅供对照。
如需在本机核对提交历史，进入本文件所在目录，执行以下两条命令。
git clone "{BUNDLE}" food-up-map
git -C food-up-map log --reverse --oneline
""", encoding="utf-8-sig")
    files = sorted(stage.iterdir())
    manifest = stage / "校验值SHA256.txt"
    manifest.write_text("".join(f"{digest(p)}  {p.name}\n" for p in files), encoding="utf-8")
    files.append(manifest)
    with ZipFile(stage / ARCHIVE, "w") as z:
        for item in files:
            mode = ZIP_STORED if item.suffix in {".zip", ".pdf", ".mp4", ".bundle"} else ZIP_DEFLATED
            z.write(item, item.name, compress_type=mode)
    with ZipFile(stage / ARCHIVE) as z:
        if z.testzip() or any(sha256(z.read(p.name)).hexdigest() != digest(p) for p in files):
            raise ValueError("作品包完整性验证失败。")
    return report


def package(edge_all, destination):
    if run_git("status", "--porcelain").strip():
        raise ValueError("请先核对工作区并提交要交付的修改。")
    if destination.exists():
        raise FileExistsError("请选择新目录，以保留已验收的版本。")
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as tmp:
        work = Path(tmp).resolve()
        stage = work / "release"
        stage.mkdir()
        report = build(stage, work, edge_all)
        stage.rename(destination)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print(destination / ARCHIVE)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--edge-all", action="store_true", help="Run browser workflows and standalone offline tests.")
    cli.add_argument("--output", type=Path, default=DELIVERY / "国赛创新版", help="New destination directory.")
    options = cli.parse_args()
    package(options.edge_all, options.output.resolve())
