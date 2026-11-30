# Paseo Bots

Paseo Bots adds personal bots to the default Paseo sidebar. Select a bot to continue its native Agent chat. Bot sessions stay out of the default Workspaces list.

The default bot, Ally, can be renamed and customized. You can add more bots from the sidebar or ask any bot to create one. Each bot has its own role instructions, avatar, long-term memory, private Skills, and recurring tasks.

Manage memory, Skills, and schedules in chat or open a bot's settings. Bot and Skill drafts proposed in chat appear above the composer for your confirmation. Skill edits show a diff. Import Skills from public GitHub repositories, skills.sh, or a folder on the Paseo host. Git and outbound access to GitHub are required for remote imports. New recurring tasks use Paseo Heartbeats to start an independent Agent and post results back into the bot's chat. Choose the provider, model, and permission mode in the task editor. Existing tasks keep their saved mode unless you change it. Chat requests to create a task or change its permission mode require confirmation. Full-access modes can run actions without additional approval. If a scheduled run requests approval, it ends and the bot reports the request in chat. The host must be online when a task runs. Paseo 0.17.5 may show schedules for older background bot sessions under Ended even when the daemon still runs them. You can manage those schedules from the bot's settings.

The interface follows the host theme and supports English and Simplified Chinese. Paseo Bots requires Paseo 0.17.5 or later. Chat-based management requires Paseo tools to be enabled for Codex on the host.

Installation requires npm on the host to fetch the locked runtime dependencies. Bot profiles, memory, and private Skills are stored on the host. A bot's role instructions and a summary of saved memories are included in its agent prompt. Chat and tool results go to the bot's configured provider. GitHub and skills.sh imports fetch public repositories when requested. Scheduling uses the local Paseo daemon.

Automatic memory extraction is on by default. After eligible interactive replies, a background Memory extractor sends up to 2,000 characters of user text and 2,000 characters of assistant text from the turn, along with summaries of relevant saved memories, to the first available provider with a usable model. This can be a different provider from the bot's chat provider. Extracted memories are saved on the host. Turn off Auto-extract memories after turns in Chat approvals, or turn off Memory for an individual bot.
