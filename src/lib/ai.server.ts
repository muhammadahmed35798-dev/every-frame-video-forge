import { streamResponse, transcribeAudioStream } from "@lovable.dev/ai-gateway";
import type { TranscriptLine } from "./clip-selection";

/** Transcribes one audio chunk; returns lines with timestamps shifted to the original video time. */
export async function transcribeChunk(file: Blob, offsetSec: number, chunkEnd: number): Promise<TranscriptLine[]> {
  const stream = await transcribeAudioStream({ model: "google/gemini-3.5-transcribe", file });
  const lines: TranscriptLine[] = [];
  let fullText = "";
  for await (const ev of stream) {
    if ("type" in ev && ev.type === "transcript.text.segment") {
      lines.push({ start: offsetSec + ev.start, end: offsetSec + ev.end, text: ev.text.trim() });
    } else if ("type" in ev && ev.type === "transcript.text.delta") {
      fullText += ev.delta;
    }
  }
  if (lines.length === 0 && fullText.trim()) {
    // No per-line timing returned: keep the text tied to the whole chunk.
    lines.push({ start: offsetSec, end: chunkEnd, text: fullText.trim() });
  }
  return lines;
}

export type RawMoment = { start: number; end: number; title: string; reason: string; category: string; score: number };

const momentSchema = {
  type: "object",
  additionalProperties: false,
  required: ["moments"],
  properties: {
    moments: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["start", "end", "title", "reason", "category", "score"],
        properties: {
          start: { type: "number" },
          end: { type: "number" },
          title: { type: "string" },
          reason: { type: "string" },
          category: { type: "string" },
          score: { type: "number" },
        },
      },
    },
  },
} as const;

function fmt(l: TranscriptLine) {
  return `[${l.start.toFixed(1)}-${l.end.toFixed(1)}] ${l.text}`;
}

/** Finds standalone short-form moments inside one segment, reading neighbouring context. */
export async function findMoments(args: {
  segStart: number;
  segEnd: number;
  before: TranscriptLine[];
  lines: TranscriptLine[];
  after: TranscriptLine[];
  minClip: number;
  maxClip: number;
}): Promise<RawMoment[]> {
  if (args.lines.length === 0) return [];
  const prompt = [
    `You are an expert short-form video editor. Find the strongest standalone clip moments in the MAIN section of a long video transcript.`,
    `Look for: interesting conversations, powerful statements, surprising information, funny or emotional moments, unexpected reactions, educational insights, storytelling, strong hooks, memorable discussions.`,
    `Rules: each moment must START inside the MAIN section (${args.segStart.toFixed(1)}s to ${args.segEnd.toFixed(1)}s), last between ${args.minClip} and ${args.maxClip} seconds, start at the beginning of a sentence and end at the end of a sentence, and make sense without the rest of the video. Use the CONTEXT sections only to understand what is happening.`,
    `Timestamps are seconds in the original video. Score 0-100 for how well it would perform as a standalone short. Only return genuinely good moments; return an empty list if none. At most 6 moments.`,
    `category is one of: insight, funny, emotional, surprising, story, hook, debate, reaction.`,
    `Return JSON.`,
    `CONTEXT BEFORE:\n${args.before.map(fmt).join("\n") || "(none)"}`,
    `MAIN:\n${args.lines.map(fmt).join("\n")}`,
    `CONTEXT AFTER:\n${args.after.map(fmt).join("\n") || "(none)"}`,
  ].join("\n\n");

  const stream = await streamResponse({
    model: "openai/gpt-6.1-sol",
    input: [{ role: "user", content: prompt }],
    text: { format: { type: "json_schema", name: "moments", schema: momentSchema, strict: true } },
  });
  let out = "";
  for await (const ev of stream) {
    if (ev.type === "response.output_text.delta") out += ev.delta;
  }
  const parsed = JSON.parse(out) as { moments: RawMoment[] };
  const span = args.segEnd - args.segStart;
  return parsed.moments
    .map((m) => ({
      ...m,
      start: Math.max(args.segStart, Math.min(m.start, args.segEnd)),
      end: Math.min(args.segEnd, Math.max(m.end, args.segStart)),
    }))
    .filter((m) => {
      if (m.end - m.start <= 0) return false;
      // A moment spanning (almost) the whole section means the model echoed the section
      // bounds instead of picking a moment — never a usable clip.
      if (m.end - m.start >= span * 0.9) return false;
      if (m.end - m.start < args.minClip * 0.5) return false;
      if (m.end - m.start > args.maxClip * 1.6) return false;
      return m.start >= args.segStart - 1 && m.start < args.segEnd;
    });
}
