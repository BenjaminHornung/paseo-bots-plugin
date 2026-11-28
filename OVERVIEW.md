# Paseo Bots

Paseo Bots adds personal bots to the default Paseo sidebar. Select a bot to continue its native Agent chat. Bot sessions stay out of the default Workspaces list.

The default bot, Ally, can be renamed and customized. You can add more bots from the sidebar or ask any bot to create one. Each bot has its own role instructions, avatar, long-term memory, private Skills, and recurring tasks.

Manage memory, Skills, and schedules in chat or open a bot's settings. Import Skills from public GitHub repositories, skills.sh, or a folder on the Paseo host. Git and outbound access to GitHub are required for remote imports. New recurring tasks start an independent Paseo Agent and post results back into the bot's chat. Choose the provider and model in the task editor. Independent scheduled Agents require a supported unattended permission mode. Tasks created from chat use the Bot's provider and default model unless a different configuration is requested. The host must be online when a task runs. Paseo 0.17.5 may show schedules for older background bot sessions under Ended even when the daemon still runs them. You can manage those schedules from the bot's settings.

Plugin settings control which chat changes require approval for all bots on the host. Skill changes apply directly by default, and schedule changes submit a draft. Bot profile drafts, Skill edit diffs, and schedule drafts appear above the chat composer.

The interface follows the host theme and supports English and Simplified Chinese. Paseo Bots requires Paseo 0.17.5 or later. Chat-based management and on-demand Skill reading require Paseo tools to be enabled for the selected provider on the host.

Installation requires npm on the host to fetch the locked runtime dependencies. Bot profiles, memory, and private Skills are stored on the host. New chats select an available provider and model from Paseo. Role instructions and a summary of saved memories are contributed through Paseo, and chat and tool results go to the configured provider. GitHub and skills.sh imports fetch public repositories when requested. Scheduling uses the local Paseo daemon.
