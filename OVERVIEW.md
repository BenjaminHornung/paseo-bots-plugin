# Paseo Bots

Paseo Bots adds personal bots to the default Paseo sidebar. Select a bot to continue its native Agent chat. Bot sessions stay out of the default Workspaces list.

The default bot, Ally, can be renamed and customized. You can add more bots from the sidebar or ask any bot to create one. Each bot has its own role instructions, avatar, long-term memory, private Skills, and recurring tasks.

Manage memory, Skills, and schedules in chat or open a bot's settings. Bot and Skill drafts proposed in chat appear above the composer for your confirmation. Skill edits show a diff. Import Skills from public GitHub repositories, skills.sh, or a folder on the Paseo host. Git and outbound access to GitHub are required for remote imports. New recurring tasks use Paseo Heartbeats to start an independent Agent and post results back into the bot's chat. Choose the provider, model, and permissions in the task editor. Codex plans default to Full Access, which allows file edits, commands, and network access without additional approval. The host must be online when a task runs. Paseo 0.17.5 may show schedules for older background bot sessions under Ended even when the daemon still runs them. You can manage those schedules from the bot's settings.

The interface follows the host theme and supports English and Simplified Chinese. Paseo Bots requires Paseo 0.17.5 or later. Chat-based management requires Paseo tools to be enabled for Codex on the host.

Installation requires npm on the host to fetch the locked runtime dependencies. Bot profiles, memory, and private Skills are stored on the host. The current bot uses Codex. Its role instructions and a summary of saved memories are included in the agent prompt, and chat and tool results go to the configured Codex provider. GitHub and skills.sh imports fetch public repositories when requested. Scheduling uses the local Paseo daemon.
