# T3 for Pebble

Read your T3 Code threads and reply from a Pebble Time 2. Buttons, saved replies, and system dictation. An independent, unofficial client, published by G-Cyrille under the MIT license.

![Thread list](store/screenshots/emery_threads.png)

[Install from the Pebble Appstore](https://apps.repebble.com/f09e2c791fbb4dd6a175e69b) · [Download 1.3.0](https://github.com/G-Cyrille/t3-pebble/releases/tag/v1.3.0)

English is the default. French is available in the Pebble app settings. [More translations are welcome](TRANSLATING.md).

## Connect

1. Run a T3 Code server with MCP and pairing-code support. Connect any other machines through T3's Connections screen.
2. Install T3 for Pebble, then open its settings in the Pebble mobile app.
3. Paste a fresh **pairing link from T3 Connections** into **T3 address or pairing link**. The server address and masked code fill automatically. You can also enter the address and code separately. Choose permissions and connect.

Direct server links, hosted T3 pairing links, and `t3code://pair?pairingUrl=...` app links are accepted. Only the extracted server address is saved; the full link is never stored. Changing the server clears a code imported from a previous link.

One connection discovers threads on that server and its linked machines. Your phone must reach the server, using HTTPS or your own Tailscale VPN. There is no developer-hosted relay, account, or configuration website. The settings page is bundled with the app.

Read-only is the initial permission. Sending replies, requesting a summary, settling, or snoozing requires suitable T3 permissions. Full access can let agents act without approval; grant it only when intended. Changing permissions requires a new pairing code. Changing the language does not.

## Buttons

| Where | Button | Action |
| --- | --- | --- |
| Thread list | Up / Down | Select a thread; more rows load automatically |
| Thread list | Select | Read the thread or open the group |
| Open group | Back | Return to the category |
| Any screen | Hold Up | Next category: Ended / Working / Snoozed / Settled |
| Thread list | Hold Select | Refresh all, new thread, settle, snooze, mark unread |
| Reader | Up / Down | Scroll; move between message pages at the ends |
| Reader | Select or hold Select | Actions and saved replies |
| Question | Select | Choose an answer, then review and send |
| Reply list | Up | Reach management actions above the first saved reply |
| Draft | Select | Send the displayed reply |
| Draft | Back | Cancel or return to the reply list |

The reply list starts on **3-line summary**. Other choices include dictation, continue, ask what the agent needs, use its recommendation, and wait for the computer. A summary sends a prompt to your agent and may use your provider credits. Every reply is shown as a draft before sending.

To start a conversation, choose **New thread** in the Select-button management menu. Choose a reachable machine and an active project, press Select to dictate, then review and confirm. T3 chooses the project’s effective model and permission defaults within your watch authorization. The new thread opens on the watch. This requires writing permissions and working system dictation; it is hidden in read-only mode.

If creation is unconfirmed, open **New thread** again to resume the same draft. The phone persists a request ID and reuses it after restarts. A lost response or repeated confirmation therefore replays the accepted launch. Changing connections while creation is uncertain requires checking T3 first. Forgetting the connection discards its local creation receipt; it does not delete an already-created server thread.

**Done means a completed reply unread on this watch. Finished means read.** This read state is stored by the phone companion and is independent of desktop T3 read state. Mark unread affects the watch only. The Ended category also contains idle, failed, and interrupted threads, with their own status labels.

## Thread groups

Groups made in T3 Code appear as folders, with their T3 color. Turn on **Settings → Labs → Thread groups** in T3 for each machine. Without it, the list stays flat.

![An open group](store/screenshots/emery_group.png)

- **Browse.** A category shows each group once, with its number of threads in that category out of the total. Open it to see all its threads across projects and machines, including snoozed and settled ones. A thread that needs you also stays at the top of Working.
- **Organize.** Hold Select on a thread, then choose **Group…** to move it, remove it, or dictate the name of a new group. Using the name of an open group joins that group.
- **Start a thread.** **New thread in group** offers the projects already used there.
- **Act on a group.** Hold Select on its row to snooze or wake the threads listed under it in that category. **Settle** is offered in Ended and asks for confirmation.

## Agent questions

When an agent asks a question, open the thread, press Select, then **Answer the question**. Pick options or dictate, then review the answers before sending. Approve permission requests on the computer.

## Watchface plugin

Use Pebble mobile 2.0.0 or newer. After updating, allow the phone app to reach your T3 server or local network if asked. Pick T3 in a plugin-compatible watchface's settings. The plugin uses your existing connection and only reads data.

- **t3/summary** lists all machines together, then each machine. Pick waiting for your input, working, failed in the last 24 hours, estimated oldest wait (from the last thread update), or connection status. Zero counts are blank unless enabled in T3 settings. A question mark means unavailable. A plus sign marks a partial total. Snoozed, settled, archived and moved copies are excluded.
- **t3/followed** tracks one thread, even with read-only access. Open the thread and press Select → Up → Follow on face. Following a second thread replaces the first. Repeat to stop, or clear the selection in settings. Only allow trusted watchfaces to read its title, project, status, input flag, elapsed time and finish time. Timing is for the latest run and may be unavailable on older servers.
- The phone requests updates while subscribed, typically every two minutes for counts and every minute for the followed thread. These intervals are hints. No background notifications are sent.

![Following a thread](store/screenshots/emery_followed.png)

## Refresh behavior

The phone fetches metadata for all threads on all linked machines, then builds a sorted snapshot for the four categories. The app opens on Working when a reachable thread needs you. Human requests come first, followed by running threads, then the most recently updated threads. The list requests metadata only. Following uses a separate minimal read for run timestamps.

The list refreshes about every 60 seconds while open and idle. Updates apply after a two-second pause and preserve the selected thread when possible. Pagination starts two rows before the loaded end. Revision checks prevent mixing old and new pages, and the watch holds a moving window of at most 60 threads. Offline machines keep their previous rows, marked offline, until reachable again.

The reader checks for changes about every 20 seconds. It shows a notice; choose **Latest reply** to load the new text. **Refresh all** fetches metadata again for every category.

## Compatibility

- **Pebble Time 2 / emery** is the only packaged watch platform.
- **Android** has been used on physical hardware. Release UI, pairing, pagination, and language changes are also checked in the Time 2 emulator.
- **iPhone reports are welcome.** Setup and dictation have not been validated on iOS. Please use the [iPhone compatibility issue form](https://github.com/G-Cyrille/t3-pebble/issues/new?template=iphone_compatibility.yml) with your iOS and Pebble app versions. Share both successes and failures.
- Dictation depends on the phone app, its configured service, and network access. It can be unavailable even when reading works. There is no app-specific speech service.
- T3 needs OAuth PKCE pairing and `t3_environment_read`, `t3_environment_links`, `t3_thread_list`, `t3_thread_read`, `t3_thread_send`, `t3_thread_organize`, `t3_project_list`, and `t3_thread_launch`. Groups use `t3_thread_group` and questions use `t3_pending_request`. The integration was checked against the 0.1.19 nightly API of 2026-12-28. Nightly APIs can change; older or different versions may require updates.
- Accented Latin text is supported by the system fonts. Other scripts need font and layout validation. Existing conversations are never translated.

## Build and contribute

Install Node.js 22+, a C compiler for native model tests, Python 3, [Pebble Tool](https://developer.repebble.com/), and SDK 4.44.

```sh
npm ci
npm run check
npm run release
pebble install --emulator emery build/t3-pebble-v1.3.0.pbw
```

`pebble build` also regenerates translations and the embedded settings page. Release packaging removes SDK source maps containing local paths. [Development](docs/development.md), [contribution policy](CONTRIBUTING.md), [planned work](TODO.md), and [publication procedure](store/PUBLISHING.md).

AI-assisted issues and PRs are welcome. Disclose the agents and models used for writing and implementation. [Details and examples](CONTRIBUTING.md#ai-assisted-contributions).

[Privacy policy](https://g-cyrille.github.io/t3-pebble/privacy.html) · [Security reporting](SECURITY.md) · [Releases](https://github.com/G-Cyrille/t3-pebble/releases)

## En français

Les groupes T3 apparaissent comme des dossiers (à activer dans T3, Settings → Labs → Thread groups). Centre ouvre un dossier, Retour revient à la liste. Appui long au centre sur un thread puis « Dossier… » pour le ranger, le retirer ou créer un dossier à la voix. Appui long sur un dossier pour y créer un thread ou agir sur les threads listés. Quand un agent pose une question, ouvre le thread, appuie au centre puis choisis « Répondre à la question ».

Dans les réglages d’un cadran compatible, choisis T3 → summary pour les compteurs ou T3 → followed pour un thread (app mobile Pebble 2.0.0 minimum). Dans le thread, appuie sur Centre → Haut → Suivre au cadran. Refais le geste pour arrêter. Les zéros sont masqués par défaut. Le signe ~ indique une estimation, + un total partiel et ? une donnée indisponible.

Lis les threads T3 et réponds depuis une Pebble Time 2. Dans les réglages de l'app Pebble, choisis Français puis enregistre la langue. La connexion existante reste enregistrée.

Colle un nouveau lien d’appairage depuis Connections dans « Adresse ou lien T3 » : l’adresse et le code masqué se remplissent automatiquement. La saisie séparée reste disponible. Une seule connexion suffit pour les machines liées. Le téléphone doit joindre le serveur, en HTTPS ou via ton VPN Tailscale. Aucun relais n'est hébergé par le développeur.

Un appui long sur Haut change de catégorie. Dans un thread, le bouton central ouvre les actions et les réponses, avec le résumé en trois lignes sélectionné par défaut. Remonte pour atteindre Rafraîchir, Settle, Snooze et Marquer non lu. Chaque réponse passe par un brouillon avant envoi.

Done signifie « terminé non lu sur la montre » ; Terminé signifie « lu ». Cet état n'est pas synchronisé avec celui du PC. Pour créer un thread, choisis « Nouveau thread » dans le menu central, puis la machine et le projet. Dicte la demande et confirme le brouillon. Une création non confirmée peut être reprise depuis le même menu, sans nouveau lancement. Les retours iPhone sont bienvenus via le formulaire GitHub, y compris si tout fonctionne.
