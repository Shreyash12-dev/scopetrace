# Join ScopeTrace

Accept the invitation from Shreyash and wait until main contains the app. You only need to clone once. Use your own account, verified email and branch. Do not run create-next-app or git init.

## 2. Tools on each laptop

- Git for Windows with Git Credential Manager: https://git-scm.com/download/win
- Node.js 26 LTS, including npm: https://nodejs.org/en/download
- VS Code: https://code.visualstudio.com/download or an editor the teammate already uses.
- Browser and GitHub account. GitHub CLI, Docker and a local database server are optional.

Open a fresh PowerShell terminal. Check:

```powershell
git --version
node -v
npm.cmd -v
```

Use one Node major (26 for this new app), one package manager (npm), and one committed package-lock.json. Existing repositories should follow their own supported runtime. The app, API and editor live in a single Next.js project. Every laptop can use localhost:3000 independently.

## 4. Dhruv, Shikha and Khushi • clone after first push

Run from your own project parent folder. Each person uses their own name, email and branch. Copy the HTTPS URL from GitHub > Code > Local > HTTPS.

```powershell
$RepoUrl = Read-Host 'Paste the shared HTTPS clone URL'
git clone $RepoUrl scopetrace
Set-Location .\scopetrace
git config user.name (Read-Host 'Your own full name')
git config user.email (Read-Host 'Your verified GitHub email or GitHub-provided noreply address')
git remote -v
git rev-parse --short HEAD
npm.cmd ci
code .
```

If code is unavailable, open the folder from your editor. Each teammate runs **only their own** branch command from the repo root.

| Member | First command | Primary ownership |
|---|---|---|
| Dhruv | git switch -c m1/brief-editor | src/app/page.tsx, layout.tsx, globals.css, src/components/ |
| Shikha | git switch -c m2/extraction | src/lib/ai/ and tests/unit/ai/ |
| Shreyash | git switch -c m3/review-api | src/app/api/review/route.ts, src/lib/contracts/, src/lib/server/, tests/unit/api/ |
| Khushi | git switch -c m4/version-store | src/lib/storage/, tests/e2e/, Playwright config, deployment checks |

```powershell
git branch --show-current
npm.cmd run dev
```

Open the address in the terminal. Press Ctrl+C to stop. Each computer has its own files, port and browser data. A teammate's localhost or IndexedDB data is not accessible via Git. Share synthetic fixtures, not a database.

## First handoff

Use docs/example-request.json and docs/example-response.json to work independently. Review docs/TEAM.md for file ownership and test expectations. Local examples do not need a Gemini key.

## Share your work

Check git status and git diff. Run npm.cmd run lint, npm.cmd run typecheck, npm.cmd run test:unit and npm.cmd run build. Stage only your files, then use git diff --cached. Commit with a descriptive message and run git push -u origin HEAD. Open a pull request to main and ask for review. Shreyash handles the merge. After it merges, update your local main with git switch main and git pull --ff-only origin main, then create a fresh task branch.
