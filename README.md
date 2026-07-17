# BargeIn — Interruption-Aware Voice Dialogue Agent

BargeIn is a voice-driven restaurant reservation agent built to handle **barge-in**: users interrupting the assistant mid-sentence to correct a slot, ask a clarifying question, back-channel, or shift topic — without losing track of the booking flow.

Instead of the usual rigid slot-filling loop, the agent maintains an explicit **plan tree** of dialogue nodes (greet → party size → date → time → name → confirm → farewell). When a user interrupts, the spoken prefix and the interruption point are classified (`correction`, `clarification`, `topic_shift`, `backchannel`, or `none`) and a planner **re-plans** the tree in place — filling slots proactively, skipping nodes that are now redundant, and only re-asking what's actually still needed.

## Features

- **Real-time barge-in detection** via voice activity detection (VAD), with a target median re-plan latency of < 200ms.
- **Dialogue Engine Console** — speak naturally or type manual replies to simulate interruptions against a live spoken-token feed.
- **Plan Tree / State Tracker** — visualizes the sequential plan graph and slot state (party size, date, time, name) live as the conversation progresses.
- **Barge-In Simulation Sandbox** — quick presets to simulate interrupting the assistant at a precise word index (e.g. mid-ask corrections, clarifications, topic shifts).
- **Evaluation Harness** — runs 15 scripted dialogue scenarios with planned interruptions and reports task completion, slot preservation, dialogue-turn savings vs. a baseline, and barge-in latency.
- Powered by Gemini (`@google/genai`) for interruption classification and re-planning.

## Screenshots

**Dialogue engine console and plan-tree state tracker**
![Dialogue Engine Console and State Tracker](screenshots/fig-plan-tree-initial.png)

**Plan tree after proactive slot filling** — the user supplied party size, date, time, and name in one turn, so the planner marks the corresponding nodes completed/skipped and jumps straight to confirmation.
![Plan tree with proactively filled slots](screenshots/fig-plan-tree-proactive.png)

**Evaluation harness results** — task completion, slot preservation, dialogue-turn savings, and barge-in latency across the 15 scripted scenarios.
![Evaluation Harness and Metrics](screenshots/fig-eval-harness.png)

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in `.env.local` to your Gemini API key
3. Run the app:
   `npm run dev`
