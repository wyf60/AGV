import { io, Socket } from 'socket.io-client';

const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL ||
  (typeof window !== 'undefined'
    ? window.location.origin
    : 'http://localhost:4000');

let socket: Socket | null = null;

let errorLogged = false;

type ListenerEntry = { event: string; callback: (...args: any[]) => void };
const persistentListeners: Set<ListenerEntry> = new Set();

export function connectSocket(): Socket {
  if (socket && !socket.disconnected) return socket;

  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }

  const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;

  socket = io(`${WS_URL}/pipeline`, {
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 3000,
    reconnectionAttempts: Infinity,
    auth: token ? { token } : undefined,
  });

  socket.on('connect', () => {
    errorLogged = false;
    console.log('[WS] Connected:', socket?.id);
    // Re-attach all persistent listeners on reconnect
    for (const entry of persistentListeners) {
      socket?.on(entry.event, entry.callback);
    }
  });

  socket.on('disconnect', (reason) => {
    console.log('[WS] Disconnected:', reason);
  });

  socket.on('connect_error', () => {
    if (!errorLogged) {
      errorLogged = true;
      console.warn('[WS] Backend not ready, will retry silently...');
    }
  });

  // Attach existing persistent listeners to the new socket instance
  for (const entry of persistentListeners) {
    socket.on(entry.event, entry.callback);
  }

  return socket;
}

/**
 * Register a persistent listener that survives socket reconnections.
 * Returns an unsubscribe function that removes the listener permanently.
 */
export function onPersistent(event: string, callback: (...args: any[]) => void): () => void {
  const entry: ListenerEntry = { event, callback };
  persistentListeners.add(entry);
  socket?.on(event, callback);
  return () => {
    persistentListeners.delete(entry);
    socket?.off(event, callback);
  };
}

export function getSocketInstance(): Socket | null {
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export function getSocket(): Socket | null {
  return socket;
}

export function subscribeToProject(projectId: string) {
  socket?.emit('subscribe:project', projectId);
}

export function unsubscribeFromProject(projectId: string) {
  socket?.emit('unsubscribe:project', projectId);
}

export interface PipelineProgressEvent {
  projectId: string;
  stage: string;
  stageIndex: number;
  totalStages: number;
  status: 'running' | 'done' | 'failed';
  detail?: string;
  progress?: number;
}

export interface AssetUpdateEvent {
  projectId: string;
  assetType: 'character' | 'scene' | 'prop' | 'storyboard' | 'video';
  assetId: string;
  status: 'generating' | 'completed' | 'failed';
  viewMode?: string;
  imageUrl?: string;
  sideImageUrl?: string;
  backImageUrl?: string;
  faceCloseupUrl?: string;
  characterSheetUrl?: string;
  videoUrl?: string;
  errorMessage?: string;
}

export interface NotificationEvent {
  message: string;
  type: 'info' | 'success' | 'error';
  timestamp: string;
}

export function onPipelineProgress(callback: (data: PipelineProgressEvent) => void) {
  socket?.on('pipeline:progress', callback);
  return () => { socket?.off('pipeline:progress', callback); };
}

export function onAssetUpdate(callback: (data: AssetUpdateEvent) => void) {
  return onPersistent('asset:update', callback);
}

export function onNotification(callback: (data: NotificationEvent) => void) {
  socket?.on('notification', callback);
  return () => { socket?.off('notification', callback); };
}

export function onPipelineComplete(callback: (data: { projectId: string; timestamp: string }) => void) {
  socket?.on('pipeline:complete', callback);
  return () => { socket?.off('pipeline:complete', callback); };
}

export interface AIChatEvent {
  projectId: string;
  role: string;
  name: string;
  content: string;
  timestamp: string;
}

export function onAIChat(callback: (data: AIChatEvent) => void) {
  socket?.on('ai:chat', callback);
  return () => { socket?.off('ai:chat', callback); };
}

export interface AIChatDeltaEvent {
  projectId: string;
  messageId: string;
  role: string;
  name: string;
  delta: string;
  done: boolean;
}

export function onAIChatDelta(callback: (data: AIChatDeltaEvent) => void) {
  socket?.on('ai:chat:delta', callback);
  return () => { socket?.off('ai:chat:delta', callback); };
}

// --- STT Streaming ---

function whenConnected(): Promise<Socket> {
  return new Promise((resolve, reject) => {
    if (!socket) return reject(new Error('Socket not initialized'));
    if (socket.connected) return resolve(socket);
    const timeout = setTimeout(() => {
      reject(new Error('Socket connection timeout'));
    }, 5000);
    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve(socket!);
    });
  });
}

export async function emitSttStart() {
  try {
    const s = await whenConnected();
    s.emit('stt:start');
  } catch (err: any) {
    console.warn('[WS] emitSttStart failed:', err.message);
  }
}

export function emitSttChunk(data: ArrayBuffer | Blob) {
  socket?.emit('stt:chunk', data);
}

export function emitSttStop() {
  socket?.emit('stt:stop');
}

export function onSttPartial(callback: (data: { text: string }) => void) {
  socket?.on('stt:partial', callback);
  return () => { socket?.off('stt:partial', callback); };
}

export function onSttFinal(callback: (data: { text: string }) => void) {
  socket?.on('stt:final', callback);
  return () => { socket?.off('stt:final', callback); };
}

export function onSttError(callback: (data: { message: string }) => void) {
  socket?.on('stt:error', callback);
  return () => { socket?.off('stt:error', callback); };
}
