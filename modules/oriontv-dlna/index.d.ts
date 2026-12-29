export interface DlnaDevice {
  id: string;
  name: string;
  model?: string;
  location: string;
}

export interface DlnaMediaOptions {
  uri: string;
  title: string;
  mimeType?: string;
  poster?: string;
}

export interface DlnaPositionInfo {
  positionMs: number;
  durationMs: number;
}

export const isSupported: boolean;
export const EVENTS: {
  deviceFound: string;
  deviceLost: string;
  discoveryState: string;
  castState: string;
  error: string;
};
export function startDiscovery(): Promise<void>;
export function stopDiscovery(): Promise<void>;
export function connect(deviceId: string): Promise<void>;
export function disconnect(): Promise<void>;
export function setMedia(options: DlnaMediaOptions): Promise<void>;
export function play(): Promise<void>;
export function pause(): Promise<void>;
export function stop(): Promise<void>;
export function seek(positionMs: number): Promise<void>;
export function getPositionInfo(): Promise<DlnaPositionInfo>;
export function addListener(eventName: string, listener: (payload: any) => void): { remove: () => void };
