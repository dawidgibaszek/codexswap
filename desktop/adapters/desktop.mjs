import path from 'node:path';
import { launch, runFile, system, systemExe, windows } from '../platform.mjs';

const appIdPattern = /^OpenAI\.[A-Za-z0-9_.-]+![A-Za-z0-9_.-]+$/i;

export async function detect() {
  if (!windows) return { detected: false };
  try {
    const { stdout } = await runFile(systemExe('WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `$entries = Get-StartApps | Where-Object { $_.Name -in @("Codex","ChatGPT") -and $_.AppID -like "OpenAI.*!*" }
       $packages = Get-AppxPackage -Name 'OpenAI.*' -ErrorAction SilentlyContinue
       $entries | ForEach-Object {
         $family = $_.AppID.Split('!')[0]
         $package = $packages | Where-Object { $_.PackageFamilyName -eq $family } | Select-Object -First 1
         [pscustomobject]@{ AppID = $_.AppID; Version = [string]$package.Version; Name = $_.Name }
       } | ConvertTo-Json -Compress`,
    ], { windowsHide: true, timeout: 8000, maxBuffer: 32768 });
    const result = stdout.trim() ? [JSON.parse(stdout)].flat() : [];
    const entries = result.filter((item) => typeof item?.AppID === 'string' && appIdPattern.test(item.AppID));
    const entry = entries.find(({ Name }) => Name === 'Codex') ?? entries[0];
    if (entry) return { detected: true, appId: entry.AppID, version: /^\d+(\.\d+){1,3}$/.test(entry.Version) ? entry.Version : undefined };
    return { detected: false };
  } catch { return { detected: null }; }
}

export function open(appId) {
  if (!appIdPattern.test(appId)) throw new Error('INVALID_INPUT');
  return launch(path.join(system, 'explorer.exe'), ['shell:AppsFolder\\' + appId]);
}
