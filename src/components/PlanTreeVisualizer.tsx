/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { NodeStatus, PlanState, PlanNode } from "../types";
import { CheckCircle2, Circle, AlertCircle, FastForward } from "lucide-react";

interface PlanTreeVisualizerProps {
  planState: PlanState;
}

export const PlanTreeVisualizer: React.FC<PlanTreeVisualizerProps> = ({ planState }) => {
  const getStatusStyle = (status: NodeStatus) => {
    switch (status) {
      case NodeStatus.COMPLETED:
        return {
          card: "bg-emerald-50/90 border-emerald-300 text-emerald-900 shadow-emerald-100/50",
          badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
          icon: <CheckCircle2 className="w-4 h-4 text-emerald-600" />
        };
      case NodeStatus.IN_PROGRESS:
        return {
          card: "bg-indigo-50/95 border-indigo-400 text-indigo-950 shadow-indigo-200/60 ring-2 ring-indigo-400/20 animate-pulse",
          badge: "bg-indigo-100 text-indigo-800 border-indigo-200",
          icon: <AlertCircle className="w-4 h-4 text-indigo-600" />
        };
      case NodeStatus.SKIPPED:
        return {
          card: "bg-amber-50/90 border-amber-300 text-amber-900 shadow-amber-100/50",
          badge: "bg-amber-100 text-amber-800 border-amber-200",
          icon: <FastForward className="w-4 h-4 text-amber-600" />
        };
      case NodeStatus.PENDING:
      default:
        return {
          card: "bg-slate-50/80 border-slate-200 text-slate-500 border-dashed",
          badge: "bg-slate-100 text-slate-600 border-slate-200",
          icon: <Circle className="w-4 h-4 text-slate-400" />
        };
    }
  };

  // Pre-defined visual layout coordinates for the nodes
  const coordinates: Record<string, { x: number; y: number }> = {
    greet: { x: 100, y: 50 },
    ask_party_size: { x: 320, y: 50 },
    ask_date: { x: 540, y: 50 },
    ask_time: { x: 760, y: 50 },
    ask_name: { x: 540, y: 190 },
    confirm: { x: 320, y: 190 },
    farewell: { x: 100, y: 190 }
  };

  const edges = [
    { from: "greet", to: "ask_party_size" },
    { from: "ask_party_size", to: "ask_date" },
    { from: "ask_date", to: "ask_time" },
    { from: "ask_time", to: "ask_name" },
    { from: "ask_name", to: "confirm" },
    { from: "confirm", to: "farewell" }
  ];

  return (
    <div id="plan-tree-visualizer" className="bg-white border-2 border-slate-200 rounded-xl p-6 shadow-sm overflow-hidden relative">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h3 className="font-sans font-medium text-slate-900 text-base">State Tracker</h3>
          <p className="text-slate-500 text-xs">Visualizing sequential dialogue sub-goals and skipped/completed statuses</p>
        </div>
        <div className="flex gap-3 text-xs">
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-emerald-500"></span> Completed</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-indigo-500"></span> Active</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-amber-500"></span> Skipped</span>
          <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded bg-slate-300"></span> Pending</span>
        </div>
      </div>

      <div className="relative w-full h-[320px] bg-slate-50/50 border border-slate-100 rounded-xl overflow-x-auto overflow-y-hidden p-4">
        {/* SVG Drawing connections */}
        <svg className="absolute inset-0 w-[900px] h-[300px] pointer-events-none" style={{ minWidth: "900px" }}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#cbd5e1" />
            </marker>
            <marker id="arrow-active" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#4f46e5" />
            </marker>
          </defs>

          {edges.map((edge, idx) => {
            const start = coordinates[edge.from];
            const end = coordinates[edge.to];
            const nodeFrom = planState.nodes.find(n => n.id === edge.from);
            const nodeTo = planState.nodes.find(n => n.id === edge.to);

            const isPathActive =
              (nodeFrom?.status === NodeStatus.COMPLETED || nodeFrom?.status === NodeStatus.SKIPPED) &&
              (nodeTo?.status === NodeStatus.IN_PROGRESS || nodeTo?.status === NodeStatus.COMPLETED || nodeTo?.status === NodeStatus.SKIPPED);

            const strokeColor = isPathActive ? "#4f46e5" : "#cbd5e1";
            const strokeWidth = isPathActive ? "2.5" : "1.5";
            const markerId = isPathActive ? "url(#arrow-active)" : "url(#arrow)";

            // Draw clean curved connection lines
            let d = "";
            if (start.y === end.y) {
              d = `M ${start.x + 130} ${start.y + 40} L ${end.x - 10} ${end.y + 40}`;
            } else {
              // Diagonal/Curved turn
              const midX = (start.x + end.x) / 2;
              d = `M ${start.x + 60} ${start.y + 40} C ${start.x + 60} ${end.y + 40}, ${end.x + 60} ${start.y + 40}, ${end.x + 60} ${end.y}`;
            }

            return (
              <path
                key={idx}
                d={d}
                fill="none"
                stroke={strokeColor}
                strokeWidth={strokeWidth}
                strokeDasharray={isPathActive && nodeTo?.status === NodeStatus.IN_PROGRESS ? "5,5" : undefined}
                className={isPathActive && nodeTo?.status === NodeStatus.IN_PROGRESS ? "animate-[dash_1s_linear_infinite]" : undefined}
                markerEnd={start.y === end.y ? markerId : undefined}
              />
            );
          })}
        </svg>

        {/* Floating node elements */}
        <div className="absolute inset-0 w-[900px] h-[300px]" style={{ minWidth: "900px" }}>
          {planState.nodes.map(node => {
            const coord = coordinates[node.id];
            if (!coord) return null;
            const style = getStatusStyle(node.status);

            // Get relevant slot value if any
            let slotVal: string | null = null;
            if (node.fills_slots.length > 0) {
              const slotKey = node.fills_slots[0] as keyof typeof planState.slots;
              slotVal = planState.slots[slotKey];
            }

            return (
              <div
                key={node.id}
                className={`absolute w-[160px] p-3 border rounded-xl transition-all duration-300 font-sans ${style.card}`}
                style={{ left: `${coord.x}px`, top: `${coord.y}px`, height: "82px" }}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium text-xs truncate capitalize">
                    {node.id === "farewell" ? "End" : node.id.replace("ask_", "").replace("_", " ")}
                  </span>
                  {style.icon}
                </div>
                <div className="text-[10px] text-slate-500 leading-tight truncate">
                  {node.fills_slots.length > 0 ? `elicits: ${node.fills_slots.join(", ")}` : "control flow"}
                </div>
                {slotVal ? (
                  <div className="mt-1.5 text-[10px] px-1.5 py-0.5 bg-white/80 border border-slate-200/50 rounded font-mono text-slate-800 truncate">
                    val: <span className="font-semibold text-indigo-600">{slotVal}</span>
                  </div>
                ) : (
                  <div className="mt-1.5 text-[9px] text-slate-400 italic">
                    {node.status === NodeStatus.SKIPPED ? "skipped" : "unfilled"}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Slots Table Display */}
      <div className="mt-6 grid grid-cols-4 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-100">
        <div className="flex flex-col">
          <span className="text-[10px] font-mono text-slate-400">PARTY SIZE</span>
          <span className="font-sans text-sm font-semibold text-slate-800">
            {planState.slots.party_size || <span className="text-slate-300 font-normal italic">empty</span>}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] font-mono text-slate-400">DATE / DAY</span>
          <span className="font-sans text-sm font-semibold text-slate-800">
            {planState.slots.date || <span className="text-slate-300 font-normal italic">empty</span>}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] font-mono text-slate-400">TIME SLOT</span>
          <span className="font-sans text-sm font-semibold text-slate-800">
            {planState.slots.time || <span className="text-slate-300 font-normal italic">empty</span>}
          </span>
        </div>
        <div className="flex flex-col">
          <span className="text-[10px] font-mono text-slate-400">CLIENT NAME</span>
          <span className="font-sans text-sm font-semibold text-slate-800">
            {planState.slots.name || <span className="text-slate-300 font-normal italic">empty</span>}
          </span>
        </div>
      </div>
    </div>
  );
};
