import {
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
  OpenApi,
} from "effect/http-api";
import { Schema } from "effect";
import { SynthesizeSpeech } from "./schema";
import { SpeechUnavailable, TranscribeAudio, Transcription } from "./schema";

// The host application owns authentication, authorization, and any URL prefix.
export const SpeechApiGroup = HttpApiGroup.make("speech")
  .annotate(OpenApi.Title, "Speech")
  .annotate(OpenApi.Description, "Convert between spoken audio and text.")
  .add(
    HttpApiEndpoint.post("transcribe", "/speech/transcriptions", {
      payload: TranscribeAudio,
      success: Transcription,
      error: [SpeechUnavailable],
    })
      .annotate(OpenApi.Summary, "Transcribe audio")
      .annotate(
        OpenApi.Description,
        "Return a text transcription of the supplied recording.",
      ),
    HttpApiEndpoint.post("synthesize", "/speech/synthesis", {
      payload: SynthesizeSpeech,
      success: Schema.Uint8Array.pipe(
        HttpApiSchema.asUint8Array({ contentType: "audio/mpeg" }),
      ),
      error: [SpeechUnavailable],
    })
      .annotate(OpenApi.Summary, "Synthesize speech")
      .annotate(
        OpenApi.Description,
        "Convert the supplied text to an MPEG audio response.",
      ),
  );
