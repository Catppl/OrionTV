import * as NativeDlna from "@/modules/oriontv-dlna";

export type DlnaDevice = NativeDlna.DlnaDevice;
export type DlnaPositionInfo = NativeDlna.DlnaPositionInfo;

export const isDlnaSupported = NativeDlna.isSupported;
export const dlnaEvents = NativeDlna.EVENTS;

export function getDlnaMimeType(uri: string): string {
  const normalized = uri.toLowerCase().split("?")[0].split("#")[0];
  if (normalized.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (normalized.endsWith(".mp4") || normalized.endsWith(".m4v")) return "video/mp4";
  if (normalized.endsWith(".ts") || normalized.endsWith(".m2ts")) return "video/mp2t";
  if (normalized.endsWith(".webm")) return "video/webm";
  if (normalized.endsWith(".mkv")) return "video/x-matroska";
  return "video/mp4";
}

export const startDiscovery = NativeDlna.startDiscovery;
export const stopDiscovery = NativeDlna.stopDiscovery;
export const connect = NativeDlna.connect;
export const disconnect = NativeDlna.disconnect;
export const setMedia = NativeDlna.setMedia;
export const play = NativeDlna.play;
export const pause = NativeDlna.pause;
export const stop = NativeDlna.stop;
export const seek = NativeDlna.seek;
export const getPositionInfo = NativeDlna.getPositionInfo;
export const addListener = NativeDlna.addListener;
