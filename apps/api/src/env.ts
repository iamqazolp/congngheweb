import type { UserPublic } from '@collabstudio/shared';

export interface Env {
  DB: D1Database;
  COLLAB_ROOM: DurableObjectNamespace;
  FILE_STORE: DurableObjectNamespace;
  MEDIA?: R2Bucket;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  APP_BASE_URL?: string;
  ADMIN_EMAILS?: string;
}

export interface AppVariables {
  user: UserPublic | null;
  sessionId: string | null;
  sessionToken: string | null;
}

export interface AppContextEnv {
  Bindings: Env;
  Variables: AppVariables;
}
