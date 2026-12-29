# How NoDive works

Six engines run side by side. They share an event bus (`src/services/orchestration/event-bus.ts`) and never wait for each other.

| Engine | Where | Runs |
|---|---|---|
| Voice | `services/voice/` in its own process, `renderer/scripts/voice.js` | While the microphone is on |
| Vision | `services/vision/` | While a task runs or you are talking to it. Off at rest and while waiting for the wake word |
| Intelligence | `services/ai/`, `services/agent/` | While a task runs |
| Orchestration | `services/orchestration/` | Always |
| Control | `services/automation/`, `services/filesystem/`, `services/browser/` | One action at a time |
| Safety | `services/safety/` | Before every action |

## From voice to action

1. An audio worklet sends 32 ms frames over a WebSocket on this computer to the speech process.
2. `NoiseCleaner` measures the room by its quietest recent moment and removes noise only when the room is loud. It never switches in the middle of a sentence.
3. `VoiceFocus` decides whether the sound is near enough and whether it is the person in focus. Identity uses the original sound, words use the cleaned sound.
4. `Segmenter` turns speech into partial text and finished requests, and cuts away another voice that begins or ends in the middle.
5. `HeadStart` reads the partial text. A finished "open …" followed by another instruction runs at once. The model is then told it is done.
6. `Agent` sends the request with a screenshot. Each action runs as soon as the model has finished writing it, not when the whole reply is done.

## Learning

1. `Lessons.recall` picks up to five lessons that share words with the request or belong to the app in front. They go along with the first message, as hints.
2. `Agent` records each step, whether it worked, and what the user corrected.
3. `reflect` sends that record to the model after the task, apart from the conversation and without screenshots. Quick and simple tasks skip this.
4. `Lessons.learn` refuses anything about secrets, addresses or approvals, and merges a lesson with one that says nearly the same.
5. `Lessons.score` counts each lesson as helpful, harmful or neither. After a reflected task the model names which, a short clean task counts as helpful, and an undo by the user counts as harmful.
6. A replaced lesson starts its count again and keeps the last version that worked. Two harmful uses bring that version back.
7. `TaskHistory.progress` compares the latest tasks with the ones before. "Finished" is the model's own judgement, so treat it as a guide.

The model itself is not trained. Only the notes it is given get better.

## Who has priority

1. Escape twice, the Stop button, or "stop" from anyone.
2. Your mouse and keyboard: the task pauses, a held mouse button is released, and it does not resume by itself.
3. Your voice: no new action starts while you talk, for at most six seconds.
4. Approvals and blocked apps.
5. The task.
6. Watching the screen, then the robot's animation.

## Takeover and resume

1. `emergency-stop.ts` tells your input from NoDive's own. It knows where its pointer should be, also in the middle of a glide, and on Windows it counts the key presses it expects while typing.
2. `Agent` cancels the running action and the ones behind it. `TaskState` (`services/agent/task-state.ts`) notes which finished, which was cut off and which never ran.
3. `Handover` (`services/orchestration/handover.ts`) counts your clicks and keys and compares windows and screen. It keeps no typed text and leaves out blocked apps.
4. On Resume the old pictures are retired and a new one is taken once the screen is still. The model gets it with the notes from steps 2 and 3.
5. Until the model has called `review_screen`, every action is refused in code. The review sets the finished steps, who did them, and the new plan. An exact repeat of a finished typing, opening or file step is refused once.
6. `finish_task` needs evidence. It is refused in the same turn as an action, and once if the screen has changed since the model last looked. A task that ends without it is asked to check once, then reported as unconfirmed.

After a crash, `takeInterrupted` returns the request with its finished steps, and the same review applies.

## The user's limits

1. `AccessControl` (`services/safety/access.ts`) is asked at the top of `ActionExecutor.run`, which every action goes through, also the ones without a model. A tool it does not know counts as mouse and keyboard.
2. It asks once before the first action of a task, then checks the permission for that tool. The check for sensitive steps (`action-validator.ts`) comes after it and is separate.
3. `spokenAnswer` accepts whole phrases only. A spoken yes counts for the start of a task and for nothing else. A spoken no always counts.
4. `ControlWindow` is excluded from capture, listing and focusing. While NoDive clicks a spot under it, the window lets the mouse through, and typing first returns the focus to the user's window.

## Clicks

- If the chosen spot looks clearly different from the picture the model saw, nothing is clicked and it gets a new picture.
- The area is compared before and after. A click that changed nothing is reported, and a third one on the same spot is refused.
- It is not repeated automatically, because a second click can undo the first.

## Limits

- The model receives single pictures, not video. The screen watcher's frames are compared on this computer and dropped.
- Offline speech recognition is English. Other languages use the cloud setting.
- Voice focus was tuned on two synthetic voices. Two similar real voices are harder to tell apart, and Learn my voice helps.
- Events hold no spoken words, typed text or pictures, and are kept in memory only (the last 300).

## Tests

`npm test` runs the logic tests (`unit.test.ts`) and the takeover tests on a simulated desktop (`takeover.test.ts`), and the limits (`access.test.ts`). `node src/tests/e2e/run.mjs` drives the real app on a virtual Linux display with scripted model replies; `E2E_WAV` and `E2E_TALK` add recorded speech. `src/tests/e2e/windows.mjs` checks the packaged Windows app.
