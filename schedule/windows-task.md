# Windows Task Scheduler

Run `xmarks capture` daily at 09:00:

1. Open **Task Scheduler** → **Create Basic Task…**
2. Name: `xmarks capture` → Trigger: **Daily**, 9:00 AM.
3. Action: **Start a program**
   - Program/script: `node`
     (or the full path from `where node`, e.g. `C:\Program Files\nodejs\node.exe`)
   - Add arguments: `C:\path\to\xmarks\dist\cli.js capture`
4. Finish, then in the task's **Properties** check
   **"Run whether user is logged on or not"** if you want it to run unattended.

Or from an elevated PowerShell:

```powershell
schtasks /Create /SC DAILY /ST 09:00 /TN "xmarks capture" `
  /TR "node C:\path\to\xmarks\dist\cli.js capture"
```
