@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Maya AutoPilot - robust setup

rem =====================================================================
rem  Maya AutoPilot - robust one-click setup (Windows)
rem  - verifies tools, installs deps, syntax-checks, syncs version,
rem    runs tests, locates Chrome/Edge, launches it loading THIS folder
rem    as an unpacked extension in a clean separate profile.
rem  Honest limit: cannot guarantee Chrome UI state / API keys / Firebase.
rem =====================================================================

cd /d "%~dp0"
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

set "LOG=%TEMP%\maya-setup.log"
> "%LOG" echo Maya AutoPilot setup log %DATE% %TIME%

echo ================================================================
echo  Maya AutoPilot - robust setup
echo  folder: %ROOT%
echo  log:    %LOG%
echo ================================================================
echo.

rem ---------- helper: fail ----------
goto :start
:fail
  echo.
  echo [ERROR] %*
  echo        see log: %LOG%
  echo.
  pause
  exit /b 1

rem ---------- helper: find a browser ----------
:find_browser
  set "BROWSER="
  rem Chrome (common locations)
  if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  if not defined BROWSER if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LocalAppData%\Google\Chrome\Application\chrome.exe"
  rem Chrome on PATH
  if not defined BROWSER for /f "tokens=*" %%p in ('where chrome 2^>nul') do if not defined BROWSER set "BROWSER=%%p"
  rem Edge fallback (Chromium, supports unpacked extensions)
  if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  if not defined BROWSER for /f "tokens=*" %%p in ('where msedge 2^>nul') do if not defined BROWSER set "BROWSER=%%p"
  goto :eof

:start
rem ===================== [1] prerequisites =====================
echo [1/6] Checking prerequisites...
where node >nul 2>nul || call :fail "Node.js not found. Install https://nodejs.org/ and re-run."
where npm  >nul 2>nul || call :fail "npm not found. Reinstall Node.js (includes npm)."
node --version >>"%LOG%" 2>&1
npm --version  >>"%LOG%" 2>&1
for /f "tokens=*" %%v in ('node --version') do echo       node %%v
for /f "tokens=*" %%v in ('npm --version')  do echo       npm  %%v

rem required files
for %%f in (manifest.json background.js content.js popup.html popup.js hook-injected.js hook.js firebase-config.js questions-template.json) do (
  if not exist "%ROOT%\%%f" call :fail "missing required file: %%f"
)
if not exist "%ROOT%\icons" call :fail "missing icons/ folder"
echo       required extension files present
echo.

rem ===================== [2] dependencies =====================
echo [2/6] Installing dev dependencies...
if exist package-lock.json (
  call npm ci >>"%LOG%" 2>&1
  if errorlevel 1 (
    echo       npm ci failed, falling back to npm install...
    call npm install >>"%LOG%" 2>&1 || call :fail "npm install failed (see log)"
  )
) else (
  call npm install >>"%LOG%" 2>&1 || call :fail "npm install failed (see log)"
)
echo       devDependencies installed
echo.

rem ===================== [3] version sync =====================
echo [3/6] Syncing version...
for /f "tokens=*" %%v in ('node -p "JSON.parse(require(\"fs\").readFileSync(\"manifest.json\",\"utf8\")).version"') do set "EXTVER=%%v"
if "%EXTVER%"=="" call :fail "could not read manifest.json version"
node -e "const fs=require('fs');const m=JSON.parse(fs.readFileSync('manifest.json','utf8'));const p=JSON.parse(fs.readFileSync('package.json','utf8'));p.version=m.version;fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');" >>"%LOG%" 2>&1
echo       extension version: %EXTVER%  (package.json synced)
echo.

rem ===================== [4] syntax checks =====================
echo [4/6] Syntax-checking scripts + manifest...
node --check background.js    || call :fail "background.js syntax"
node --check content.js       || call :fail "content.js syntax"
node --check popup.js         || call :fail "popup.js syntax"
node --check hook-injected.js || call :fail "hook-injected.js syntax"
node --check hook.js          || call :fail "hook.js syntax"
node --check firebase-config.js || call :fail "firebase-config.js syntax"
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8'));console.log('manifest.json OK')" || call :fail "manifest.json invalid"
node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'));console.log('package.json OK')" || call :fail "package.json invalid"
echo       syntax + JSON OK
echo.

rem ===================== [5] tests =====================
echo [5/6] Running tests...
call npm test >>"%LOG%" 2>&1
if errorlevel 1 (
  echo       [WARN] tests reported failures - extension can still load; see %LOG%
) else (
  echo       tests passed
)
echo.

rem ===================== [6] launch browser =====================
echo [6/6] Launching browser with unpacked extension...
call :find_browser

set "PROFILE=%ROOT%\.chrome-test-profile"
if not exist "%PROFILE%" mkdir "%PROFILE%" >nul 2>nul

if defined BROWSER (
  echo       browser: %BROWSER%
  echo       profile: %PROFILE%  (separate clean profile; your main profile untouched)
  echo       --load-extension="%ROOT%"
  start "" "%BROWSER%" --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check --load-extension="%ROOT%" "chrome://extensions"
) else (
  echo       [WARN] Chrome/Edge not found automatically.
  echo       Manually: open chrome://extensions, enable Developer mode, "Load unpacked", select:
  echo              %ROOT%
  start "" "chrome://extensions" >nul 2>nul
)

echo.
echo ================================================================
echo  NEXT (manual, cannot be scripted safely):
echo   * Verify Maya AutoPilot appears under chrome://extensions.
echo   * AI optional + per PROFILE: open popup, pick Gemini (key AIza...)
echo     OR OpenRouter (key sk-or-...), paste YOUR key, Connect.
echo   * Coding page shortcut: chrome://extensions/shortcuts ->
echo     "Maya: solve coding question..." = Ctrl+Shift+Space
echo     (also in-page Alt+Shift+M; on Windows disable Alt+Shift layout toggle)
echo   * Hard-refresh an already-open test page: Ctrl+Shift+R.
echo   * Right-click blocked on proctoring pages is EXPECTED.
echo   * FRIEND'S LAPTOP: not synced. Friend runs THIS setup.bat in THEIR
echo     Chrome profile and adds THEIR OWN API key. Firestore offline is
echo     nonfatal; AI path is independent.
echo ================================================================
echo.
echo Setup complete. Log saved to %LOG%
echo.
pause
endlocal
exit /b 0
