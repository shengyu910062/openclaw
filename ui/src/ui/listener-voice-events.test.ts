import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  initialListenerVoiceUiState,
  reduceListenerVoiceEvent,
  replayListenerVoiceEvents,
  type ListenerVoiceEvent,
} from "./listener-voice-events.ts";

function parseJsonl(text: string): ListenerVoiceEvent[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ListenerVoiceEvent);
}

function loadFixtureEvents(): ListenerVoiceEvent[] {
  const fixture = resolve(
    process.cwd(),
    "../../../data/phase2-voice/reports/wakeword-gated-e2e-v15-20260602/events.jsonl",
  );
  if (!existsSync(fixture)) {
    throw new Error(`Missing listener event fixture: ${fixture}`);
  }
  return parseJsonl(readFileSync(fixture, "utf8"));
}

describe("listener voice event UI reducer", () => {
  it("replays a real wakeword-gated events.jsonl into UI stages", () => {
    const states = replayListenerVoiceEvents(loadFixtureEvents());
    const stages = states.map((state) => state.stage);

    expect(stages).toContain("wake-listening");
    expect(stages).toContain("wake-detected");
    expect(stages).toContain("asr-listening");
    expect(stages).toContain("asr-final");
    expect(stages).toContain("dada-thinking");
    expect(stages).toContain("dada-ready");
    expect(stages).toContain("tts-speaking");
    expect(states.at(-1)).toMatchObject({
      stage: "done",
      transcript: "切會議模式。",
      reply: "好，會議模式準備好了。",
      error: null,
    });
  });

  it("surfaces wake-score progress before threshold is reached", () => {
    const state = reduceListenerVoiceEvent(initialListenerVoiceUiState, {
      type: "wake_score",
      ts: "2026-06-04T13:28:08+08:00",
      payload: { confidence: 0.9237871766090393, threshold: 0.95 },
    });

    expect(state.stage).toBe("wake-listening");
    expect(state.wakeConfidence).toBeCloseTo(0.9237871766090393);
    expect(state.label).toContain("0.924");
    expect(state.label).toContain("0.95");
  });

  it("returns to standby when wake was heard but no accepted command exists", () => {
    const state = reduceListenerVoiceEvent(initialListenerVoiceUiState, {
      type: "listener_cycle_no_command",
      ts: "2026-06-04T13:44:11+08:00",
      payload: {
        wake_confidence: 0.9515544772148132,
        asr_transcript: "Hi DADA，幫我上面。",
      },
    });

    expect(state.stage).toBe("wake-listening");
    expect(state.label).toContain("回到待命");
    expect(state.transcript).toBe("Hi DADA，幫我上面。");
  });

  it("maps recoverable listener errors to a visible UI error", () => {
    const state = reduceListenerVoiceEvent(initialListenerVoiceUiState, {
      type: "listener_cycle_error",
      ts: "2026-06-04T14:27:48+08:00",
      payload: { reason: "arecord exited early rc=1" },
    });

    expect(state.stage).toBe("error");
    expect(state.error).toBe("arecord exited early rc=1");
  });
});
