/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum NodeStatus {
  PENDING = "pending",
  IN_PROGRESS = "in_progress",
  COMPLETED = "completed",
  SKIPPED = "skipped"
}

export interface PlanNode {
  id: string;
  intent: string;                  // e.g., "greet", "ask_party_size", "ask_date", "ask_time", "ask_name", "confirm", "farewell"
  prompt_template: string;         // baseline or guiding utterance
  required_slots: string[];        // slots that must be filled before this node runs
  fills_slots: string[];           // slots this node tries to elicit
  status: NodeStatus;
}

export interface PlanState {
  nodes: PlanNode[];               // list of nodes (representing the sequential plan tree)
  slots: {
    party_size: string | null;
    date: string | null;
    time: string | null;
    name: string | null;
  };
  spoken_log: {
    node_id: string;
    text_planned: string;
    words_spoken: string[];
    fully_completed: boolean;
  }[];
  current_node_id: string | null;
  conversation_history: {
    role: "user" | "model";
    text: string;
    is_interruption?: boolean;
    interruption_info?: {
      spoken_prefix: string;
      interrupted_node_id: string;
      classification: string;
    };
  }[];
}

export interface InterruptionEvent {
  detected_at_ms?: number;
  tts_was_playing: boolean;
  spoken_prefix: string;            // string of words spoken before interruption
  interrupted_node_id: string;
  total_text_planned: string;
}

export type InterruptionClass = "correction" | "clarification" | "topic_shift" | "backchannel" | "none";

export interface PlannerAction {
  action_type: "speak" | "reask" | "confirm" | "farewell" | "clarify";
  text: string;                     // text to synthesize/speak
  slot_updates: {
    party_size?: string | null;
    date?: string | null;
    time?: string | null;
    name?: string | null;
  };
  next_node_id: string | null;      // which node to activate or transition to
  skip_nodes: string[];             // nodes that can be marked completed/skipped due to proactive slot filling
  interruption_class?: InterruptionClass;
  explanation?: string;             // chain of thought for debugging
}

export interface Scenario {
  id: string;
  description: string;
  interruption: boolean;
  turns: {
    user_input: string;
    bot_speaks_planned?: string;
    interrupt_at_word_index?: number; // 0-indexed word index where user barge-in happens
  }[];
  expected_slots: {
    party_size?: string;
    date?: string;
    time?: string;
    name?: string;
  };
  expected_no_reask?: string[];     // slots that should not be re-asked
}

export interface EvalResult {
  scenario_id: string;
  description: string;
  success: boolean;
  turns_completed: number;
  turns_baseline_est: number;       // baseline estimates
  final_slots: Record<string, string | null>;
  errors: string[];
  interruption_classifications: {
    turn_index: number;
    expected: string;
    actual: string;
  }[];
}
