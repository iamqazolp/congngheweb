import type { UserPublic } from '@collabstudio/shared';

export interface Env {
  DB: D1Database;
  COLLAB_ROOM: DurableObjectNamespace;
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
