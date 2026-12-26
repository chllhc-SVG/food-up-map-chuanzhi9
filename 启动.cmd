@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
set "PYTHONUTF8=1"
for %%P in ("py -3" "python") do (
  %%~P -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>&1
  if not errorlevel 1 (
    set "runner=%%~P"
    goto ready
  )
)
echo 未找到 Python 3.10 或更高版本。请安装后重新运行。
popd
pause
exit /b 1

:ready
if /i "%~1"=="--verify" goto verify
echo 正在打开本机地图。请保留服务窗口，按 Ctrl+C 停止。
%runner% -B server.py --open
set "result=%errorlevel%"
if not "%result%"=="0" pause
popd
exit /b %result%

:verify
echo 正在临时目录中验收本地源码，不需要 Git 或网络。
%runner% -B tests\verify_clean_release.py --local --summary
set "result=%errorlevel%"
if not "%result%"=="0" echo 验收未通过，请查看上方错误。
popd
pause
exit /b %result%
