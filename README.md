# NoDive

A desktop agent you steer by voice or text. It sees your screen, uses your mouse and keyboard while you watch, and hands control back the moment you move the mouse. It works with Claude, OpenAI, Gemini, OpenRouter, Groq, Hugging Face, Ollama, LM Studio, or any server that speaks the OpenAI chat format.

![NoDive's panel, model settings and learning page](docs/screenshots/app.png)

## What it does

### Shows what it is doing, right beside your pointer

![The arrow in its seven states: idle, listening, thinking, working, paused, error and done](docs/screenshots/arrow-states.png)

### Explains things with hand-drawn diagrams

![A flow diagram of how a website loads, with the third step highlighted](docs/screenshots/diagram-flow.png)

![A cycle diagram of how NoDive learns: recall, act, reflect, keep, score](docs/screenshots/diagram-cycle.png)

### Points at things on your screen

![A circle, a box and an arrow drawn on the screen, each with a short label](docs/screenshots/pointing.png)

### Learns from its tasks, listens to you, and asks first

| Learning | Voice |
|---|---|
| ![Learning settings](docs/screenshots/learning.png) | ![Voice settings](docs/screenshots/settings-voice.png) |

| Control | Safety |
|---|---|
| ![Control settings](docs/screenshots/settings-control.png) | ![Safety settings](docs/screenshots/settings-safety.png) |

The pictures were taken from the running app with sample content.

## Run it on Windows

There is no ready-made installer to download yet, so run it from the source. You need [Node.js](https://nodejs.org) 22.18 or newer.

1. In a terminal:

   ```
   git clone https://github.com/NPWebLabs/nodive.git
   cd nodive
   npm install
   npm start
   ```

   The install also downloads the speech models.
2. To make your own installer and portable `.exe`, run `npm run dist:win`. They land in `release/`. They are not code-signed, so Windows SmartScreen may warn you: choose **More info**, then **Run anyway**. The installed app is called **NoDive Agent**.
3. Choose a provider, paste your API key, and press **Load list** to pick a model.
4. Type or say what you want.

| Do this | To |
|---|---|
| Tap Ctrl+Shift+Space | Open NoDive, or stop it while it is working |
| Hold Ctrl+Shift+Space | Talk, and let go when you are done |
| Escape twice | Stop |
| Move the mouse, click or type | Take over at once. Press **Resume** to hand back |
| Say "stop", "pause", "resume" or "mute" | The same, by voice |
| Type or speak while it works | Change the task |

## The robot at the top of the screen

It rests at the top centre as a small pill. It shows one line of status and nothing else. Click the robot and talk: it starts working at once. Drag it to move it, and double-click it to send it back to the centre. Everything to read or set is in NoDive Control. It falls asleep after two quiet minutes. The ✕ hides it; the shortcut brings it back, and a running task carries on while it is hidden.

Its face follows the real work: listening, thinking, typing, reading, searching, analysing, speaking, waiting for approval, done or failed. Where several faces fit, it picks one at random.

An eye appears in the pill whenever it looks at your screen.

## NoDive's own arrow

The arrow is NoDive's, not yours. It does not follow your pointer. It appears while NoDive listens or works, and starts from where it last was.

| It looks like | It means |
|---|---|
| Rings on both sides that grow with your voice | Listening |
| Sparkles around it | Planning the next step |
| Flying nose first to a spot | Working there |
| Amber, with a pause sign | You have control, or it is waiting for you |
| Red, with one shake and a message | Something went wrong |
| Green ticks | Done |

If you want it beside your pointer at rest, turn on **Keep the arrow beside my pointer** under Settings, Control. Windows has only one real pointer, so in Drive mode NoDive moves it when it clicks. In Background mode yours stays free.

## NoDive Control

A separate window with the conversation, the steps, results, History, Settings and what NoDive may do. Open it with the shortcut, the tray menu or the window button beside the robot. NoDive cannot see it, and its own clicks and keys never land in it.

- **Ask before a task starts** is off, so NoDive begins as soon as you have spoken. Turn it on and it shows its plan first and waits until you click **Start**, or say "yes" or "start".
- **What it may use.** Mouse and keyboard, apps, web pages, reading files and changing files can each be Off, Ask (once per task) or Allow. All are on Allow at first. With mouse and keyboard allowed it can still reach apps and pages by clicking.
- **Sensitive steps** such as sending, buying, deleting and running commands always need a click. The question appears here, and the robot says so. A voice cannot approve them, because it could come from a video.
- It also shows the conversation, live speech, each step, the last picture your model got, and measured speed. **Test model speed** times your model on a drawn picture.

## Taking over and handing back

Move the mouse, click or press a key while NoDive works, and it stops at once and leaves the mouse and keyboard to you. Do as much as you like: one step, several, or something else. It never carries on by itself.

When you press **Resume**, it:

1. drops its old screenshots and takes a new one,
2. says what is on the screen, which steps you did and what is left, before it may do anything else,
3. makes a new plan and carries on from the first step that is left.

Approvals you gave before do not count after a takeover. In Background mode, moving the mouse does not pause it, because it does not use your pointer.

| Status | It means |
|---|---|
| AI working | NoDive is acting |
| Human control | You have the mouse and keyboard |
| Ready to resume | You have been still for a moment. Press **Resume** when you want |
| Analyzing screen | It is looking at what changed |
| Waiting for approval | A step needs your click |
| Task completed, Task failed | The end, with the reason |

At the end NoDive Control shows what it checked, how many steps it did and how many you did, and a picture of the final screen. If it could not confirm the result, it says so instead of "completed". Which steps were yours is the model's judgement from the screen. The picture is not saved.

## Diagrams

Ask "show me a diagram of how this works" and it draws one by hand on a sheet of paper: a flow, steps, a cycle, a tree, a hub or pairs. It then explains one part at a time. Press Escape twice to close it.

## Learning from its own tasks

- After a task that took several steps, failed or was corrected by you, it sends your model one extra short request: what should be done better next time? The answer is kept as up to three short lessons.
- Lessons that fit a new request go along with it as hints. A routine that worked can be kept as numbered steps.
- Each lesson is counted as helpful or harmful. Harmful ones are dropped, and a changed one that does worse goes back to the version that worked. Undoing a task counts against the lessons it used.
- Settings, Learning compares your latest tasks with the ones before, so you can see whether it is getting better.
- Lessons stay on this computer. They carry no passwords, addresses or advice against an approval, and approvals work the same as before.
- See, forget or turn off learning under Settings, Learning.

## Files, documents and research

- It works on files directly: find, read, create, edit, move and delete. It reads PDF, Word, Excel and text, and creates Word, Excel, CSV, Markdown and text. Scanned PDFs without text are not read.
- Desktop, Documents and Downloads are allowed. Anything else asks first, and so does replacing or deleting. Deleted items go to the Recycle Bin. Keys, passwords and app data folders are never opened.
- For research it reads public web pages in a separate, hidden browser that is not signed in to anything.
- Longer tasks show a plan with stages. If NoDive is closed in the middle, it offers to carry on next time, and looks at the screen first. This needs history to be on.

## Always ready (off until you turn it on)

- **Start with the computer** is under Settings, Control.
- **Wake word** is under Settings, Voice. The microphone then stays on, but speech is checked on this computer and dropped unless it starts with "NoDive". The offline check understands English speech only.
- **Working speed** is Safe, Normal or Fast. None of them turns an approval off, and Safe asks before every step.

History shows the speeds measured on your own computer. The app sends the model single screenshots, not video.

## Talking to it

- **One voice.** It follows the nearest person and ignores others, television and music. For the surest result, open Settings, Voice, and press **Learn my voice**: then it follows only you. The sample is encrypted on this computer and can be deleted there.
- **Noise.** Background noise is removed by itself in loud rooms.
- **It starts before you finish.** "Open Chrome and search for…" opens Chrome while you are still talking. Only opening an app or page starts early.
- **Talk while it works.** No new action starts while you speak. What you say changes the task. "Stop", "ruko" and "रुको" end it, from anyone in the room. Hindi words need the cloud speech setting.
- **Lost internet.** It waits up to two minutes, tries again and carries on.

How the parts fit together is in `docs/ARCHITECTURE.md`.

## Modes

| Mode | What it does |
|---|---|
| Preview | Shows where it would act. Nothing is clicked or typed. |
| Guide | Points and explains while you do the clicking. |
| Background | Presses buttons, fills empty fields and scrolls without moving your pointer. Windows only, and new: some apps do not support it. |
| Drive | Uses your real mouse and keyboard. |

## After a task

- **Next steps:** up to three suggestions appear as buttons. Nothing runs until you click one, and approvals still apply.
- **Undo the last edit** sends undo to the app that was edited: typing, deleting, pasting or dragging. Sent messages, closed windows and finished purchases cannot be undone, which is why those ask first.
- **Run again** in History gives the same request a fresh start. It looks at the screen anew instead of repeating old clicks blindly.

## Commands that need no model

"Open Notepad", "open youtube.com", "scroll down", "again", "press ctrl+s", "type hello", "click", "next tab", and "Chrome kholo" or "neeche scroll karo" run at once, with no key and no network. Anything longer goes to your model.

## Choosing a model

Any model that supports tool calling can drive it. Models that see images work best. For text-only models, turn off **This model can see images**, and NoDive reads the screen as text instead.

If clicks land in the wrong place, change **How this model points**: some models use pixels, others a 0 to 1000 grid.

For Ollama, install a model that supports both tools and vision, then choose it with **Load list**.

## Languages

Speech recognition on this computer is English only. For Hindi, Marathi and others, set **Speech recognition** to the cloud service, choose **Use Groq Whisper** or **Use OpenAI**, and enter a language code such as `hi`. It uses the key you already saved for that provider.

## Safety

- Sending, posting, buying, deleting, sharing, installing and similar steps wait for you to click **Approve**. NoDive cannot click its own buttons. A step being in the plan does not approve it.
- Running a command in a terminal, an editor's terminal or the Run dialog waits for approval too.
- Password fields are blocked (Windows and macOS). Apps on your blocked list are blacked out of screenshots and cannot be clicked.
- API keys are encrypted by the operating system and never reach the interface or the logs.
- Each request also carries the titles of open windows, except blocked apps. Turn this off under Safety.
- Screenshots go only to the provider you choose. Screenshots and audio are never saved. History stays on this computer and can be turned off.

The checks read button names. A button with only an icon, in an app that gives it no name, can only be recognized by the model, so stay nearby. Choose **Every click and key press** under Safety for full control.

## Work on the code

Needs Node 22.18 or newer.

```
npm install          # also downloads the speech model (55 MB)
npm start
npm test             # logic, model protocols, agent loop, takeover and resume
npm run test:e2e     # Linux with Xvfb and python-xlib: real screen, mouse, keyboard and microphone
npm run dist:win     # installer and portable .exe, in release/
npm run dist:mac     # on a Mac
```

Optional environment variables: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `HF_TOKEN` are used when no key is saved. `NODIVE_DATA` changes the data folder.

### Before you release it to others

- **Sign it.** Set `CSC_LINK` and `CSC_KEY_PASSWORD` (and Apple notarization details for macOS). Without this, Windows warns people and macOS refuses to open it.
- **Updates.** Add a `publish` entry under `build` in `package.json`, for example `{ "provider": "github", "owner": "...", "repo": "..." }`. Builds without one do not check for updates. Only ship updates from signed builds.
- **Speech model licence.** The bundled Kroko model has its own licence: https://huggingface.co/Banafo/Kroko-ASR

### Where things are

| Folder | What it does |
|---|---|
| `src/main` | Windows, overlay, shortcuts, permissions, updates |
| `src/services/ai` | One adapter per protocol: Claude, OpenAI Responses, Chat Completions |
| `src/services/agent` | The task loop, tools and instructions |
| `src/services/vision` | Capture, change detection, OCR, coordinates |
| `src/services/automation` | Mouse, keyboard, windows, accessibility |
| `src/services/safety` | Approvals, action checks, takeover and stop |
| `src/services/voice` | Speech recognition, in its own process |
| `src/services/memory` | Settings, history, conversation |
| `src/renderer` | The interface, in plain HTML, CSS and JavaScript |

## Licence

MIT, see [LICENSE](LICENSE). Bundled models and libraries keep their own licences, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
