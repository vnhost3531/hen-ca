import {defineSecret} from 'firebase-functions/params';

// Stored in Secret Manager; never bundled into the client.
export const geminiApiKey = defineSecret('GEMINI_API_KEY');
