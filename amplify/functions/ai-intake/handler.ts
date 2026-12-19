import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import type { AppSyncResolverEvent } from 'aws-lambda';

interface AiIntakeArgs {
  imageBase64: string;
  mimeType: string;
}

interface AiPhotoEstimate {
  ok: boolean;
  itemType: string;
  estimatedQuantity: number;
  sizeSuggestion?: string;
  confidenceNote: string;
  usedBedrock: boolean;
}

const bedrock = new BedrockRuntimeClient({});

function mapImageFormat(mimeType: string): 'jpeg' | 'png' | 'webp' | 'gif' {
  const lower = mimeType.toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('gif')) return 'gif';
  return 'jpeg';
}

/**
 * Uses Amazon Bedrock vision (Converse API) to inspect a donation pile photo
 * and estimate itemType (BLANKET or JACKET), count, and size.
 */
export const handler = async (
  event: AppSyncResolverEvent<AiIntakeArgs>,
): Promise<AiPhotoEstimate> => {
  const { imageBase64, mimeType } = event.arguments;
  const candidateModels = process.env.BEDROCK_MODEL_ID
    ? [process.env.BEDROCK_MODEL_ID]
    : ['eu.amazon.nova-lite-v1:0', 'amazon.nova-lite-v1:0'];

  if (!imageBase64) {
    return {
      ok: false,
      itemType: 'BLANKET',
      estimatedQuantity: 10,
      confidenceNote: 'No image data provided.',
      usedBedrock: false,
    };
  }

  const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, '');
  const bytes = Buffer.from(cleanBase64, 'base64');

  let lastErr: unknown;
  for (const modelId of candidateModels) {
    try {
      const res = await bedrock.send(
        new ConverseCommand({
          modelId,
          messages: [
            {
              role: 'user',
              content: [
                {
                  image: {
                    format: mapImageFormat(mimeType),
                    source: { bytes },
                  },
                },
                {
                  text: 'Count the winter relief items in this photo and classify the main item type. Reply ONLY with valid JSON in this exact shape: {"itemType":"BLANKET" or "JACKET","estimatedQuantity":integer,"sizeSuggestion":"short size label","confidenceNote":"1 short sentence explaining the estimate"}.',
                },
              ],
            },
          ],
          inferenceConfig: {
            maxTokens: 250,
            temperature: 0.1,
          },
        }),
      );

      const textBlock = res.output?.message?.content?.find((c) => 'text' in c);
      const rawText = (textBlock && 'text' in textBlock ? textBlock.text : '') ?? '';
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        return {
          ok: true,
          itemType: rawText.toUpperCase().includes('JACKET') ? 'JACKET' : 'BLANKET',
          estimatedQuantity: 10,
          sizeSuggestion: 'Mixed',
          confidenceNote: rawText.slice(0, 140) || 'Estimated by Amazon Bedrock.',
          usedBedrock: true,
        };
      }

      const parsed = JSON.parse(jsonMatch[0]) as {
        itemType?: string;
        estimatedQuantity?: number;
        sizeSuggestion?: string;
        confidenceNote?: string;
      };

      const itemType =
        String(parsed.itemType ?? '').toUpperCase() === 'JACKET' ? 'JACKET' : 'BLANKET';
      const qty = Math.max(1, Math.min(500, Math.round(Number(parsed.estimatedQuantity) || 10)));

      return {
        ok: true,
        itemType,
        estimatedQuantity: qty,
        sizeSuggestion: parsed.sizeSuggestion || 'Mixed',
        confidenceNote: parsed.confidenceNote || `Estimated by Amazon Bedrock (${modelId}).`,
        usedBedrock: true,
      };
    } catch (err) {
      lastErr = err;
      console.warn(`Bedrock Converse error (${modelId}):`, (err as Error).message);
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message : 'Model access unavailable';
  return {
    ok: false,
    itemType: 'BLANKET',
    estimatedQuantity: 10,
    sizeSuggestion: 'Mixed',
    confidenceNote: `Amazon Bedrock unavailable (${msg}).`,
    usedBedrock: false,
  };
};
