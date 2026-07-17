/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from "react";
import { NodeStatus, PlanState, Scenario } from "./types";
import { PlanTreeVisualizer } from "./components/PlanTreeVisualizer";
import { SpeechConsole } from "./components/SpeechConsole";
import { SandboxPlayground } from "./components/SandboxPlayground";
import { EvalDashboard } from "./components/EvalDashboard";
import { Terminal, Calendar, User, Clock, Users, ArrowRight, BookOpen, Volume2, Sparkles } from "lucide-react";

export default function App() {
  const [planState, setPlanState] = useState<PlanState>({
    nodes: [],
    slots: { party_size: null, date: null, time: null, name: null },
    spoken_log: [],
    current_node_id: null,
    conversation_history: []
  });
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [logs, setLogs] = useState<{ timestamp: string; message: string; type: "system" | "bot" | "user" | "barge-in" }[]>([]);

  // Logger helper
  const addLog = (message: string, type: "system" | "bot" | "user" | "barge-in" = "system") => {
    const now = new Date();
    const pad = (n: number) => n.toString().padStart(2, "0");
    const timestamp = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}.${now.getMilliseconds().toString().padStart(3, "0")}`;
    setLogs(prev => [{ timestamp, message, type }, ...prev]);
  };

  // On mount, initialize booking plan and scenarios
  useEffect(() => {
    const initialize = async () => {
      addLog("Initializing conversational workspace...", "system");
      try {
        // Fetch default plan
        const initialRes = await fetch("/api/initial", { method: "POST" });
        const initialData = await initialRes.json();
        setPlanState(initialData.plan);
        addLog("Plan-Tree structure registered successfully.", "system");

        // Fetch evaluation scenarios
        const scenariosRes = await fetch("/api/scenarios");
        const scenariosData = await scenariosRes.json();
        setScenarios(scenariosData);
        addLog("Dialogue validation scenarios loaded (15 pre-scripted tests).", "system");

        // Automatically speak greeting after brief delay to allow voices to load
        setTimeout(() => {
          if ((window as any).speakText && initialData.text) {
            (window as any).speakText(initialData.text);
          }
        }, 1500);

      } catch (err: any) {
        addLog(`Initialization Error: ${err.message}`, "system");
      }
    };
    initialize();
  }, []);

  // Main controller to interact with the re-planner API
  const onSendMessage = async (
    utterance: string,
    isInterruption: boolean,
    interruptionInfo: {
      spoken_prefix: string;
      interrupted_node_id: string;
      total_text_planned: string;
    } | null
  ) => {
    // The booking is finalized once we reach farewell - any changes must happen at/before
    // confirmation, so stop accepting further input entirely past that point.
    if (planState.current_node_id === "farewell") {
      addLog("Conversation has ended. Press Reset Flow to start a new booking.", "system");
      return;
    }

    setIsProcessing(true);
    try {
      const response = await fetch("/api/replan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan: planState,
          user_utterance: utterance,
          is_interruption: isInterruption,
          interruption_info: interruptionInfo
        })
      });

      if (!response.ok) {
        throw new Error("Re-planning endpoint failed");
      }

      const data = (await response.json()) as { plan: PlanState; action: any };

      // Update local Plan-Tree state
      setPlanState(data.plan);

      // Booking finalized - close the mic and stop accepting further changes.
      if (data.plan.current_node_id === "farewell" && (window as any).stopMic) {
        (window as any).stopMic();
      }

      // Log actions
      if (isInterruption && data.action.interruption_class) {
        addLog(`Interruption type classified as: [${data.action.interruption_class.toUpperCase()}]`, "system");
      }
      if (data.action.slot_updates && Object.keys(data.action.slot_updates).length > 0) {
        const updates = Object.entries(data.action.slot_updates)
          .filter(([_, val]) => val !== null)
          .map(([key, val]) => `${key} ➔ "${val}"`)
          .join(", ");
        if (updates) {
          addLog(`Slot values extracted: ${updates}`, "system");
        }
      }
      if (data.action.skip_nodes && data.action.skip_nodes.length > 0) {
        addLog(`Nodes skipped due to proactive filling: [${data.action.skip_nodes.join(", ")}]`, "system");
      }

      // Speak the new planned response
      if ((window as any).speakText && data.action.text) {
        (window as any).speakText(data.action.text);
      }

    } catch (err: any) {
      addLog(`Re-planning Error: ${err.message}`, "system");
    } finally {
      setIsProcessing(false);
    }
  };

  // Reset the dialogue state
  const resetConversation = async () => {
    setIsProcessing(true);
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if ((window as any).stopMic) {
      (window as any).stopMic();
    }
    setLogs([]);
    addLog("Resetting dialogue state and cleaning slots...", "system");
    try {
      const response = await fetch("/api/initial", { method: "POST" });
      const data = await response.json();
      setPlanState(data.plan);
      addLog("New session initialized. Waiting for user to start...", "system");
    } catch (err: any) {
      addLog(`Reset Error: ${err.message}`, "system");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans">
      {/* Top Professional Header (Geometric Balance) */}
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 sticky top-0 z-10 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-indigo-600 rounded-sm flex items-center justify-center">
            <div className="w-4 h-4 border-2 border-white"></div>
          </div>
          <h1 className="font-sans font-bold text-slate-800 text-lg tracking-tight">BARGE<span className="text-indigo-600">IN</span></h1>
        </div>
        
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
            <span className="text-xs font-semibold text-slate-600">Active Pipeline Validated</span>
          </div>
          <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5 bg-slate-50 px-3 py-1.5 rounded border border-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600 animate-pulse" />
            <span>gemini-3.5-flash</span>
          </div>
        </div>
      </header>

      {/* Main Grid Workspace */}
      <main className="flex-1 p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 max-w-[1600px] w-full mx-auto">
        
        {/* Left Column (Dialogue Console & Simulation Controller) - 5 Cols */}
        <section className="lg:col-span-5 flex flex-col gap-8 h-full">
          {/* 1. Voice / Dialogue Console */}
          <SpeechConsole
            planState={planState}
            setPlanState={setPlanState}
            isProcessing={isProcessing}
            setIsProcessing={setIsProcessing}
            onSendMessage={onSendMessage}
            resetConversation={resetConversation}
            addLog={addLog}
          />

          {/* 2. Simulation Sandbox Playground */}
          <SandboxPlayground
            planState={planState}
            isProcessing={isProcessing}
            onSendMessage={onSendMessage}
            addLog={addLog}
          />
        </section>

        {/* Right Column (Dialogue Tracker & Metrics Dashboard) - 7 Cols */}
        <section className="lg:col-span-7 flex flex-col gap-8 h-full">
          {/* 1. SVG Plan-Tree State Tracker */}
          <PlanTreeVisualizer planState={planState} />

          {/* 2. Evaluation Harness Panel */}
          <EvalDashboard scenarios={scenarios} addLog={addLog} />
        </section>

        {/* Full-width Event logs Console - 12 Cols */}
        <section className="lg:col-span-12">
          <div className="bg-white border-2 border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-4 border-b border-slate-100 pb-3">
              <Terminal className="w-4 h-4 text-slate-500" />
              <h3 className="font-sans font-medium text-slate-950 text-sm">Live System & Conversation Logs</h3>
            </div>
            <div className="bg-slate-900 rounded-lg p-4 font-mono text-[11px] h-[160px] overflow-y-auto flex flex-col-reverse divide-y divide-slate-800/40 shadow-inner">
              {logs.length > 0 ? (
                logs.map((log, idx) => {
                  let logColor = "text-slate-400";
                  if (log.type === "bot") logColor = "text-emerald-400";
                  if (log.type === "user") logColor = "text-indigo-400";
                  if (log.type === "barge-in") logColor = "text-amber-400 font-semibold";

                  return (
                    <div key={idx} className="py-1.5 flex gap-3 leading-relaxed">
                      <span className="text-slate-600 select-none shrink-0">[{log.timestamp}]</span>
                      <span className={logColor}>{log.message}</span>
                    </div>
                  );
                })
              ) : (
                <div className="text-slate-600 italic py-2">Dialogue logs are empty. Start talking or run validation scenarios to fill...</div>
              )}
            </div>
          </div>
        </section>

      </main>
    </div>
  );
}
