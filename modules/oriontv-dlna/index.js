import { NativeEventEmitter, NativeModules, Platform } from "react-native";

const nativeModule = NativeModules.OrionDlna;
const emitter = nativeModule ? new NativeEventEmitter(nativeModule) : null;

const unsupported = () => Promise.reject(new Error("DLNA 仅支持 Android"));

export const isSupported = Platform.OS === "android" && !!nativeModule;

export const startDiscovery = () => (isSupported ? nativeModule.startDiscovery() : unsupported());
export const stopDiscovery = () => (isSupported ? nativeModule.stopDiscovery() : unsupported());
export const connect = (deviceId) => (isSupported ? nativeModule.connect(deviceId) : unsupported());
export const disconnect = () => (isSupported ? nativeModule.disconnect() : unsupported());
export const setMedia = (options) => (isSupported ? nativeModule.setMedia(options) : unsupported());
export const play = () => (isSupported ? nativeModule.play() : unsupported());
export const pause = () => (isSupported ? nativeModule.pause() : unsupported());
export const stop = () => (isSupported ? nativeModule.stop() : unsupported());
export const seek = (positionMs) => (isSupported ? nativeModule.seek(positionMs) : unsupported());
export const getPositionInfo = () => (isSupported ? nativeModule.getPositionInfo() : unsupported());

export const addListener = (eventName, listener) => {
  if (!emitter) return { remove: () => {} };
  return emitter.addListener(eventName, listener);
};

export const EVENTS = {
  deviceFound: "OrionDlnaDeviceFound",
  deviceLost: "OrionDlnaDeviceLost",
  discoveryState: "OrionDlnaDiscoveryState",
  castState: "OrionDlnaCastState",
  error: "OrionDlnaError",
};
