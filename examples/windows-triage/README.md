# Windows mail and PR triage

These example scripts poll classic Outlook through COM and Azure DevOps through Windows authentication. Set them up in a directory outside any repository that you push. Reports include extracts from their source events and are stored on the daemon host.

1. Copy the example directory to a private local directory. Run it as the Windows user who has access to Outlook and Azure DevOps. Use Windows PowerShell, including STA for Outlook.
2. Set `PASEO_TRIAGE_ADO_COLLECTION` to the HTTPS collection URL. Create a schedule for the bot, then set `PASEO_TRIAGE_SCHEDULE_ID` to that schedule's ID. You can also pass `-CollectionUrl` and `-ScheduleId` to the respective scripts. Point the schedule to your private copy of [schedule-prompt.md](schedule-prompt.md) and fill in its paths locally.
3. Create a local `models.json` array with one object per fallback. Use `provider`, `model`, and optionally `thinking`, matching the IDs in your Paseo installation. The dispatcher tries them in order when it creates a case. Use `-Paseo` if the CLI is not on PATH. Pass `-WorkRoot` with the directory the agent may read.
4. Keep reports in the default `plugin-data/personal-assistants/triage-reports` directory under the same Paseo home as the daemon. If you have a portable installation, set `PASEO_HOME` consistently in the bot's execution environment. The plugin checks each report against the index in that directory before opening it.

The ADO poller seeds comment IDs on its first successful run. Outlook can return existing unread mail in its initial lookback window. Both pollers write a local state file. Optional `ignore-senders.txt` and `ignore-subjects.txt` contain one Outlook substring filter per line. Keep local settings, reports and state outside version control.

New PR reports use one session per repository and PR number. Further comments continue that session. The dispatcher fetches each selected comment and its file position in the reviewed iteration. It includes a short excerpt from the matching commit when that file is available. Set `PASEO_TRIAGE_ADO_COLLECTION` in the dispatcher's environment so it can validate that all review requests stay within that collection. Each Outlook item has its own identity, even when two items have the same subject. The `Report:` line from the schedule prompt enables the report and analysis actions on saved cards.
