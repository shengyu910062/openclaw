export type ListenerVoiceStage =
  | "idle"
  | "wake-listening"
  | "wake-detected"
  | "asr-listening"
  | "asr-final"
  | "dada-thinking"
  | "dada-ready"
  | "tts-speaking"
  | "done"
  | "error";

export type ListenerVoiceEvent = {
  type?: string;
  ts?: string;
  session_id?: string;
  room_id?: string;
  seq?: number;
  payload?: Record<string, unknown> | null;
};

export type ListenerVoiceUiState = {
  stage: ListenerVoiceStage;
  label: string;
  transcript: string | null;
  reply: string | null;
  wakeConfidence: number | null;
  error: string | null;
  updatedAt: string | null;
};

export const initialListenerVoiceUiState: ListenerVoiceUiState = {
  stage: "idle",
  label: "等待語音事件",
  transcript: null,
  reply: null,
  wakeConfidence: null,
  error: null,
  updatedAt: null,
};

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function withBase(state: ListenerVoiceUiState, event: ListenerVoiceEvent): ListenerVoiceUiState {
  return {
    ...state,
    updatedAt: event.ts ?? state.updatedAt,
  };
}

export function reduceListenerVoiceEvent(
  state: ListenerVoiceUiState,
  event: ListenerVoiceEvent,
): ListenerVoiceUiState {
  const payload = event.payload ?? {};
  const next = withBase(state, event);

  switch (event.type) {
    case "listener_stage": {
      const stage = asText(payload.stage);
      // ── 喚醒詞流程 ─────────────────────────────────────
      if (stage === "wake_listening" || stage === "wake_stream_started") {
        return {
          ...next,
          stage: "wake-listening",
          label: "正在等待 Hi DADA",
          error: null,
        };
      }
      if (stage === "wake_score") {
        const confidence = asNumber(payload.confidence);
        return {
          ...next,
          stage: "wake-listening",
          label: confidence == null
            ? "正在等待 Hi DADA"
            : `正在等待 Hi DADA（目前最高 ${confidence.toFixed(3)}）`,
          wakeConfidence: confidence ?? next.wakeConfidence,
          error: null,
        };
      }
      if (stage === "wake_not_detected") {
        const confidence = asNumber(payload.confidence);
        return {
          ...next,
          stage: "wake-listening",
          label: "尚未達喚醒門檻，繼續等待 Hi DADA",
          wakeConfidence: confidence ?? next.wakeConfidence,
          error: null,
        };
      }
      if (stage === "wake_detected") {
        const confidence = asNumber(payload.confidence);
        return {
          ...next,
          stage: "wake-detected",
          label: confidence == null
            ? "已喚醒，準備處理指令"
            : `已喚醒（${confidence.toFixed(3)}），準備處理指令`,
          wakeConfidence: confidence ?? next.wakeConfidence,
          error: null,
        };
      }
      // ── 指令處理流程 ───────────────────────────────────
      if (
        stage === "command_processing_started" ||
        stage === "asr_started" ||
        stage === "fallback_second_command_recording"
      ) {
        return {
          ...next,
          stage: "asr-listening",
          label: "正在辨識指令",
          error: null,
        };
      }
      if (stage === "asr_final" || stage === "asr_chat_fallback") {
        // 子 stage asr_final payload 用 `transcript`；舊版頂層 asr_final 用 `text`。
        const transcript = asText(payload.transcript) ?? asText(payload.text) ?? next.transcript;
        return {
          ...next,
          stage: "asr-final",
          label: transcript ? `辨識到：${transcript}` : "已完成語音辨識",
          transcript,
          error: null,
        };
      }
      if (stage === "dada_request") {
        const transcript = asText(payload.message) ?? asText(payload.transcript) ?? next.transcript;
        return {
          ...next,
          stage: "dada-thinking",
          label: "DADA 正在判斷意圖",
          transcript,
          error: null,
        };
      }
      if (stage === "dada_response") {
        const reply = asText(payload.reply) ?? next.reply;
        return {
          ...next,
          stage: "dada-ready",
          label: reply ? `DADA：${reply}` : "DADA 已完成回覆",
          reply,
          error: null,
        };
      }
      if (stage === "tts_start") {
        // payload.text 是 DADA 要朗讀的內容，可當作 reply 的後備值。
        const reply = asText(payload.text) ?? next.reply;
        return {
          ...next,
          stage: "tts-speaking",
          label: "DADA 正在說話",
          reply,
          error: null,
        };
      }
      if (stage === "tts_done") {
        return {
          ...next,
          stage: "done",
          label: "語音流程完成",
          error: null,
        };
      }
      if (stage === "no_command_rearm") {
        return {
          ...next,
          stage: "wake-listening",
          label: "已喚醒但沒有可執行指令，回到待命",
          transcript: asText(payload.asr_transcript) ?? next.transcript,
          wakeConfidence: asNumber(payload.wake_confidence) ?? next.wakeConfidence,
          error: null,
        };
      }
      if (stage === "wake_error" || stage === "asr_error" || stage === "dada_error") {
        const message =
          asText(payload.reason) ?? asText(payload.code) ?? asText(payload.message) ?? "語音流程發生錯誤";
        return {
          ...next,
          stage: "error",
          label: message,
          error: message,
        };
      }
      return next;
    }
    case "wake_listening":
      return {
        ...next,
        stage: "wake-listening",
        label: "正在等待 Hi DADA",
        error: null,
      };
    case "wake_score": {
      const confidence = asNumber(payload.confidence);
      const threshold = asNumber(payload.threshold);
      const suffix = confidence == null
        ? ""
        : threshold == null
          ? `（目前最高 ${confidence.toFixed(3)}）`
          : `（目前最高 ${confidence.toFixed(3)} / 門檻 ${threshold.toFixed(2)}）`;
      return {
        ...next,
        stage: "wake-listening",
        label: `正在等待 Hi DADA${suffix}`,
        wakeConfidence: confidence ?? next.wakeConfidence,
        error: null,
      };
    }
    case "wake_detected": {
      const confidence = asNumber(payload.confidence);
      return {
        ...next,
        stage: "wake-detected",
        label: confidence == null
          ? "已喚醒，準備處理指令"
          : `已喚醒（${confidence.toFixed(3)}），準備處理指令`,
        wakeConfidence: confidence ?? next.wakeConfidence,
        error: null,
      };
    }
    case "asr_started":
      return {
        ...next,
        stage: "asr-listening",
        label: "正在辨識指令",
        error: null,
      };
    case "asr_final": {
      const transcript = asText(payload.text) ?? asText(payload.transcript) ?? next.transcript;
      return {
        ...next,
        stage: "asr-final",
        label: transcript ? `辨識到：${transcript}` : "已完成語音辨識",
        transcript,
        error: null,
      };
    }
    case "dada_request":
      return {
        ...next,
        stage: "dada-thinking",
        label: "DADA 正在判斷意圖",
        error: null,
      };
    case "skill_start":
      return {
        ...next,
        stage: "dada-thinking",
        label: "DADA 正在處理",
        error: null,
      };
    case "skill_done": {
      const reply = asText(payload.reply) ?? next.reply;
      return {
        ...next,
        stage: "dada-ready",
        label: reply ? `DADA：${reply}` : "DADA 已完成回覆",
        reply,
        error: null,
      };
    }
    case "tts_start":
      return {
        ...next,
        stage: "tts-speaking",
        label: "DADA 正在說話",
        error: null,
      };
    case "tts_done":
      return {
        ...next,
        stage: "done",
        label: "語音流程完成",
        error: null,
      };
    case "listener_cycle_idle":
      return {
        ...next,
        stage: "wake-listening",
        label: "尚未達喚醒門檻，繼續等待 Hi DADA",
        wakeConfidence: asNumber(payload.wake_confidence) ?? next.wakeConfidence,
        error: null,
      };
    case "listener_cycle_no_command":
      return {
        ...next,
        stage: "wake-listening",
        label: "已喚醒但沒有可執行指令，回到待命",
        transcript: asText(payload.asr_transcript) ?? next.transcript,
        wakeConfidence: asNumber(payload.wake_confidence) ?? next.wakeConfidence,
        error: null,
      };
    case "listener_cycle_pass": {
      // listener cycle rc=0 時的「整輪結果」事件。
      // 即使前面 listener_stage:asr_final / dada_response 都漏掉，這裡會把對話補完，
      // 避免 HeroConversation 對話氣泡空白。
      const transcript = asText(payload.asr_transcript) ?? next.transcript;
      const reply = asText(payload.dada_reply) ?? next.reply;
      return {
        ...next,
        stage: "done",
        label: reply ? `DADA：${reply}` : "語音流程完成",
        transcript,
        reply,
        wakeConfidence: asNumber(payload.wake_confidence) ?? next.wakeConfidence,
        error: null,
      };
    }
    case "voice_error":
    case "listener_cycle_error": {
      const message = asText(payload.message) ?? asText(payload.reason) ?? "語音流程發生錯誤";
      return {
        ...next,
        stage: "error",
        label: message,
        error: message,
      };
    }
    default:
      return next;
  }
}

export function replayListenerVoiceEvents(events: ListenerVoiceEvent[]): ListenerVoiceUiState[] {
  const states: ListenerVoiceUiState[] = [];
  let state = initialListenerVoiceUiState;
  for (const event of events) {
    state = reduceListenerVoiceEvent(state, event);
    states.push(state);
  }
  return states;
}
