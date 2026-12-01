<img src="assets/icon.png" width="80" height="80" alt="Paseo Bots icon">

# Paseo Bots

Personal bots in the default Paseo sidebar, with native chat, independent memory, private Skills, and recurring tasks.

## Features

- Select any bot to resume its current Paseo Agent chat. Bot sessions stay out of the default Workspaces list.
- Start with Ally, the built-in bot. Rename it, give it a role, and choose an avatar and color. Create more bots from the sidebar or ask a bot to create one for you.
- Ask a bot to remember or forget something. Review and edit its long-term memory in settings.
- Save reusable workflows as private Skills. Create them in chat, edit them in settings, or import them from public GitHub repositories, skills.sh, or an absolute folder path on the Paseo host.
- When a bot proposes creating or editing a Bot profile or a private Skill, review the draft above the chat composer and confirm to save. Skill edits show the changed lines. Choose Later to resume from View draft.
- Ask a bot to run a task on a schedule. Choose the Agent, model, permissions, and recurrence in Bot settings. New Paseo Heartbeats run an independent Agent and post results back to the bot's chat. The host must be online when the task runs.
- On desktop, hover over a bot or focus its settings button to edit it. On phones and narrow layouts, the settings button is always visible. The interface follows the current Paseo theme and supports English and Simplified Chinese.

Try asking Ally:

- “Create a research bot that checks primary sources.”
- “Remember that I prefer short weekly reports.”
- “Save this workflow as one of your Skills.”
- “Every Monday at 09:00, summarize last week's work and send it here.”

## Screenshots

![Paseo sidebar and Launch Desk chat](assets/screenshots/sidebar-and-chat.png)

Launch Studio settings: [Profile](assets/screenshots/bot-profile.png), [Memory](assets/screenshots/bot-memory.png), [Skills](assets/screenshots/bot-skills.png), and [Schedules](assets/screenshots/bot-schedules.png).

## Local development

Use Node.js 22 and a Paseo host running version 0.17.5 or later. From the repository root on that host:

```sh
npm ci
npm run typecheck
npm test
paseo plugin install "$PWD"
```

Paseo Bots is the display name. The runtime ID remains `personal-assistants`, so reload an existing local installation with `paseo plugin reload personal-assistants`.

## License

Paseo Bots is licensed under the [MIT License](LICENSE). Keep the original copyright and license notices when redistributing the plugin or a modified version.
