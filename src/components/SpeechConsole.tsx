/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { PlanState, InterruptionEvent, PlannerAction } from "../types";
import { Mic, MicOff, Volume2, VolumeX, AlertTriangle, Send, Sparkles, RefreshCw, Layers } from "lucide-react";

// ASR false-trigger guards: without these, the mic can pick up the bot's own TTS
// output (especially without headphones) or ambient noise/silence hallucinations from
// continuous recognition, and treat that as real user speech - causing a self-sustaining
// speak -> "barge-in"/turn -> re-speak loop with no actual user input involved.
const BARGE_IN_GRACE_MS = 600; // ignore ASR results in the first moments of TTS (playback/mic startup lag)
const POST_SPEECH_ECHO_MS = 800; // keep echo-checking briefly after TTS "ends" (audio tail can bleed past onend)
const ASR_MIN_WORDS = 2; // ignore single-word blips, usually noise or ASR artifacts
const ASR_MIN_CONFIDENCE = 0.55; // ignore low-confidence guesses from the recognizer
const ECHO_OVERLAP_THRESHOLD = 0.65; // fraction of the recognized utterance's words that must

// Fuzzy echo detector: exact substring matching breaks the moment ASR mishears a single word
// (e.g. bot says "date", mic/ASR picks it up as "day"), which is extremely common when
// recognizing a TTS voice through an open mic. Word-overlap tolerates that kind of noise.
const computeWordOverlapRatio = (utterance: string, referenceText: string): number => {
  const utteranceWords = utterance.toLowerCase().split(/\s+/).filter(Boolean);
  const referenceWords = new Set(referenceText.toLowerCase().split(/\s+/).filter(Boolean));
  if (utteranceWords.length === 0) return 0;
  const matched = utteranceWords.filter(w => referenceWords.has(w)).length;
  return matched / utteranceWords.length;
};

interface SpeechConsoleProps {
  planState: PlanState;
  setPlanState: React.Dispatch<React.SetStateAction<PlanState>>;
  isProcessing: boolean;
  setIsProcessing: React.Dispatch<React.SetStateAction<boolean>>;
  onSendMessage: (utterance: string, isInterruption: boolean, interruptionInfo: any) => Promise<void>;
  resetConversation: () => Promise<void>;
  addLog: (message: string, type?: "system" | "bot" | "user" | "barge-in") => void;
}

export const SpeechConsole: React.FC<SpeechConsoleProps> = ({
  planState,
  setPlanState,
  isProcessing,
  setIsProcessing,
  onSendMessage,
  resetConversation,
  addLog,
}) => {
  const [micActive, setMicActive] = useState<boolean>(false);
  const [speechSupported, setSpeechSupported] = useState<boolean>(false);
  const [recognition, setRecognition] = useState<any>(null);
  const sessionEnded = planState.current_node_id === "farewell";
  const [currentBargeIn, setCurrentBargeIn] = useState<{
    nodeId: string;
    totalText: string;
    spokenPrefix: string;
  } | null>(null);

  // Spoken Token Tap Tracking
  const [activeWords, setActiveWords] = useState<string[]>([]);
  const [highlightIndex, setHighlightIndex] = useState<number>(-1);
  const [manualInput, setManualInput] = useState<string>("");

  const isSpeakingRef = useRef<boolean>(false);
  const wordsRef = useRef<string[]>([]);
  const currentWordsSpokenRef = useRef<string[]>([]);
  const currentNodeIdRef = useRef<string | null>(null);
  const plannedTextRef = useRef<string>("");
  const speechStartedAtRef = useRef<number>(0);
  const speechEndedAtRef = useRef<number>(0);
  const lastSpokenTextRef = useRef<string>(""); // the exact text last sent to TTS, for echo comparison
  const sessionEndedRef = useRef<boolean>(false); // kept in sync with sessionEnded for use inside stable callbacks

  // Booking finalized - force the mic off and keep it off for the rest of this session.
  useEffect(() => {
    sessionEndedRef.current = sessionEnded;
    if (sessionEnded && recognition && micActive) {
      recognition.stop();
    }
  }, [sessionEnded, recognition, micActive]);

  // Check for Web Speech API Support
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition && window.speechSynthesis) {
      setSpeechSupported(true);
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = false;
      rec.lang = "en-US";
      setRecognition(rec);
    } else {
      addLog("Web Speech API is not fully supported in this browser. Running in manual/simulation mode.", "system");
    }
  }, []);

  // Sync refs to prevent stale closures in speech callbacks
  useEffect(() => {
    currentNodeIdRef.current = planState.current_node_id;
    if (planState.current_node_id) {
      const activeNode = planState.nodes.find(n => n.id === planState.current_node_id);
      plannedTextRef.current = activeNode?.prompt_template || "";
    }
  }, [planState]);

  // Hook Speech Recognition Events
  useEffect(() => {
    if (!recognition) return;

    recognition.onstart = () => {
      setMicActive(true);
      addLog("Microphone is now active and listening.", "system");
    };

    recognition.onend = () => {
      setMicActive(false);
      addLog("Microphone deactivated.", "system");
    };

    recognition.onerror = (e: any) => {
      if (e.error !== "no-speech") {
        addLog(`Speech Recognition Error: ${e.error}`, "system");
        setMicActive(false);
      }
    };

    recognition.onresult = async (event: any) => {
      if (sessionEndedRef.current) return;

      const lastResultIndex = event.results.length - 1;
      const result = event.results[lastResultIndex][0];
      const utterance = result.transcript.trim();
      const confidence = typeof result.confidence === "number" ? result.confidence : 1;
      if (!utterance) return;

      const wordCount = utterance.split(/\s+/).filter(Boolean).length;

      // Applies at all times (not just while the bot is speaking): continuous recognition
      // can hallucinate short fragments from silence/background noise, and without a floor
      // here that alone is enough to kick off a new (unwanted) conversation turn.
      if (wordCount < ASR_MIN_WORDS || confidence < ASR_MIN_CONFIDENCE) {
        addLog(`Ignored low-confidence/short ASR result: "${utterance}"`, "system");
        return;
      }

      const wasBotSpeaking = isSpeakingRef.current;
      const msSinceSpeechEnded = Date.now() - speechEndedAtRef.current;
      const isLikelyEcho = computeWordOverlapRatio(utterance, lastSpokenTextRef.current) >= ECHO_OVERLAP_THRESHOLD;

      if (wasBotSpeaking) {
        const elapsedSinceSpeechStart = Date.now() - speechStartedAtRef.current;

        // Guard against false barge-ins: the mic picking up the bot's own TTS output
        // (very common without headphones) otherwise causes a speak -> interrupt -> re-speak loop.
        if (elapsedSinceSpeechStart < BARGE_IN_GRACE_MS || isLikelyEcho) {
          addLog(`Ignored likely echo during bot speech: "${utterance}"`, "system");
          return;
        }
      } else if (msSinceSpeechEnded < POST_SPEECH_ECHO_MS && isLikelyEcho) {
        // TTS audio can keep playing briefly after "onend" fires (buffering), so the mic
        // can still catch the tail of the bot's own voice right after it "stops" speaking.
        addLog(`Ignored likely trailing echo after bot speech: "${utterance}"`, "system");
        return;
      }

      addLog(`USER (ASR): "${utterance}"`, "user");

      let interruptionPayload = null;

      if (wasBotSpeaking) {
        // Halt speech synthesis instantly
        window.speechSynthesis.cancel();
        isSpeakingRef.current = false;

        const prefixWords = currentWordsSpokenRef.current.join(" ");
        interruptionPayload = {
          spoken_prefix: prefixWords || "Hello",
          interrupted_node_id: currentNodeIdRef.current || "greet",
          total_text_planned: plannedTextRef.current
        };

        addLog(`BARGE-IN DETECTED mid-utterance of node "${currentNodeIdRef.current}"!`, "barge-in");
        addLog(`Spoken prefix captured: "${prefixWords || "..."}"`, "barge-in");
        addLog("Triggering Gemini-powered Plan-Tree Re-planning...", "system");
      }

      await onSendMessage(utterance, wasBotSpeaking, interruptionPayload);
    };

    return () => {
      recognition.onstart = null;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
    };
  }, [recognition, onSendMessage]);

  // Handle speaking phrases aloud
  const speakText = (text: string) => {
    if (!window.speechSynthesis) return;

    // Stop any active speech before starting
    window.speechSynthesis.cancel();

    lastSpokenTextRef.current = text;

    // Prepare Spoken Token Tap Tracker
    const words = text.split(/\s+/);
    wordsRef.current = words;
    currentWordsSpokenRef.current = [];
    setActiveWords(words);
    setHighlightIndex(-1);

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 1;
    utterance.pitch = 1;

    // Prefer higher-quality voices across platforms (Chrome's "Google" voices and
    // Edge/Safari "Natural"/"Premium"/"Enhanced" voices sound far less robotic than
    // whatever ends up first in the list, e.g. eSpeak-style default voices).
    const voices = window.speechSynthesis.getVoices();
    const qualityPatterns = [/Google/i, /Natural/i, /Premium/i, /Enhanced/i, /Samantha/i];
    let naturalVoice: SpeechSynthesisVoice | undefined;
    for (const pattern of qualityPatterns) {
      naturalVoice = voices.find(v => v.lang.includes("en-US") && pattern.test(v.name));
      if (naturalVoice) break;
    }
    naturalVoice = naturalVoice || voices.find(v => v.lang.includes("en-US")) || voices[0];
    if (naturalVoice) utterance.voice = naturalVoice;

    utterance.onstart = () => {
      isSpeakingRef.current = true;
      speechStartedAtRef.current = Date.now();
      addLog(`BOT (TTS): "${text}"`, "bot");
    };

    // Spoken Token Tap Core: Hook into word boundaries
    utterance.onboundary = (event: any) => {
      if (event.name === "word") {
        const charIndex = event.charIndex;
        // Slice words up to current speaking index
        const spokenPart = text.substring(0, charIndex + 2);
        const spokenWords = spokenPart.trim().split(/\s+/).filter(Boolean);
        currentWordsSpokenRef.current = spokenWords;
        setHighlightIndex(spokenWords.length - 1);
      }
    };

    utterance.onend = () => {
      isSpeakingRef.current = false;
      speechEndedAtRef.current = Date.now();
      setHighlightIndex(words.length); // fully highlighted
    };

    utterance.onerror = () => {
      isSpeakingRef.current = false;
      speechEndedAtRef.current = Date.now();
    };

    window.speechSynthesis.speak(utterance);
  };

  const toggleMic = () => {
    if (!recognition || sessionEnded) return;
    if (micActive) {
      recognition.stop();
    } else {
      recognition.start();
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim() || sessionEnded) return;

    const utterance = manualInput.trim();
    setManualInput("");
    addLog(`USER (Text): "${utterance}"`, "user");

    const wasBotSpeaking = isSpeakingRef.current;
    let interruptionPayload = null;

    if (wasBotSpeaking) {
      window.speechSynthesis.cancel();
      isSpeakingRef.current = false;

      const prefixWords = currentWordsSpokenRef.current.join(" ");
      interruptionPayload = {
        spoken_prefix: prefixWords || "Hello",
        interrupted_node_id: currentNodeIdRef.current || "greet",
        total_text_planned: plannedTextRef.current
      };

      addLog(`SIMULATED BARGE-IN mid-utterance of node "${currentNodeIdRef.current}"!`, "barge-in");
      addLog(`Spoken prefix captured: "${prefixWords || "..."}"`, "barge-in");
    }

    await onSendMessage(utterance, wasBotSpeaking, interruptionPayload);
  };

  // Helper trigger to speak the current node's template
  const replayPrompt = () => {
    if (plannedTextRef.current) {
      speakText(plannedTextRef.current);
    }
  };

  // Expose speakText through global reference if needed
  useEffect(() => {
    (window as any).speakText = speakText;
  }, []);

  // Expose a way to force the mic off (e.g. on reset) from outside this component
  useEffect(() => {
    (window as any).stopMic = () => {
      if (recognition) {
        try {
          recognition.stop();
        } catch {
          // recognition may not currently be active; safe to ignore
        }
      }
    };
  }, [recognition]);

  return (
    <div className="bg-white border-2 border-slate-200 rounded-xl p-6 shadow-sm flex flex-col h-full justify-between min-h-[380px]">
      <div>
        <div className="flex justify-between items-center mb-5">
          <div>
            <h3 className="font-sans font-medium text-slate-900 text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              Dialogue Engine Console
            </h3>
            <p className="text-slate-500 text-xs">Speak naturally or use manual textbox to simulate interruptions</p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={replayPrompt}
              className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors"
              title="Repeat current bot prompt"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Persistent headphones reminder - without them the mic can pick up the bot's
            own TTS output and trigger false interruptions/loops. */}
        <div className="mb-4 flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span><strong>Please wear headphones before use.</strong> Without them, the mic can pick up the assistant's own voice and cause false interruptions.</span>
        </div>

        {sessionEnded && (
          <div className="mb-4 flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800">
            <span>✅ <strong>Booking confirmed — conversation ended.</strong> Mic and input are locked. Press "Reset Flow" to start a new booking.</span>
          </div>
        )}

        {/* Dynamic Spoken Token Tap Board */}
        <div className="bg-slate-950 text-slate-100 rounded-xl p-4 font-mono text-sm leading-relaxed min-h-[100px] flex flex-col justify-between border border-slate-900 shadow-inner">
          <div className="text-[10px] text-indigo-400 font-bold tracking-wider mb-2 flex items-center justify-between">
            <span>SPOKEN-TOKEN TAP FEED</span>
            {isSpeakingRef.current && (
              <span className="flex h-2 w-2 relative">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
            )}
          </div>
          {activeWords.length > 0 ? (
            <div className="flex flex-wrap gap-x-1.5 gap-y-1">
              {activeWords.map((word, idx) => {
                const isHighlight = idx <= highlightIndex;
                const isCurrent = idx === highlightIndex;
                return (
                  <span
                    key={idx}
                    className={`transition-colors duration-200 px-0.5 rounded ${
                      isCurrent
                        ? "bg-indigo-600 text-white font-semibold animate-pulse"
                        : isHighlight
                        ? "text-slate-300 font-medium"
                        : "text-slate-700"
                    }`}
                  >
                    {word}
                  </span>
                );
              })}
            </div>
          ) : (
            <div className="text-slate-600 italic text-xs">Waiting for voice output sequence...</div>
          )}
          <div className="mt-3 pt-2 border-t border-slate-900/60 flex justify-between items-center text-[10px] text-slate-500">
            <span>ACTIVE NODE: <span className="text-slate-400 font-semibold">{planState.current_node_id || "none"}</span></span>
            <span>SPOKEN WORDS: <span className="text-slate-400 font-semibold">{highlightIndex + 1}/{activeWords.length}</span></span>
          </div>
        </div>

        {/* Real-Time Mic Level / Waveform */}
        {micActive && (
          <div className="mt-4 flex items-center justify-center gap-1 h-8 bg-indigo-50 border border-indigo-100 rounded-lg animate-pulse">
            <span className="w-1.5 h-3 bg-indigo-500 rounded-full animate-[bounce_0.6s_infinite]"></span>
            <span className="w-1.5 h-4 bg-indigo-600 rounded-full animate-[bounce_0.6s_0.1s_infinite]"></span>
            <span className="w-1.5 h-5 bg-indigo-500 rounded-full animate-[bounce_0.6s_0.2s_infinite]"></span>
            <span className="w-1.5 h-4 bg-indigo-600 rounded-full animate-[bounce_0.6s_0.3s_infinite]"></span>
            <span className="w-1.5 h-3 bg-indigo-500 rounded-full animate-[bounce_0.6s_0.4s_infinite]"></span>
            <span className="ml-2 text-xs font-medium text-indigo-700">Listening for user speech...</span>
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-col gap-4">
        {/* Interactive Controls */}
        <div className="flex gap-3">
          {speechSupported ? (
            <button
              onClick={toggleMic}
              disabled={isProcessing || sessionEnded}
              className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-medium font-sans transition-all shadow-sm ${
                micActive
                  ? "bg-red-600 hover:bg-red-700 text-white animate-pulse"
                  : "bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-55"
              }`}
            >
              {micActive ? (
                <>
                  <MicOff className="w-5 h-5" />
                  Mute Mic
                </>
              ) : (
                <>
                  <Mic className="w-5 h-5 animate-pulse" />
                  Start Listening
                </>
              )}
            </button>
          ) : (
            <div className="flex-1 flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Mic inputs disabled (Web Speech API requires HTTPS/Localhost and active frame permissions). Use text box below instead.</span>
            </div>
          )}

          <button
            onClick={resetConversation}
            disabled={isProcessing}
            className="px-4 py-3 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl font-medium font-sans text-sm transition-colors disabled:opacity-50"
          >
            Reset Flow
          </button>
        </div>

        {/* Text Input Simulation fallback */}
        <form onSubmit={handleManualSubmit} className="flex gap-2 relative">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            disabled={isProcessing || sessionEnded}
            placeholder={
              sessionEnded
                ? "Conversation ended. Press Reset Flow to start a new booking."
                : isSpeakingRef.current
                ? "Barge-in! Type and press send while bot is speaking..."
                : "Type user reply..."
            }
            className={`flex-1 pr-10 pl-4 py-2.5 border rounded-xl text-sm font-sans focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 transition-all ${
              isSpeakingRef.current
                ? "bg-amber-50/50 border-amber-300 placeholder-amber-600/70"
                : "bg-slate-50 border-slate-200"
            }`}
          />
          <button
            type="submit"
            disabled={isProcessing || !manualInput.trim() || sessionEnded}
            className="absolute right-2 top-2 p-1.5 bg-indigo-600 hover:bg-indigo-700 text-white disabled:bg-slate-200 disabled:text-slate-400 rounded-lg transition-colors"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
