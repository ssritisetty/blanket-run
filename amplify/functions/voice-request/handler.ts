import { randomUUID } from 'node:crypto';
import {
  GetTranscriptionJobCommand,
  StartTranscriptionJobCommand,
  TranscribeClient,
  type LanguageCode,
} from '@aws-sdk/client-transcribe';
import type { AppSyncResolverEvent } from 'aws-lambda';

interface VoiceArgs {
  s3Key?: string;
  languageCode: string;
  transcriptText?: string;
}

interface VoiceNeedResult {
  ok: boolean;
  transcript: string;
  itemType?: string;
  quantityNeeded?: number;
  message: string;
  usedTranscribe: boolean;
}

const transcribe = new TranscribeClient({});

const WORD_NUMBERS: Record<string, number> = {
  // English
  five: 5,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  hundred: 100,
  // Telugu
  ఐదు: 5,
  పది: 10,
  పదిహేను: 15,
  ఇరవై: 20,
  ముప్పై: 30,
  నలభై: 40,
  యాభై: 50,
  వంద: 100,
  // Hindi
  पांच: 5,
  पाँच: 5,
  दस: 10,
  पंद्रह: 15,
  बीस: 20,
  पच्चीस: 25,
  तीस: 30,
  चालीस: 40,
  पचास: 50,
  सौ: 100,
};

function parseNeedFromText(text: string): {
  itemType: 'BLANKET' | 'JACKET';
  quantityNeeded: number;
} {
  const lower = text.toLowerCase();
  const isJacket =
    lower.includes('jacket') ||
    lower.includes('sweater') ||
    lower.includes('coat') ||
    text.includes('జాకెట్') ||
    text.includes('స్వెటర్') ||
    text.includes('जैकेट') ||
    text.includes('स्वेटर') ||
    text.includes('कोट');

  const digitMatch = text.match(/\b(\d{1,3})\b/);
  let qty = digitMatch ? Number(digitMatch[1]) : 0;

  if (!qty) {
    for (const [word, val] of Object.entries(WORD_NUMBERS)) {
      if (lower.includes(word.toLowerCase()) || text.includes(word)) {
        qty = val;
        break;
      }
    }
  }

  return {
    itemType: isJacket ? 'JACKET' : 'BLANKET',
    quantityNeeded: Math.max(1, Math.min(500, qty || 20)),
  };
}

function mapLanguageCode(code: string): LanguageCode {
  if (code === 'te-IN' || code === 'hi-IN' || code === 'en-IN') {
    return code;
  }
  return 'en-IN';
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Turns Telugu, Hindi, or English shelter voice requests into structured ShelterNeed fields.
 * Uses Amazon Transcribe when an S3 audio key is uploaded, and parses spoken transcripts directly.
 */
export const handler = async (
  event: AppSyncResolverEvent<VoiceArgs>,
): Promise<VoiceNeedResult> => {
  const { s3Key, languageCode, transcriptText } = event.arguments;
  const bucketName = process.env.MEDIA_BUCKET_NAME;

  if (transcriptText && transcriptText.trim().length > 0) {
    const parsed = parseNeedFromText(transcriptText.trim());
    return {
      ok: true,
      transcript: transcriptText.trim(),
      itemType: parsed.itemType,
      quantityNeeded: parsed.quantityNeeded,
      message: `Parsed request: ${parsed.quantityNeeded} × ${parsed.itemType.toLowerCase()}`,
      usedTranscribe: false,
    };
  }

  if (!s3Key || !bucketName) {
    return {
      ok: false,
      transcript: '',
      message: 'Please record audio or speak using the microphone first.',
      usedTranscribe: false,
    };
  }

  const jobName = `blanket-run-${randomUUID()}`;
  const mediaUri = `s3://${bucketName}/${s3Key}`;

  try {
    await transcribe.send(
      new StartTranscriptionJobCommand({
        TranscriptionJobName: jobName,
        LanguageCode: mapLanguageCode(languageCode),
        Media: { MediaFileUri: mediaUri },
      }),
    );

    // Poll Amazon Transcribe up to ~24 seconds (stays inside AppSync 30s resolver limit)
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await sleep(2000);
      const statusRes = await transcribe.send(
        new GetTranscriptionJobCommand({ TranscriptionJobName: jobName }),
      );
      const job = statusRes.TranscriptionJob;
      if (job?.TranscriptionJobStatus === 'COMPLETED') {
        const uri = job.Transcript?.TranscriptFileUri;
        if (!uri) break;
        const jsonRes = await fetch(uri);
        const payload = (await jsonRes.json()) as {
          results?: { transcripts?: { transcript?: string }[] };
        };
        const transcript = payload.results?.transcripts?.[0]?.transcript?.trim() ?? '';
        const parsed = parseNeedFromText(transcript);
        return {
          ok: true,
          transcript: transcript || '(No speech detected)',
          itemType: parsed.itemType,
          quantityNeeded: parsed.quantityNeeded,
          message: `Transcribed by Amazon Transcribe (${languageCode}): ${parsed.quantityNeeded} × ${parsed.itemType.toLowerCase()}`,
          usedTranscribe: true,
        };
      }
      if (job?.TranscriptionJobStatus === 'FAILED') {
        return {
          ok: false,
          transcript: '',
          message: `Amazon Transcribe failed: ${job.FailureReason ?? 'Unknown reason'}`,
          usedTranscribe: true,
        };
      }
    }

    return {
      ok: false,
      transcript: '',
      message: 'Amazon Transcribe is still processing. Please try a shorter recording (under 15s).',
      usedTranscribe: true,
    };
  } catch (err) {
    return {
      ok: false,
      transcript: '',
      message: `Amazon Transcribe error: ${(err as Error).message}`,
      usedTranscribe: false,
    };
  }
};
