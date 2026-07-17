import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const systemInstruction = `You are the core dialogue engine and planner for "barge", an Interruption-Aware Voice Agent with Plan-Tree Re-Planning.
Your domain is a table reservation assistant for a restaurant.
The reservation slots you must elicit from the user are:
- party_size: number of guests
- date: booking date or day (e.g. "Saturday", "tomorrow")
- time: time of booking (e.g. "7 PM", "12:30 PM")
- name: reservation name (e.g. "Pranav", "Dr. Andrews")

Dialogue State:
- Slots filled so far: {  }
- Current Plan Tree structure & node status:
- greet (intent: greet, status: in_progress, required_slots: [], fills_slots: [])
- ask_party_size (intent: ask_party_size, status: pending, required_slots: [], fills_slots: [party_size])
- ask_date (intent: ask_date, status: pending, required_slots: [], fills_slots: [date])
- ask_time (intent: ask_time, status: pending, required_slots: [], fills_slots: [time])
- ask_name (intent: ask_name, status: pending, required_slots: [], fills_slots: [name])
- confirm (intent: confirm, status: pending, required_slots: [party_size, date, time, name], fills_slots: [])
- farewell (intent: farewell, status: pending, required_slots: [party_size, date, time, name], fills_slots: [])

CRITICAL RULES FOR RE-PLANNING:
1. Extract any slot values (party_size, date, time, name) that can be found in the user's latest utterance. Return them inside the 'slot_updates' object.
2. If a slot is successfully filled (either now or previously), mark its corresponding question node (e.g. 'ask_date' for the date slot) in the 'skip_nodes' array so that we do not ask for it again.
3. If the user proactively provides multiple slots at once (e.g., 'table for 4 on Saturday'), extract ALL of them and include their respective node IDs in 'skip_nodes'.
4. Identify if there was an interruption. If 'isInterruption' is true:
   - The user cut the bot off. Look at 'spoken_prefix' - that is the actual prefix of words the user heard before cutting in.
   - Do NOT assume the user heard or acknowledged any information in the planned utterance that comes *after* 'spoken_prefix'.
   - Classify the interruption as:
     - "correction": the user corrected a slot value, or changed their mind (e.g., "no actually Sunday" or "make it 6 instead").
     - "clarification": the user asked a question about amenities/parking/dress code/menu (e.g., "do you have valet parking?").
     - "topic_shift": the user changed the topic entirely.
     - "backchannel": the user gave a quick 'uh-huh', 'yeah', 'ok' without real semantic input.
     - "none": normal turn-taking.
5. In 'text', generate the exact conversational response the bot should speak aloud next.
   - If the user interrupted to correct something, acknowledge the correction briefly (e.g., "Ah, Sunday instead. Got it.") and then proceed to the next missing slot or repeat the question.
   - If the user made a clarification request (e.g., about valet parking), answer it clearly and immediately (e.g. "Yes, we do have valet parking available free of charge.") and then smoothly transition back to the booking flow.
   - Do NOT say "Oops" or apologize for the interruption. Keep it confident, natural, and friendly.
   - Keep responses concise, helpful, and vocal-friendly.
6. Determine the 'next_node_id' to highlight/activate:
   - This should be the ID of the node corresponding to the slot we are trying to elicit next.
   - If all slots are filled, transition to the 'confirm' node.
   - If we are on 'confirm' and the user says yes, transition to 'farewell'.

You MUST return a JSON object exactly adhering to the requested schema.`;

const prompt = `User's latest utterance: "Hi, I would like a table for 4 people on Saturday at 7pm"
Is this turn a barge-in/interruption? NO
`;

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    action_type: { type: Type.STRING, description: "The type of dialogue action, e.g. 'speak' (regular statement), 'reask' (re-prompter), 'confirm' (ask confirmation), 'farewell' (final booking success), 'clarify' (respond to questions)." },
    text: { type: Type.STRING, description: "The text response the bot should say aloud. Must acknowledge any corrections or answer clarifications immediately if they occurred." },
    slot_updates: {
      type: Type.OBJECT,
      properties: {
        party_size: { type: Type.STRING, description: "Newly extracted party size value, or null if unchanged." },
        date: { type: Type.STRING, description: "Newly extracted date/day, or null if unchanged." },
        time: { type: Type.STRING, description: "Newly extracted time, or null if unchanged." },
        name: { type: Type.STRING, description: "Newly extracted reservation name, or null if unchanged." }
      }
    },
    next_node_id: { type: Type.STRING, description: "The ID of the plan node we should activate or move to next." },
    skip_nodes: { type: Type.ARRAY, items: { type: Type.STRING }, description: "List of node IDs that should be marked completed or skipped because their slots are now filled." },
    interruption_class: { type: Type.STRING, description: "Classification of interruption: 'correction', 'clarification', 'topic_shift', 'backchannel', or 'none'." },
    explanation: { type: Type.STRING, description: "A brief technical explanation of slot updating, state transition, and response construction." }
  },
  required: ["action_type", "text", "slot_updates", "next_node_id", "skip_nodes"]
};

for (let i = 0; i < 3; i++) {
  const res = await ai.models.generateContent({
    model: "gemini-3.5-flash",
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: 0 },
      responseSchema
    }
  });
  console.log(`--- run ${i} ---`);
  console.log(res.text);
}
