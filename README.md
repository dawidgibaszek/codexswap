<div align="center">
  <img src="resources/icon.png" width="88" alt="CodexSwap icon">
  <h1>CodexSwap</h1>
  <p>A Windows desktop app for switching between Codex profiles, checking usage, and picking up local sessions.</p>
  <p><strong><a href="https://github.com/dawidgibaszek/codexswap/releases/download/v0.1.25/CodexSwap-Setup-0.1.25-win-x64.exe">Download for Windows x64</a></strong> · <a href="INSTALLATION.md">Instalacja po polsku</a> · <a href="USER_GUIDE.md">Podręcznik</a></p>
</div>

![CodexSwap overview with fictional profiles and usage meters](artifacts/screenshots/public/overview.png)

CodexSwap installs as **Codex Manager**. It keeps each managed profile’s Codex login and local session history in its own directory. Use the official Codex sign-in to add a profile, then choose which account to open in Codex CLI or local VS Code.

## What you can do

| Feature | How it works |
| --- | --- |
| Switch profiles | Open Codex CLI or your regular local VS Code with a saved account. Close existing VS Code windows before launching it on a different profile. |
| Check usage | See the latest usage readings, reset times, and notifications for your managed accounts. |
| Update the app | Use the small button beside the local workspace status to check for updates and install a newer version when available. |
| Built-in Codex chat | Choose an account when you start or resume a conversation and select a model in each tab. Stream Markdown replies, stop a turn, and respond to command and file-change approvals. |
| Shared history | Browse sessions across profiles and open the latest linked conversation in CodexSwap, Codex CLI, VS Code, or Codex Desktop. A different history store receives a saved copy of the text messages. |
| Open Codex Desktop | Use the shared Codex sign-in on Windows. When separate authorization is needed, you choose whether to open it in your browser. |
| Manage skills | Browse skills in a local repository and import one or all into standard Codex or a managed profile. Existing skills are updated when the imported skill declares a higher numeric version in SKILL.md. You can also import from a public GitHub link. |

## Screenshots

Screenshots were captured from the Windows app with fictional accounts. No personal account data is included.

| Accounts | Open a saved profile |
| --- | --- |
| ![Accounts with three fictional Codex profiles](artifacts/screenshots/public/accounts.png) | ![Dialog for opening CLI, VS Code, or Desktop with a selected profile](artifacts/screenshots/public/open-account.png) |
| **Usage** | **Skills** |
| ![Usage windows for fictional accounts](artifacts/screenshots/public/usage.png) | ![Skills import and repository controls](artifacts/screenshots/public/skills.png) |

## Get started

1. Download the Windows x64 installer from [GitHub Releases](https://github.com/dawidgibaszek/codexswap/releases/latest), then launch **Codex Manager** from the Start menu.
2. For account management, install [Codex CLI](https://learn.chatgpt.com/docs/quickstart) separately. This release supports **Codex CLI 0.172.0**. VS Code and Codex Desktop are separate installations.
3. Open **Integrations → Scan clients**, then **Accounts → Add account**. Complete the official sign-in once for each managed profile. To use a specific browser on this computer, choose **Copy link** on the profile card.
4. Choose **Use account** on a profile to open a client.

To sign in from a second computer, choose **Other computer** on the profile card. Keep CodexSwap open, visit the displayed address on the other computer, and enter the one-time code after signing in. Enable device code login in ChatGPT security settings or ask your workspace admin to allow it.

The installer is unsigned, so Windows may show a publisher warning. The release includes a SHA-256 checksum for the downloadable file.

## Build from source

On Windows, use Node.js 24 and npm 11.

~~~powershell
npm ci
npm run build
npm start
npm test
npm run package:win
~~~

The Windows installer is built into the local `release/` directory.

## Project notes

- [Compatibility](COMPATIBILITY.md) and [known limitations](KNOWN_LIMITATIONS.md)
- [Privacy](PRIVACY.md) and [security model](SECURITY.md)
- [Changelog](CHANGELOG.md)

CodexSwap is an independent project. Codex and ChatGPT are OpenAI products.
