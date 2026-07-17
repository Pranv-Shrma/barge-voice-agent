/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { PlanState, PlannerAction, NodeStatus } from "../types";
import { Play, Sparkles, Sliders, Info, FastForward, Check } from "lucide-react";

interface SandboxPlaygroundProps {
  planState: PlanState;
  isProcessing: boolean;
  onSendMessage: (utterance: string, isInterruption: boolean, interruptionInfo: any) => Promise<void>;
  addLog: (message: string, type?: "system" | "bot" | "user" | "barge-in") => void;
}

export const SandboxPlayground: React.FC<SandboxPlaygroundProps> = ({
  planState,
  isProcessing,
  onSendMessage,
  addLog
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string>("ask_date");
  const [simulateInterruption, setSimulateInterruption] = useState<boolean>(true);
  const [interruptionWordIndex, setInterruptionWordIndex] = useState<number>(4);
  const [userInput, setUserInput] = useState<string>("Actually make it Sunday, Sunday is much better.");

  // Presets of cool scenarios to test
  const presets = [
    {
      label: "Correct booking day mid-ask",
      nodeId: "ask_date",
      interruption: true,
      wordIndex: 4,
      input: "Actually make it Sunday, Sunday is much better.",
      desc: "Simulate interrupting after the bot says 'What date or day...'"
    },
    {
      label: "Correct party size mid-ask",
      nodeId: "ask_party_size",
      interruption: true,
      wordIndex: 2,
      input: "Wait, actually, we are six people.",
      desc: "Simulate interrupting after 'For how...'"
    },
    {
      label: "Ask about Valet Parking (Clarification)",
      nodeId: "ask_name",
      interruption: true,
      wordIndex: 3,
      input: "Before that, do you guys have valet parking?",
      desc: "Simulate interrupting after 'Could you please...'"
    },
    {
      label: "Simulate spelling correction during confirmation",
      nodeId: "confirm",
      interruption: true,
      wordIndex: 11,
      input: "Actually, the name is JON without the H.",
      desc: "Simulate interrupting during the summary confirmation phrase"
    }
  ];

  const applyPreset = (preset: typeof presets[0]) => {
    setSelectedNodeId(preset.nodeId);
    setSimulateInterruption(preset.interruption);
    setInterruptionWordIndex(preset.wordIndex);
    setUserInput(preset.input);
  };

  const executeSimulation = async () => {
    if (isProcessing) return;

    const targetNode = planState.nodes.find(n => n.id === selectedNodeId);
    const textPlanned = targetNode?.prompt_template || "What date would you like?";
    const words = textPlanned.split(/\s+/);

    let interruptionPayload = null;
    if (simulateInterruption) {
      const idx = Math.min(interruptionWordIndex, words.length);
      const spokenPrefix = words.slice(0, idx).join(" ");

      interruptionPayload = {
        spoken_prefix: spokenPrefix,
        interrupted_node_id: selectedNodeId,
        total_text_planned: textPlanned
      };

      addLog(`[Sandbox] Simulating barge-in at word index ${idx} of node "${selectedNodeId}"`, "system");
      addLog(`[Sandbox] Planned Bot speech: "${textPlanned}"`, "bot");
      addLog(`[Sandbox] Words spoken before cutoff: "${spokenPrefix}"`, "barge-in");
    } else {
      addLog(`[Sandbox] Simulating normal turn-taking for node "${selectedNodeId}"`, "system");
      addLog(`[Sandbox] Full Bot speech completed: "${textPlanned}"`, "bot");
    }

    addLog(`[Sandbox] User cuts in saying: "${userInput}"`, "user");

    // Temporarily sync planState current_node_id to make sure backend handles it under this node context
    const adjustedPlan = { ...planState, current_node_id: selectedNodeId };
    
    // Set the target node status to IN_PROGRESS so the re-planner treats it as the active item
    adjustedPlan.nodes = adjustedPlan.nodes.map(n => {
      if (n.id === selectedNodeId) {
        return { ...n, status: NodeStatus.IN_PROGRESS };
      }
      return n;
    });

    // Execute through standard pipeline
    await onSendMessage(userInput, simulateInterruption, interruptionPayload);
  };

  const getPlannedText = () => {
    const node = planState.nodes.find(n => n.id === selectedNodeId);
    return node?.prompt_template || "";
  };

  const getSpokenWords = () => {
    const text = getPlannedText();
    const words = text.split(/\s+/);
    const index = Math.min(interruptionWordIndex, words.length);
    return words.slice(0, index).join(" ");
  };

  return (
    <div className="bg-white border-2 border-slate-200 rounded-xl p-6 shadow-sm">
      <div className="mb-6">
        <h3 className="font-sans font-medium text-slate-900 text-base flex items-center gap-2">
          <Sliders className="w-4 h-4 text-indigo-600" />
          Barge-In Simulation Sandbox
        </h3>
        <p className="text-slate-500 text-xs">Configure precise interruption locations and observe re-planning behaviors</p>
      </div>

      {/* Preset Quick Actions */}
      <div className="mb-6">
        <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">QUICK SANDBOX PRESETS</label>
        <div className="grid grid-cols-2 gap-3">
          {presets.map((p, idx) => (
            <button
              key={idx}
              onClick={() => applyPreset(p)}
              className="text-left p-3 border-2 border-slate-100 hover:border-indigo-300 hover:bg-slate-50/50 rounded-lg transition-all"
            >
              <div className="font-sans font-semibold text-slate-800 text-xs truncate">{p.label}</div>
              <div className="text-[10px] text-slate-400 truncate mt-0.5">{p.desc}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4">
        {/* Node Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">Target Dialogue Node</label>
          <select
            value={selectedNodeId}
            onChange={(e) => setSelectedNodeId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
          >
            {planState.nodes.map(n => (
              <option key={n.id} value={n.id}>
                {n.id.replace("ask_", "").replace("_", " ").toUpperCase()} (elicits: {n.fills_slots.join(", ") || "none"})
              </option>
            ))}
          </select>
        </div>

        {/* Interruption configuration */}
        <div className="border border-slate-150 p-4 rounded-lg bg-slate-50/50">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-medium text-slate-700 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-slate-400" />
              Barge-In Controller
            </span>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={simulateInterruption}
                onChange={(e) => setSimulateInterruption(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600"></div>
              <span className="ml-2 text-xs text-slate-600">Simulate Barge-In</span>
            </label>
          </div>

          {simulateInterruption && (
            <div className="space-y-3 animate-fadeIn">
              <div>
                <div className="flex justify-between text-xs text-slate-500 mb-1">
                  <span>Cut bot off at word index:</span>
                  <span className="font-semibold text-indigo-600">{interruptionWordIndex}</span>
                </div>
                <input
                  type="range"
                  min="1"
                  max={Math.max(1, getPlannedText().split(/\s+/).length)}
                  value={interruptionWordIndex}
                  onChange={(e) => setInterruptionWordIndex(parseInt(e.target.value))}
                  className="w-full accent-indigo-600 h-1 bg-slate-200 rounded-lg cursor-pointer"
                />
              </div>

              {/* Spoken output slice */}
              <div className="bg-slate-900 border border-slate-800 p-3 rounded-lg font-mono text-[11px] text-slate-400">
                <span className="text-[9px] block text-indigo-400 mb-1 font-semibold tracking-wider">WHAT THE USER HEARS BEFORE INTERRUPTING:</span>
                <span className="text-slate-100 font-semibold">"{getSpokenWords()}"</span>
                <span className="text-slate-500">{" "}{getPlannedText().split(/\s+/).slice(interruptionWordIndex).join(" ")}</span>
              </div>
            </div>
          )}
        </div>

        {/* User reply input */}
        <div>
          <label className="block text-xs font-semibold text-slate-500 mb-1">User Barge-In Utterance</label>
          <input
            type="text"
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600"
            placeholder="Type what the user says here..."
          />
        </div>

        {/* Action Button */}
        <button
          onClick={executeSimulation}
          disabled={isProcessing || !userInput.trim()}
          className="w-full bg-slate-900 hover:bg-slate-800 text-white rounded-lg py-2.5 font-semibold text-sm flex items-center justify-center gap-2 transition-all shadow-sm"
        >
          <Play className="w-4 h-4 fill-white text-white" />
          Inject Barge-In Trigger
        </button>
      </div>
    </div>
  );
};
