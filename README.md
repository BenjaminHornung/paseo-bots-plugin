```text
Read https://raw.githubusercontent.com/zwmmm/paseo-bots-plugin/main/docs/agent-guide.md and help me set up my Paseo Bot.
```

<img src="assets/icon.png" width="80" height="80" alt="Paseo Bots icon">

# Paseo Bots

[![Latest GitHub release](https://img.shields.io/github/v/release/zwmmm/paseo-bots-plugin?label=release)](https://github.com/zwmmm/paseo-bots-plugin/releases/latest)
[![Paseo Marketplace](https://img.shields.io/badge/Paseo-Marketplace-5865F2)](https://paseo.sh/plugins/zwmmm/personal-assistants)
[![MIT license](https://img.shields.io/badge/license-MIT-64748B)](LICENSE)

Add personal Bots to the Paseo sidebar. Chat in a native Agent session, ask a Bot to remember how you work, give it private Skills and tools, or have it handle email, run tasks, and accept delegated work.

## Get started

1. Enable plugins on your Paseo host and install **Paseo Bots** from the plugin catalog.
2. For chat-based setup and delegation, enable **Inject Paseo tools into agents** in the host's **Tools & prompts** settings if those tools are missing.
3. Open **Ally** from the Bot sidebar or create a Bot of your own. Paste the prompt at the top of this page into its chat.

The [Agent guide](docs/agent-guide.md) covers first-time setup, permissions, and 40 feature prompts.

## What Bots can do

- **Chat and manage Bots.** The sidebar opens or resumes native Bot chats and shows running, waiting, and unread states. Find Bots on connected hosts that have the plugin installed. Each host stores its own Bot data.
- **Choose how a Bot works.** Set a name, avatar, color, role instructions, and a delegation note. In **Profile**, choose a provider, model, thinking level, permission mode, and any options the provider supports on that host. New chats use the saved configuration.
- **Remember preferences and reuse workflows.** Ask a Bot to remember, update, or forget information. Search, filter, edit, pin, archive, or restore memories in settings. Disable memory for one Bot or automatic extraction for the host. Create, edit, enable, disable, restore, or delete private Skills. Import them from a public GitHub repository, skills.sh, or a folder on the Bot's host. Supported Codex Bot sessions can also use [private MCP servers](docs/agent-guide.md#08-private-mcp).
- **Delegate work from chat.** Ask a workspace or Bot Agent to hand off a task by name, type `@Bot Name.bot`, or choose **Attach delegation target** in the composer's **+** menu. The parent Agent passes the task and relevant context to a native child session, and the first result returns to the parent chat. Inspect the run with **View run** or the native Subagents panel.
- **Run on a schedule or event.** Create, edit, pause, resume, or run recurring tasks from chat or settings. New Paseo Heartbeats start a separate Agent and post results back to the Bot's chat. The editor starts with the Bot's model settings, and each task saves its own configuration and permission mode. The host must be online when the task runs. [Event tasks](#event-tasks) can also react to webhooks, GitHub activity, completed Bot turns, or incoming mail.
- **Work with email.** Connect mailboxes to search, read, and summarize messages. Draft messages or forwards for review, or run a task when matching mail arrives. See [Email event tasks](#email-event-tasks) for setup and review options.
- **Review changes in chat.** Bot creation and profile changes have confirmation cards. Skill changes show a text diff, and the host controls review for Skill and schedule edits. New schedules and schedule permission changes requested in chat always require confirmation.

The sidebar and dialogs follow Paseo's theme and support English and Simplified Chinese. On desktop, hover over a Bot or focus its settings button. On touch layouts, the button stays visible.

## Try it

- “Create a research Bot that checks release drafts for missing details.”
- “Remember that I prefer short handoffs with open questions at the end.”
- “Save this review workflow as a private Skill.”
- “Every Monday at 09:00, summarize the open launch decisions and send the result here.”

## Event tasks

Open **Bot settings → Tasks → Event tasks**. Choose a generic webhook, a newly opened GitHub pull request or issue, or the end of a turn in the Bot's current chat. Each match starts a separate Agent with the saved instructions, model, and permissions. The Bot's chat shows the status and links to the run or its permission settings.

For remote senders, forward `/bot-events/` through your HTTPS reverse proxy to the loopback address shown in **Connection settings**. The listener keeps its port across restarts. Set `PASEO_BOT_EVENTS_PUBLIC_URL` in the daemon's environment to show the public HTTPS origin in copyable URLs. Keep the daemon running to receive events. Copy the signing secret or bearer token from the task's connection settings.

- **GitHub.** Add the task's Payload URL and Secret in the repository's Webhooks settings. Use `application/json` and select **Pull requests** or **Issues**. Open a test pull request or issue to verify delivery. The task receives the event type and the URL of the new item along with its saved instructions.
- **Generic webhook.** Send a POST with `Authorization: Bearer <token>`. Set an `Idempotency-Key` and reuse it when retrying the same delivery.

### Email event tasks

1. Go to **Settings → Paseo Bots → Manage email** and connect a mailbox on the Bot's host.
2. Open **Bot settings → Tasks → Event tasks → Email → New mail received** and select the mailbox and folder.
3. To preselect a sending account, use **Bot settings → Role → Default mailbox**. You can also choose the sender on the review card.

The Bot drafts recipients and message content from the request or task. Sending from chat, a schedule, or an email event requires review by default. In **Manage email**, configure review exemptions per Bot and mailbox. Marking specific messages as read is exempt by default.

For Outlook.com or Microsoft 365, set `PASEO_BOTS_MICROSOFT_CLIENT_ID` in the **Paseo daemon's** environment before starting it. Use the application ID of an Entra public client that supports personal and organizational Microsoft accounts with public client flows enabled. Device authorization uses the tenant's global Microsoft endpoints and requires no client secret. Sign-in uses `User.Read`, `Mail.Read`, and `offline_access`. Grant `Mail.Send` separately for sending and `Mail.ReadWrite` for marking messages as read or moving them to Trash.

## Screenshots

![Paseo Bots in the sidebar, with a Bot chat and its settings](assets/paseo-bots-promo.png)

### Sidebar and chat

![Paseo desktop showing the Bot sidebar and a delegated result in the originating chat](assets/screenshots/sidebar-and-chat.png)

### Delegation

![A delegated Research Assistant task in Paseo's native Subagents panel](assets/screenshots/bot-delegation.png)

### Bot settings

![The expanded two-column advanced configuration in the Bot Profile tab](assets/screenshots/bot-advanced.png)

[Profile](assets/screenshots/bot-profile.png) · [Memory](assets/screenshots/bot-memory.png) · [Skills](assets/screenshots/bot-skills.png) · [Schedules](assets/screenshots/bot-schedules.png)

## Contribute

An issue labeled [`PR`](https://github.com/zwmmm/paseo-bots-plugin/labels/PR) is a feature the maintainers would like the community to implement. If you want to build it, leave a comment on the issue and link it in your pull request.

### Local development

Use Node.js 22 and a Paseo host running version 0.19.1 or later. Run these commands from the repository root on that host.

```sh
npm ci
npm run typecheck
npm test
paseo plugin install "$PWD"
```

The runtime ID is `personal-assistants`. Reload a local installation with `paseo plugin reload personal-assistants`. See [AGENTS.md](AGENTS.md) for development and verification rules.

## License

[MIT](LICENSE)
